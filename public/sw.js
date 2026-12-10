// Plays pooled files. Each request for /media/<id> is answered by fetching the matching byte
// ranges of the Drive parts and streaming them in order. Bytes go Google -> browser; this
// service worker runs in the browser and Render only issues short-lived access tokens.
importScripts("/sw-core.js");

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const tokens = new Map();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

async function accessToken(acc, force = false) {
  const c = tokens.get(acc);
  if (!force && c && c.exp > Date.now() + 60000) return c.t;
  const r = await fetch(`/api/accounts/${encodeURIComponent(acc)}/token`, {
    method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}",
  });
  if (!r.ok) throw new HttpError(r.status === 401 ? 401 : 502, "Sign in to Synx again, then press Play.");
  const j = await r.json();
  tokens.set(acc, { t: j.accessToken, exp: Date.now() + j.expiresIn * 1000 });
  return j.accessToken;
}

async function fetchSegment(s) {
  const full = s.from === 0 && s.to === s.bytes - 1;
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(s.id)}?alt=media`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const headers = { Authorization: "Bearer " + await accessToken(s.acc, attempt > 0) };
    if (!full) headers.Range = `bytes=${s.from}-${s.to}`;
    const r = await fetch(url, { headers });
    if (r.status === 401 && attempt === 0) continue; // token expired early: refresh once
    if (!r.ok) throw new HttpError(502, `Google Drive returned ${r.status}`);
    if (!full && r.status !== 206) throw new HttpError(502, "Google Drive ignored the range request");
    return r;
  }
  throw new HttpError(401, "Google access expired. Reload Synx.");
}

async function serve(req, url) {
  let parts;
  try { parts = decodeParts(url.searchParams.get("p") || ""); } catch { return new Response("Bad request", { status: 400 }); }
  if (!Array.isArray(parts) || !parts.length || parts.length > 500 ||
      !parts.every(p => typeof p.acc === "string" && typeof p.id === "string" && Number.isSafeInteger(p.bytes) && p.bytes > 0))
    return new Response("Bad request", { status: 400 });

  const m = url.searchParams.get("m") || "";
  const mime = /^[\w.+-]+\/[\w.+-]+$/.test(m) ? m : "application/octet-stream";
  const total = totalBytes(parts);
  const want = parseRange(req.headers.get("Range"), total);
  if (want === "invalid") return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${total}` } });

  const range = want || { start: 0, end: total - 1 };
  const segments = planRange(parts, range.start, range.end);
  let i = 0, reader = null, ahead = null;
  // Start the next segment while the current one streams, so there is no gap at each file boundary.
  const open = k => fetchSegment(segments[k]);
  const body = new ReadableStream({
    async pull(c) {
      try {
        for (;;) {
          if (reader) {
            const { done, value } = await reader.read();
            if (!done) { c.enqueue(value); return; }
            reader = null; i++;
          }
          if (i >= segments.length) { c.close(); return; }
          const cur = ahead ?? open(i); ahead = null;
          reader = (await cur).body.getReader();
          if (i + 1 < segments.length) { ahead = open(i + 1); ahead.catch(() => {}); }
        }
      } catch (err) { c.error(err); }
    },
    cancel(reason) {
      if (reader) reader.cancel(reason);
      if (ahead) ahead.then(r => r.body && r.body.cancel()).catch(() => {});
    },
  });

  const headers = {
    "Content-Type": mime, "Accept-Ranges": "bytes", "Cache-Control": "no-store",
    "Content-Length": String(range.end - range.start + 1),
  };
  if (want) headers["Content-Range"] = `bytes ${range.start}-${range.end}/${total}`;
  return new Response(body, { status: want ? 206 : 200, headers });
}

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith("/media/")) return;
  e.respondWith(serve(e.request, url).catch(err =>
    new Response(err.message || "Playback failed", { status: err.status || 502 })));
});
