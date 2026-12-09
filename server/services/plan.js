// Decides which account(s) hold a file, and how many parallel parts it is cut into. Pure: no network, so it can be tested.
// accs: [{a, free}] where free already has the safety margin removed.
export const MARGIN = 256 * 2 ** 20;   // keep 256 MiB free on every account
export const SPLIT_MIN = 256 * 2 ** 20; // files under 256 MiB go whole to one account
export const PART_TARGET = 256 * 2 ** 20; // aim for parts of about 256 MiB: many parallel streams per file
const MAX_PER_ACCOUNT = 8;
export const PART_MAX = 2 * 2 ** 30;   // no single part is bigger than 2 GiB, so big files upload as several parallel streams
const MIN_SHARE = 64 * 2 ** 20;        // an account that would hold less than 64 MiB of a file sits this one out

export function planParts(accs, size) {
  const usable = accs.filter(x => x.free > 0);
  const fits = usable.filter(x => x.free >= size).sort((x, y) => x.free - y.free);
  // Small files: best fit on the smallest account that holds the whole file.
  if (size < SPLIT_MIN && fits.length) return [{ a: fits[0].a, size }];
  if (usable.reduce((s, x) => s + x.free, 0) < size) return null;

  // Big files: give each account a share in proportion to its free space, so they all finish at about the same time.
  // Accounts whose share would be tiny are dropped and the rest share the file again.
  let pool = [...usable].sort((x, y) => y.free - x.free);
  let shares;
  for (;;) {
    const total = pool.reduce((s, x) => s + x.free, 0);
    shares = pool.map(x => ({ a: x.a, size: Math.floor(size * x.free / total) }));
    const tiny = shares.findIndex(x => x.size < MIN_SHARE);
    if (tiny < 0 || pool.length === 1 || size < MIN_SHARE * pool.length) break;
    pool = pool.filter((_, i) => i !== tiny);
  }
  // Rounding leftovers go to the account with the most room.
  const given = shares.reduce((s, x) => s + x.size, 0);
  if (given < size) shares[0].size += size - given;

  // Cut each account's share into parts of at most PART_MAX; each part is its own parallel upload.
  const lanes = [];
  for (const sh of shares) {
    if (sh.size <= 0) continue;
    const lane = [];
    const n = Math.max(Math.ceil(sh.size / PART_MAX), Math.min(MAX_PER_ACCOUNT, Math.ceil(sh.size / PART_TARGET)));
    const base = Math.floor(sh.size / n);
    for (let i = 0; i < n; i++) {
      const part = i === n - 1 ? sh.size - base * (n - 1) : base;
      lane.push({ a: sh.a, size: part });
    }
    lanes.push(lane);
  }
  // Interleave accounts (A,B,C,A,B,C...). Parts upload in plan order, so every Google account is busy from the first
  // second instead of one account taking all the early slots. Offsets follow plan order, so the file still joins correctly.
  const plan = [];
  for (let i = 0; ; i++) {
    let any = false;
    for (const l of lanes) if (i < l.length) { plan.push(l[i]); any = true; }
    if (!any) break;
  }
  return plan.length ? plan : null;
}
