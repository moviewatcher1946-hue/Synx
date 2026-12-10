import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { cfg } from "../config.js";
import { buildOverview } from "../services/overview.js";

const r = Router();

const DEFAULT_MODEL = "qwen/qwen3-32b";
const MAX_MESSAGE_LEN = 500;
const MAX_FILES_IN_CONTEXT = 300;
const REQUEST_TIMEOUT_MS = 20000;

const isQwen = (m) => /qwen/i.test(String(m || ""));

const formatFileName = (f) => {
  const base = String(f?.name || "untitled");
  const ext = String(f?.ext || "").replace(/^\.+/, "");
  return ext ? `${base}.${ext}` : base;
};

const readJson = (raw) => {
  const cleaned = String(raw || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^```(?:json)?\s*|\s*```$/gim, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {}

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return JSON.parse(cleaned.slice(start, end + 1));
  }

  throw new Error("Assistant returned an unreadable response.");
};

// Lists active Qwen chat models from Groq (newest-looking names first), skipping audio and guard models.
async function listQwenModels() {
  const r = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${cfg.groq}` } });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.data || [])
    .map(m => m.id)
    .filter(id => /qwen/i.test(id) && !/whisper|guard|tts|vision|vl\b/i.test(id))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
}

r.post("/assistant", requireAuth, async (req, res) => {
  const message = String(req.body?.message ?? "").trim().slice(0, MAX_MESSAGE_LEN);
  if (!message) {
    return res.status(400).json({ error: "Empty message." });
  }

  if (!cfg.groq) {
    return res.status(503).json({
      error: "Assistant is not configured (missing GROQ_API_KEY)."
    });
  }

  // Try your configured model first, then the standard Qwen model. Groq names models exactly, so a wrong name falls through.
  const models = [...new Set([String(cfg.groqModel || "").trim(), DEFAULT_MODEL].filter(Boolean))];

  try {
    const { files = [], accounts = [] } = await buildOverview();
    const accountNames = Object.fromEntries(accounts.map((a) => [a.k, a.n]));

    const fileList = [...files]
      .sort((a, b) => (Number(b?.bytes) || 0) - (Number(a?.bytes) || 0))
      .slice(0, MAX_FILES_IN_CONTEXT)
      .map((f) => ({
        id: f.id,
        name: formatFileName(f),
        size: f.size,
        account: accountNames[f.acc] ?? f.acc,
        pooled: f.src === "pool"
      }));

    const systemPrompt = [
      "You help manage the user's pooled Google Drive.",
      `Files: ${JSON.stringify(fileList)}`,
      'Reply ONLY with a JSON object matching {"reply": string, "deleteId": string|null}.',
      "Set deleteId to the id of the single file the user asked to delete only when clearly requested; otherwise set deleteId to null.",
      "Never state that a file has already been deleted; the user confirms deletion in the app."
    ].join(" ");

    const send = (model, jsonMode) => {
      const payload = {
        model,
        temperature: 0.2,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: message }
        ]
      };
      if (jsonMode) payload.response_format = { type: "json_object" };
      if (isQwen(model)) payload.reasoning_format = "hidden";
      return fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.groq}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
    };

    let upstream = null, lastErr = "";
    for (const model of models) {
      let up = await send(model, true);
      if (!up.ok) {
        const t = await up.text().catch(() => "");
        // Some models refuse JSON mode: retry the same model once without it.
        if (up.status === 400 && /response_format|json/i.test(t)) up = await send(model, false);
        else if (up.status === 400 || up.status === 404) { lastErr = `${model}: ${t.slice(0, 200)}`; console.error("Groq rejected model", lastErr); continue; }
        else { console.error(`Groq API error (${up.status}) on ${model}:`, t.slice(0, 300)); return res.status(502).json({ error: `Assistant service error (${up.status}). Check GROQ_MODEL in Render.` }); }
      }
      if (up.ok) { upstream = up; break; }
      lastErr = `${model}: ${(await up.text().catch(() => "")).slice(0, 200)}`;
    }
    // Model names on Groq change. If none of ours work, ask Groq which models are live and use a Qwen one.
    if (!upstream) {
      const live = await listQwenModels().catch(() => []);
      for (const model of live.filter(m => !models.includes(m)).slice(0, 3)) {
        const up = await send(model, false);
        if (up.ok) { upstream = up; break; }
        lastErr = `${model}: ${(await up.text().catch(() => "")).slice(0, 200)}`;
      }
    }
    if (!upstream) {
      console.error("No usable Groq model:", lastErr);
      return res.status(502).json({ error: "Assistant model not available. Set GROQ_MODEL to a Qwen model from your Groq console." });
    }

    const data = await upstream.json();
    const content = data?.choices?.[0]?.message?.content;
    const parsed = readJson(content);

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Assistant response was not a JSON object.");
    }

    const reply = typeof parsed.reply === "string" ? parsed.reply.trim() : "";
    const validDeleteId =
      typeof parsed.deleteId === "string" && fileList.some((f) => f.id === parsed.deleteId)
        ? parsed.deleteId
        : null;

    return res.json({
      reply: reply || "I reviewed your files, but couldn't generate a text response.",
      deleteId: validDeleteId
    });
  } catch (err) {
    console.error("Assistant route failed:", err);
    return res.status(502).json({
      error: err?.message || "Failed to reach assistant."
    });
  }
});

export default r;
