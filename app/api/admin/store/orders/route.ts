import { NextResponse } from 'next/server';
import { requireVipAdmin, dbError } from '@/lib/server/guard';
import { ORDER_STATUSES, channelUrl, orderMessage, postOrder, soldOutId, updateOrderChannel, type OrderRow, type OrderStatus } from '@/lib/server/orders';
import { notify } from '@/lib/server/notify';
import { sendDM } from '@/lib/server/discord';
import { dmText } from '@/lib/server/messages';

export const dynamic = 'force-dynamic';

/** GET ?status=new&q=name → newest first, max 100 */
export async function GET(req: Request) {
  const g = await requireVipAdmin();
  if (g.error) return g.error;
  const url = new URL(req.url);
  const status = url.searchParams.get('status') as OrderStatus | null;
  const q = url.searchParams.get('q')?.trim();

  let query = g.client.from('store_orders').select('*').order('created_at', { ascending: false }).limit(100);
  if (status && ORDER_STATUSES.includes(status)) query = query.eq('status', status);
  if (q) {
    const digits = q.replace(/\D/g, '').slice(0, 25);
    const parts = [`discord_name.ilike.%${q.replace(/[%,()\\]/g, '')}%`];
    if (digits) parts.push(`discord_id.eq.${digits}`);
    if (digits && digits.length <= 9) parts.push(`order_no.eq.${digits}`);
    query = query.or(parts.join(','));
  }
  const [list, fresh] = await Promise.all([
    query,
    g.client.from('store_orders').select('id', { count: 'exact', head: true }).eq('status', 'new'),
  ]);
  if (list.error) return dbError(list.error.message);
  const items = (list.data as OrderRow[]).map((o) => ({ ...o, channel_url: channelUrl(o.channel_id) }));
  return NextResponse.json({ items, newCount: fresh.count ?? 0 });
}

/** PATCH { id, status, staff_note?, dm? } → updates the order and tells the player
 *  PATCH { id, resend: true }             → posts the order in the Discord channel again */
export async function PATCH(req: Request) {
  const g = await requireVipAdmin();
  if (g.error) return g.error;
  const body = await req.json().catch(() => ({}));
  if (typeof body.id !== 'string') return NextResponse.json({ error: 'Missing id' }, { status: 400 });

  const { data: cur, error: readErr } = await g.client.from('store_orders').select('*').eq('id', body.id).maybeSingle();
  if (readErr) return dbError(readErr.message);
  if (!cur) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const order = cur as OrderRow;

  if (body.resend === true) {
    const r = await postOrder(order);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 });
    const channel_id = 'channelId' in r ? r.channelId ?? order.channel_id : order.channel_id;
    return NextResponse.json({ item: { ...order, discord_sent: true, channel_id, channel_url: channelUrl(channel_id) } });
  }

  const status = body.status as OrderStatus;
  if (!ORDER_STATUSES.includes(status)) return NextResponse.json({ error: 'Bad status' }, { status: 400 });
  const note = typeof body.staff_note === 'string' ? body.staff_note.trim().slice(0, 500) : '';
  const { data: updated, error } = await g.client
    .from('store_orders')
    .update({ status, staff_note: note || null, handled_by: g.who, handled_at: new Date().toISOString() })
    .eq('id', order.id)
    .select('*')
    .single();
  const gone = soldOutId(error?.message);
  if (gone) {
    const { data: p } = await g.client.from('store_products').select('name_en, name_ar').eq('id', gone).maybeSingle();
    return NextResponse.json(
      { error: `Can’t reopen: no “${p?.name_en ?? 'item'}” left. Raise its remaining number first. / لا يمكن إعادة الفتح: نفدت كمية «${p?.name_ar ?? 'المنتج'}»، زد العدد المتبقي أولًا.` },
      { status: 409 }
    );
  }
  if (error) return dbError(error.message);

  if (status !== order.status || note) await updateOrderChannel(order, status, note, g.who);

  let dm: boolean | null = null;
  if (status !== 'new' && (status !== order.status || note)) {
    const m = orderMessage(order.order_no, status);
    const [, sent] = await Promise.all([
      notify(order.discord_id, m, note),
      body.dm !== false ? sendDM(order.discord_id, dmText(m, note)) : Promise.resolve(null),
    ]);
    dm = sent;
  }
  return NextResponse.json({ item: { ...updated, channel_url: channelUrl(updated.channel_id) }, dm });
}
