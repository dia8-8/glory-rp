import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { db } from '@/lib/server/db';
import { getStorefront } from '@/lib/server/store';
import { OrderError, priceCart, type CartItem } from '@/lib/server/orders';
import { applyCoupon, couponThrottle } from '@/lib/server/coupons';
import { round } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

/** POST { code, items } → { code, discount, total } for the cart (the order checks it again). */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const discordId = session?.user?.id;
  if (!discordId) return NextResponse.json({ error: 'Sign in with Discord to use a coupon. / سجّل الدخول بالديسكورد لاستخدام الكوبون.' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const items: CartItem[] = (Array.isArray(body?.items) ? body.items.slice(0, 50) : [])
    .filter((x: any) => (x?.kind === 'product' || x?.kind === 'bundle') && typeof x?.id === 'string')
    .map((x: any) => ({ kind: x.kind, id: x.id }));
  try {
    couponThrottle(discordId);
    const client = db();
    const sf = await getStorefront();
    if (!client || sf.mode !== 'orders') throw new OrderError('Coupons are not available right now. / الكوبونات غير متاحة حاليًا.', 409);
    const { total } = priceCart(items, sf);
    const c = await applyCoupon(client, String(body?.code ?? ''), discordId, total);
    return NextResponse.json({ code: c.code, discount: c.discount, total: round(total - c.discount) });
  } catch (e) {
    if (e instanceof OrderError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error('[coupon]', (e as Error).message);
    return NextResponse.json({ error: 'Something went wrong. / حدث خطأ.' }, { status: 500 });
  }
}
