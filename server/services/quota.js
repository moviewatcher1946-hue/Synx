// Short-lived free-space cache with a reservation ledger. A folder upload asks for a plan per file: without this every
// plan re-queried Google for every account (slow), and two plans made at once could both claim the same free space.
// Reservations are dropped when the cached figure refreshes, because by then Google's own "used" includes them.
export function createFreeSpace({load, margin = 0, ttl = 15000, now = Date.now}) {
  const cache = new Map(), inflight = new Map();
  const get = async a => {
    const e = cache.get(a.k);
    if (e && now() - e.at <= ttl) return e;
    // Plans that arrive together share one Google lookup instead of each making their own.
    if (!inflight.has(a.k)) inflight.set(a.k, load(a).then(q => {
      const n = {at: now(), limit: q.limit, used: q.used, reserved: 0}; cache.set(a.k, n); return n;
    }).finally(() => inflight.delete(a.k)));
    return inflight.get(a.k);
  };
  return {
    // Loads what is missing, then plans and reserves in one synchronous step, so concurrent plans cannot overlap.
    async plan(accounts, size, planParts) {
      await Promise.all(accounts.map(get));
      const list = accounts.map(a => { const e = cache.get(a.k); return {a, free: e.limit - e.used - e.reserved - margin}; });
      const plan = planParts(list, size);
      if (plan) for (const p of plan) cache.get(p.a.k).reserved += p.size;
      return plan;
    },
    forget(k) { cache.delete(k); },
  };
}
