/* Caps for the two public registration endpoints.
   The per-address key alone is not enough: `x-forwarded-for` is the client's
   to write, so every request can claim a fresh address. These counters do not
   look at the address at all — they bound what the whole internet can do in an
   hour, which is what protects the login-number space and the status lookup.
   In memory, like lib/loginLimit: one container serves the site. */
const buckets = new Map<string, { n: number; until: number }>();

/** Count one hit on `key`; true while it is still under `max` in `windowMs`. */
export function take(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  /* Keys come from callers; drop the expired ones now and then. */
  if (buckets.size > 5000) for (const [k, v] of buckets) if (now >= v.until) buckets.delete(k);
  let b = buckets.get(key);
  if (!b || now >= b.until) { b = { n: 0, until: now + windowMs }; buckets.set(key, b); }
  if (b.n >= max) return false;
  b.n++;
  return true;
}

/** Peek without counting. */
export function over(key: string, max: number): boolean {
  const b = buckets.get(key);
  return !!b && Date.now() < b.until && b.n >= max;
}

export const HOUR = 60 * 60_000;
export const BUSY_AR = 'الضغط كبير على التسجيل الآن. حاول بعد قليل.';
