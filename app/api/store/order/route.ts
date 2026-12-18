import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getStorefront } from '@/lib/server/store';
import { channelUrl, createOrder, orderMessage, OrderError, type CartItem } from '@/lib/server/orders';
import { notify } from '@/lib/server/notify';
import { CouponError } from '@/lib/server/orderError';

export const dynamic = 'force-dynamic';

const lastOrder = new Map<string, number>(); // stops double clicks and spam (per server instance)
const GAP_MS = 15_000;

/** POST { items: [{ kind, id }], note? } → saves the order and posts it in Discord. Needs a Discord sign-in. */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const discordId = session?.user?.id;
  if (!discordId) return NextResponse.json({ error: 'Sign in with Discord first. / سجّل الدخول بالديسكورد أولًا.' }, { status: 401 });

  const body = await req.json().catch(() => null);
  const raw: any[] = Array.isArray(body?.items) ? body.items.slice(0, 50) : [];
  const items: CartItem[] = [];
  for (const x of raw) {
    if ((x?.kind !== 'product' && x?.kind !== 'bundle') || typeof x?.id !== 'string') return NextResponse.json({ error: 'Bad request' }, { status: 400 });
    items.push({ kind: x.kind, id: x.id });
  }

  if (Date.now() - (lastOrder.get(discordId) ?? 0) < GAP_MS)
    return NextResponse.json({ error: 'Please wait a few seconds before sending again. / انتظر قليلًا قبل الإرسال مرة أخرى.' }, { status: 429 });
  lastOrder.set(discordId, Date.now());

  try {
    const storefront = await getStorefront();
    if (storefront.mode !== 'orders') throw new OrderError('Orders are closed right now. / الطلبات مغلقة حاليًا.', 409);
    const order = await createOrder({
      discordId,
      discordName: session?.user?.name || 'Unknown',
      avatar: typeof session?.user?.image === 'string' ? session.user.image : null,
      items,
      note: typeof body?.note === 'string' ? body.note : '',
      coupon: typeof body?.coupon === 'string' ? body.coupon.slice(0, 40) : undefined,
      storefront,
    });
    const channel = channelUrl(order.channel_id);
    const msg = orderMessage(order.order_no, 'new');
    await notify(discordId, channel ? { ...msg, body: { en: 'Your private order channel is open on Discord. Staff will reply there.', ar: 'تم فتح قناة خاصة لطلبك في الديسكورد، سترد الإدارة هناك.' } } : msg);
    return NextResponse.json({ orderNo: order.order_no, total: order.total, currency: order.currency, channel });
  } catch (e) {
    lastOrder.delete(discordId); // a failed order may be retried right away
    if (e instanceof OrderError) return NextResponse.json({ error: e.message, coupon: e instanceof CouponError }, { status: e.status });
    console.error('[orders]', (e as Error).message);
    return NextResponse.json({ error: 'Something went wrong, please try again. / حدث خطأ، حاول مرة أخرى.' }, { status: 500 });
  }
}
