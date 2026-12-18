// VIP store coupon codes (orders mode). Server only.
// A coupon can be limited to listed Discord members, a number of uses, an end date and a minimum order.
import type { SupabaseClient } from '@supabase/supabase-js';
import { round } from './store';
import { CouponError } from './orderError';

export type CouponRow = {
  id: string; code: string; kind: 'percent' | 'fixed'; amount: number; discord_ids: string[]; member_names: Record<string, string>;
  max_uses: number | null; per_user: number; min_total: number; ends_at: string | null; active: boolean; note: string;
  created_by: string | null; created_at: string;
};

export const normalizeCode = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase().replace(/\s+/g, '') : '');
export const validCode = (code: string) => /^[A-Z0-9_-]{3,32}$/.test(code);

/** Money taken off `total` by the coupon. */
export function couponDiscount(c: Pick<CouponRow, 'kind' | 'amount'>, total: number) {
  const off = c.kind === 'percent' ? total * Math.min(Number(c.amount), 100) / 100 : Number(c.amount);
  return round(Math.max(0, Math.min(off, total)));
}

const bad = (en: string, ar: string, status = 400) => new CouponError(`${en} / ${ar}`, status);
// same answer for "doesn't exist" and "not for you", so codes made for someone can't be discovered
const invalid = () => bad('This coupon code is not valid.', 'رمز الكوبون غير صالح.');

/** Pure rules — every reason a coupon can't be used. */
export function checkRules(
  c: CouponRow | null,
  ctx: { discordId: string; total: number; usedTotal: number; usedByMe: number; now?: number }
) {
  if (!c || !c.active) throw invalid();
  if (c.discord_ids.length && !c.discord_ids.includes(ctx.discordId)) throw invalid();
  if (c.ends_at && new Date(c.ends_at).getTime() <= (ctx.now ?? Date.now())) throw bad('This coupon has expired.', 'انتهت صلاحية هذا الكوبون.');
  if (c.max_uses !== null && ctx.usedTotal >= c.max_uses) throw bad('This coupon has been fully used.', 'تم استخدام هذا الكوبون بالكامل.');
  if (ctx.usedByMe >= c.per_user) throw bad('You already used this coupon.', 'لقد استخدمت هذا الكوبون من قبل.');
  if (ctx.total < Number(c.min_total)) throw bad(`This coupon needs an order of at least ${Number(c.min_total).toFixed(2)}.`, `هذا الكوبون يتطلب طلبًا بقيمة ${Number(c.min_total).toFixed(2)} على الأقل.`);
  return { code: c.code, discount: couponDiscount(c, ctx.total) };
}

/** Looks the code up and checks it for this player and cart total. Cancelled orders give their use back. */
export async function applyCoupon(client: SupabaseClient, rawCode: string, discordId: string, total: number) {
  const code = normalizeCode(rawCode);
  if (!validCode(code)) throw invalid();
  const { data, error } = await client.from('store_coupons').select('*').eq('code', code).maybeSingle();
  if (error) {
    console.error('[coupons]', error.message);
    throw bad('Coupons are not available right now.', 'الكوبونات غير متاحة حاليًا.', 503);
  }
  const uses = data
    ? await client.from('store_orders').select('discord_id').eq('coupon_code', code).neq('status', 'cancelled')
    : { data: [] as { discord_id: string }[], error: null };
  if (uses.error) throw bad('Coupons are not available right now.', 'الكوبونات غير متاحة حاليًا.', 503);
  const list = (uses.data ?? []) as { discord_id: string }[];
  return checkRules(data as CouponRow | null, {
    discordId,
    total,
    usedTotal: list.length,
    usedByMe: list.filter((u) => u.discord_id === discordId).length,
  });
}

/** Too many wrong guesses → wait (per player, per server instance). */
const tries = new Map<string, number[]>();
export function couponThrottle(discordId: string, max = 10, windowMs = 5 * 60_000) {
  const now = Date.now();
  const list = (tries.get(discordId) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) throw bad('Too many attempts. Try again in a few minutes.', 'محاولات كثيرة، حاول بعد دقائق.', 429);
  list.push(now);
  tries.set(discordId, list);
}
