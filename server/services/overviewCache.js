// Short-lived cache for the dashboard overview. Reloading within the TTL skips the Google calls.
// Cleared on any change this server makes (delete, trash, upload plan). Changes made directly in Google Drive show up
// within the TTL (2 minutes).
import {buildOverview} from "./overview.js";
const TTL = 120000;
let value = null, at = 0, inflight = null;
export async function getOverview() {
  if (value && Date.now() - at < TTL) return value;
  if (!inflight) inflight = buildOverview().then(v => { value = v; at = Date.now(); return v; }).finally(() => { inflight = null; });
  return inflight;
}
export function clearOverview() { value = null; inflight = null; }
