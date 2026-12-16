// Cache for the dashboard overview. A fresh copy is served straight away. An expired copy is still served at once while a
// new one is built in the background, so reloads and drive opens are instant. Any change this server makes (delete,
// trash, rename, upload) clears the copy, and the next read waits for a rebuild so that change shows at once.
// Changes made directly in Google Drive show up within the TTL (2 minutes), plus one background rebuild.
import {buildOverview} from "./overview.js";
const TTL = 120000;
let value = null, at = 0, inflight = null, gen = 0;

// Builds a new overview. A build that started before a change is dropped, so it cannot bring back old data.
function rebuild() {
  if (!inflight) {
    const g = gen;
    const p = buildOverview()
      .then(v => { if (g === gen) { value = v; at = Date.now(); } return v; })
      .finally(() => { if (inflight === p) inflight = null; });
    inflight = p;
  }
  return inflight;
}

export async function getOverview() {
  if (value) {
    if (Date.now() - at >= TTL) rebuild().catch(() => {});
    return value;
  }
  return rebuild();
}

export function clearOverview() {
  value = null;
  inflight = null;
  gen++;
}
