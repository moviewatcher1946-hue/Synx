// Pure helpers used by the service worker and the tests. No fetch, no DOM.
function parseRange(h, total) {
  if (!h) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(h).trim());
  if (!m) return "invalid";
  let start, end;
  if (m[1] === "") { const n = +m[2]; if (!n) return "invalid"; start = Math.max(0, total - n); end = total - 1; }
  else { start = +m[1]; end = m[2] === "" ? total - 1 : Math.min(+m[2], total - 1); }
  if (start > end || start >= total) return "invalid";
  return { start, end };
}
// parts: [{acc, id, bytes}] in order. Returns the Drive ranges that cover [start, end].
function planRange(parts, start, end) {
  const out = []; let base = 0;
  for (const p of parts) {
    const ps = base, pe = base + p.bytes - 1; base += p.bytes;
    if (p.bytes <= 0 || pe < start || ps > end) continue;
    out.push({ acc: p.acc, id: p.id, bytes: p.bytes, from: Math.max(start, ps) - ps, to: Math.min(end, pe) - ps });
  }
  return out;
}
function totalBytes(parts) { return parts.reduce((s, p) => s + p.bytes, 0); }
// URL-safe base64 of a JSON array of parts.
function decodeParts(s) {
  const b = String(s).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b + "=".repeat((4 - (b.length % 4)) % 4));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
}
