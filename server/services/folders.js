// Mirrors a dropped folder's tree on Drive. Folders live per account, so every account that receives a part of a file gets
// its own copy of the path. Results are cached so a folder of 500 files makes one lookup per folder, not 500.
import * as G from "./google.js";
const ids = new Map();     // key: account \0 seg \0 seg ... -> Drive folder id
const pending = new Map(); // same key -> in-flight promise, so parallel files do not create the same folder twice

// Turns "A/B/C" into ["A","B","C"]. Rejects anything that could escape or break a Drive name.
export function cleanDir(dir) {
  if (!dir) return [];
  const segs = String(dir).split("/").filter(Boolean);
  if (segs.length > 20 || segs.some(s => s === "." || s === ".." || s.length > 255 || /[\x00-\x1f]/.test(s)))
    throw Object.assign(new Error("That folder name can't be used."), { status: 400 });
  return segs;
}

// Returns the id of the innermost folder, creating any missing levels on account `a`.
export async function folderPath(a, segs) {
  let parent = "root", key = a.k;
  for (const name of segs) {
    key += "\u0000" + name;
    parent = await ensure(a, parent, name, key);
  }
  return parent;
}

async function ensure(a, parent, name, key) {
  if (ids.has(key)) return ids.get(key);
  if (!pending.has(key)) pending.set(key, G.findOrCreateFolder(a, parent, name)
    .then(id => { ids.set(key, id); return id; })
    .finally(() => pending.delete(key)));
  return pending.get(key);
}

// Drop everything cached for an account (used when Drive says a folder id no longer exists, e.g. it was deleted).
export function forget(acc) {
  for (const k of [...ids.keys()]) if (k.startsWith(acc + "\u0000")) ids.delete(k);
}
