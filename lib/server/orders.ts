// Store orders ("Send order" in the cart). Server only.
// The order is priced here from the store's own data, saved, then posted in a Discord channel.
import { db } from './db';
import { DISCORD_LOOK, SITE } from '@/lib/site';
import { round, type LiveStorefront, type Period } from './store';
import type { Message } from './messages';
import { vipAdminRoleIds } from './discord';
import { applyCoupon } from './coupons';

export type CartItem = { kind: 'product' | 'bundle'; id: string };
export type OrderStatus = 'new' | 'in_progress' | 'completed' | 'cancelled';
export const ORDER_STATUSES: OrderStatus[] = ['new', 'in_progress', 'completed', 'cancelled'];
export const MAX_NOTE = 500;
export const MAX_OPEN_ORDERS = 5;
const MAX_ITEMS = 20;

export type OrderLine = {
  kind: 'product' | 'bundle'; id: string; name_en: string; name_ar: string;
  period: Period | null; price: number; final: number; includes: string[];
};
export type OrderRow = {
  id: string; order_no: number; discord_id: string; discord_name: string; avatar: string | null;
  items: OrderLine[]; subtotal: number; total: number; currency: string; note: string; status: OrderStatus;
  staff_note: string | null; handled_by: string | null; handled_at: string | null; discord_sent: boolean; channel_id: string | null; created_at: string;
  coupon_code?: string | null; discount?: number; claimed_by?: string | null; claimed_by_id?: string | null;
};

export { OrderError } from './orderError';
import { OrderError } from './orderError';

const soldOut = (n: { en: string; ar: string }) =>
  new OrderError(`“${n.en}” is sold out. Remove it from your cart to continue. / نفدت كمية «${n.ar}»، أزله من السلة للمتابعة.`, 409);

/** The product id in the database's "sold_out:<id>" error (009_store_stock.sql), or null for any other error. */
export const soldOutId = (message?: string) => /sold_out:([0-9a-f-]{36})/.exec(message ?? '')?.[1] ?? null;

/** Prices a cart from the store's data. Prices sent by the browser are never used. */
export function priceCart(items: CartItem[], sf: LiveStorefront) {
  if (!items.length) throw new OrderError('Your cart is empty. / السلة فارغة.');
  if (items.length > MAX_ITEMS) throw new OrderError(`Maximum ${MAX_ITEMS} items per order. / الحد الأقصى ${MAX_ITEMS} منتجًا.`);

  const productIds: string[] = []; // one per unit needed, also from bundles
  const gone = new OrderError('Something in your cart is no longer available. Refresh the page. / أحد المنتجات لم يعد متاحًا، حدّث الصفحة.', 409);
  const lines: OrderLine[] = [];
  const inBundles = new Set<string>();
  for (const i of items.filter((x) => x.kind === 'bundle')) {
    const b = sf.bundles.find((x) => x.id === i.id);
    if (!b) throw gone;
    if (lines.some((l) => l.id === b.id)) continue;
    if (b.soldOut) throw soldOut(b.name);
    b.items.forEach((x) => { inBundles.add(x.id); productIds.push(x.id); });
    lines.push({ kind: 'bundle', id: b.id, name_en: b.name.en, name_ar: b.name.ar, period: null, price: b.price, final: b.finalPrice, includes: b.items.map((x) => x.name.en) });
  }
  for (const i of items.filter((x) => x.kind === 'product')) {
    const p = sf.products.find((x) => x.id === i.id);
    if (!p) throw gone;
    // already part of a bundle in this order, or listed twice → don't charge twice
    if (inBundles.has(p.id) || lines.some((l) => l.id === p.id)) continue;
    if (p.soldOut) throw soldOut(p.name);
    productIds.push(p.id);
    lines.push({ kind: 'product', id: p.id, name_en: p.name.en, name_ar: p.name.ar, period: p.period, price: p.price, final: p.salePrice ?? p.price, includes: [] });
  }
  // two bundles can share a product: make sure there are enough for both
  for (const p of sf.products) if (p.left !== null && productIds.filter((id) => id === p.id).length > p.left) throw soldOut(p.name);
  return {
    lines,
    productIds,
    subtotal: round(lines.reduce((s, l) => s + l.price, 0)),
    total: round(lines.reduce((s, l) => s + l.final, 0)),
  };
}


/* ───────── Discord: a private channel per order (like a ticket), or a staff webhook ───────── */

const API = 'https://discord.com/api/v10';
const VIEW = 1 << 10, SEND = 1 << 11, EMBED = 1 << 14, ATTACH = 1 << 15, HISTORY = 1 << 16;
const PLAYER_OPEN = VIEW | SEND | HISTORY | ATTACH | EMBED;
const PLAYER_CLOSED = VIEW | HISTORY; // after complete/cancel: can read, can't write

const snowflake = (v?: string) => (v && /^\d{5,25}$/.test(v.trim()) ? v.trim() : null);
/** Role pinged and allowed in order channels (falls back to the VIP tickets role). */
export const ordersRole = () => snowflake(process.env.DISCORD_ORDERS_ROLE_ID) ?? snowflake(process.env.DISCORD_ROLEID_TICKET_VIP);
const category = () => snowflake(process.env.DISCORD_ORDERS_CATEGORY_ID);
const guild = () => snowflake(process.env.DISCORD_GUILD_ID);

/** true when orders can reach Discord in some way */
export const ordersDiscordReady = () =>
  !!((category() && guild() && process.env.DISCORD_BOT_TOKEN) || process.env.DISCORD_ORDERS_WEBHOOK || process.env.DISCORD_TICKET_VIP_WEBHOOK);

/** Claim / Delete buttons need the website set as the bot's Interactions Endpoint (DISCORD_PUBLIC_KEY). */
export const buttonsEnabled = () => !!process.env.DISCORD_PUBLIC_KEY?.trim();

/** Buttons under the order message in its channel. */
export function orderButtons(orderId: string, claimedBy?: string | null) {
  return [{
    type: 1,
    components: [
      claimedBy
        ? { type: 2, style: 2, label: cut(`Claimed by ${claimedBy}`, 80), emoji: { name: '🙋' }, custom_id: `order:claim:${orderId}`, disabled: true }
        : { type: 2, style: 3, label: 'Claim', emoji: { name: '🙋' }, custom_id: `order:claim:${orderId}` },
      { type: 2, style: 4, label: 'Delete channel', emoji: { name: '🗑️' }, custom_id: `order:delete:${orderId}` },
    ],
  }];
}

export const channelUrl = (channelId: string | null | undefined) => (channelId && guild() ? `https://discord.com/channels/${guild()}/${channelId}` : null);

export async function bot(path: string, init: { method: string; body?: unknown }) {
  const r = await fetch(API + path, {
    method: init.method,
    headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json', 'X-Audit-Log-Reason': 'VIP store order' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  const data = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, data };
}

let botId: string | null = null;

const PERIOD_LABEL: Record<Period, string> = { once: '', month: ' / month', season: ' / season' };
const cash = (n: number, cur: string) => `${Number(n).toFixed(2)} ${cur}`;
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** The Discord message for an order. `inChannel` = posted in the order's own channel. */
export function orderPayload(o: OrderRow, inChannel = false) {
  const lines = o.items.map((l) => {
    const old = l.final < l.price ? ` ~~${cash(l.price, o.currency)}~~` : '';
    const inc = l.includes.length ? `\n   ↳ ${l.includes.join(', ')}` : '';
    return `• **${l.name_en}** —${old} ${cash(l.final, o.currency)}${l.period ? PERIOD_LABEL[l.period] : ''}${inc}`;
  });
  const roleId = ordersRole();
  const saved = round(o.subtotal - o.total);
  const ping = roleId ? `<@&${roleId}> — ` : '';
  return {
    username: 'VIP Store',
    avatar_url: DISCORD_LOOK.avatar,
    content: inChannel
      ? `${ping}<@${o.discord_id}>\nThanks for your order **#${o.order_no}**! Staff will reply here to arrange payment and delivery.\nشكرًا لطلبك رقم **${o.order_no}**! سترد الإدارة هنا لإكمال الدفع والتسليم.`
      : `${ping}New order **#${o.order_no}** from <@${o.discord_id}>`,
    // only these may be pinged, whatever the player writes in the note
    allowed_mentions: { parse: [] as string[], users: [o.discord_id], roles: roleId ? [roleId] : [] },
    embeds: [
      {
        title: `🛒 Order #${o.order_no}`,
        url: `${SITE.url}/admin/store`,
        color: DISCORD_LOOK.color,
        image: { url: DISCORD_LOOK.banner },
        timestamp: o.created_at,
        ...(o.avatar ? { author: { name: cut(o.discord_name, 256), icon_url: o.avatar } } : { author: { name: cut(o.discord_name, 256) } }),
        description: cut(lines.join('\n'), 4000),
        fields: [
          { name: 'Total', value: `**${cash(o.total, o.currency)}**${saved > 0 ? ` (saved ${cash(saved, o.currency)})` : ''}`, inline: true },
          ...(o.coupon_code ? [{ name: 'Coupon', value: `\`${o.coupon_code}\` −${cash(Number(o.discount ?? 0), o.currency)}`, inline: true }] : []),
          { name: 'Discord ID', value: o.discord_id, inline: true },
          ...(o.note ? [{ name: 'Player note', value: '```' + cut(o.note.replace(/```/g, "'''"), 1000) + '```', inline: false }] : []),
        ],
        footer: { text: 'Glory RP | جلوري' },
      },
    ],
  };
}

/** Opens #order-1001 in the orders category: only the player, the orders role, VIP admins and the bot can see it. */
async function openChannel(o: OrderRow): Promise<{ ok: true; channelId: string } | { ok: false; error: string }> {
  const g = guild()!;
  if (!botId) {
    const me = await bot('/users/@me', { method: 'GET' });
    if (!me.ok) return { ok: false, error: `Bot login failed (${me.status}). Check DISCORD_BOT_TOKEN.` };
    botId = String(me.data.id);
  }
  const staff = Array.from(new Set([ordersRole(), ...vipAdminRoleIds()].filter((x): x is string => !!x)));
  const base = [
    { id: g, type: 0, allow: '0', deny: String(VIEW) }, // @everyone can't see it
    { id: botId, type: 1, allow: String(PLAYER_OPEN), deny: '0' },
    ...staff.map((id) => ({ id, type: 0, allow: String(PLAYER_OPEN), deny: '0' })),
  ];
  const player = { id: o.discord_id, type: 1, allow: String(PLAYER_OPEN), deny: '0' };
  const make = (overwrites: object[]) =>
    bot(`/guilds/${g}/channels`, {
      method: 'POST',
      body: { name: `order-${o.order_no}`, type: 0, parent_id: category(), topic: `VIP order #${o.order_no} — ${o.discord_name} (${o.discord_id})`, permission_overwrites: overwrites },
    });
  let ch = await make([...base, player]);
  // a player who isn't in the server can't be added; open it for staff anyway
  if (!ch.ok && ch.status === 400) ch = await make(base);
  if (!ch.ok) {
    const why = ch.status === 403 ? 'the bot needs Manage Channels and Manage Roles' : ch.status === 404 ? 'check DISCORD_ORDERS_CATEGORY_ID' : `Discord answered ${ch.status}`;
    return { ok: false, error: `Could not open the order channel: ${why}.` };
  }
  const channelId = String(ch.data.id);
  const { username: _u, avatar_url: _a, ...msg } = orderPayload(o, true); // webhook-only fields
  const sent = await bot(`/channels/${channelId}/messages`, { method: 'POST', body: buttonsEnabled() ? { ...msg, components: orderButtons(o.id) } : msg });
  if (!sent.ok) console.error(`[orders] channel opened but message failed (${sent.status})`);
  return { ok: true, channelId };
}

async function viaWebhook(o: OrderRow): Promise<{ ok: true } | { ok: false; error: string }> {
  const webhook = process.env.DISCORD_ORDERS_WEBHOOK || process.env.DISCORD_TICKET_VIP_WEBHOOK;
  if (!webhook) return { ok: false, error: 'No orders channel set up (DISCORD_ORDERS_CATEGORY_ID or DISCORD_ORDERS_WEBHOOK).' };
  try {
    const r = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(orderPayload(o)), cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return { ok: false, error: `Discord answered ${r.status}: ${(await r.text().catch(() => '')).slice(0, 150)}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `Could not reach Discord (${(e as Error).name}).` };
  }
}

/** Opens the order's private channel (or, if that isn't set up / fails, posts in the staff webhook) and remembers it. */
export async function postOrder(o: OrderRow): Promise<{ ok: true; channelId?: string } | { ok: false; error: string }> {
  let channelError: string | null = null;
  if (category() && guild() && process.env.DISCORD_BOT_TOKEN) {
    try {
      const c = await openChannel(o);
      if (c.ok) {
        const { error } = (await db()?.from('store_orders').update({ discord_sent: true, channel_id: c.channelId }).eq('id', o.id)) ?? {};
        if (error) console.error('[orders] could not save the channel:', error.message);
        return { ok: true, channelId: c.channelId };
      }
      channelError = c.error;
    } catch (e) {
      channelError = `Could not reach Discord (${(e as Error).name}).`;
    }
    console.error(`[orders] #${o.order_no}:`, channelError);
  }
  const w = await viaWebhook(o);
  if (!w.ok) return { ok: false, error: channelError ? `${channelError} ${w.error}` : w.error };
  const { error } = (await db()?.from('store_orders').update({ discord_sent: true }).eq('id', o.id)) ?? {};
  if (error) console.error('[orders] could not mark as posted:', error.message);
  return { ok: true };
}

const STATUS_TEXT: Record<OrderStatus, string> = {
  new: '🔄 Reopened · أُعيد فتح الطلب',
  in_progress: '⏳ In progress · قيد التنفيذ',
  completed: '✅ Completed · اكتمل الطلب',
  cancelled: '❌ Cancelled · تم إلغاء الطلب',
};

/** Writes the new status in the order's channel; closed orders become read-only for the player. */
export async function updateOrderChannel(o: OrderRow, status: OrderStatus, note: string, by: string) {
  if (!o.channel_id || !process.env.DISCORD_BOT_TOKEN) return;
  try {
    await bot(`/channels/${o.channel_id}/messages`, {
      method: 'POST',
      body: {
        content: `<@${o.discord_id}> **${STATUS_TEXT[status]}** — ${cut(by, 80)}${note ? `\n> ${cut(note, 500).replace(/\n/g, '\n> ')}` : ''}`,
        allowed_mentions: { parse: [], users: [o.discord_id] },
      },
    });
    const closed = status === 'completed' || status === 'cancelled';
    await bot(`/channels/${o.channel_id}/permissions/${o.discord_id}`, {
      method: 'PUT',
      body: { type: 1, allow: String(closed ? PLAYER_CLOSED : PLAYER_OPEN), deny: String(closed ? SEND : 0) },
    });
  } catch (e) {
    console.error('[orders] channel update failed:', (e as Error).message);
  }
}

/** Saves the order, then posts it. A Discord problem never loses the order. */
export async function createOrder(opts: {
  discordId: string; discordName: string; avatar: string | null; items: CartItem[]; note: string; storefront: LiveStorefront; coupon?: string;
}): Promise<OrderRow> {
  const client = db();
  if (!client) throw new OrderError('The store is not set up yet.', 503);
  const priced = priceCart(opts.items, opts.storefront);
  const { lines, subtotal } = priced;
  // coupon is checked again here: what the cart showed is never trusted
  const coupon = opts.coupon?.trim() ? await applyCoupon(client, opts.coupon, opts.discordId, priced.total) : null;
  const total = round(priced.total - (coupon?.discount ?? 0));

  const open = await client.from('store_orders').select('id', { count: 'exact', head: true }).eq('discord_id', opts.discordId).eq('status', 'new');
  if ((open.count ?? 0) >= MAX_OPEN_ORDERS)
    throw new OrderError('You already have several orders waiting. Please wait for staff to handle them. / لديك عدة طلبات قيد الانتظار، يرجى انتظار الإدارة.', 429);

  const row = {
    discord_id: opts.discordId,
    discord_name: opts.discordName,
    avatar: opts.avatar,
    items: lines,
    subtotal,
    total,
    currency: opts.storefront.currency,
    note: opts.note.trim().slice(0, MAX_NOTE),
    ...(coupon ? { coupon_code: coupon.code, discount: coupon.discount } : {}),
  };
  const insert = (values: object) => client.from('store_orders').insert(values).select('*').single();
  // the database counts the stock down in the same step, and refuses if someone else just took the last one
  let { data, error } = await insert({ ...row, product_ids: priced.productIds });
  if (error?.code === 'PGRST204' && error.message.includes('product_ids')) ({ data, error } = await insert(row)); // 009 SQL not run yet
  const gone = soldOutId(error?.message);
  if (gone) throw soldOut(opts.storefront.products.find((p) => p.id === gone)?.name ?? { en: 'An item', ar: 'أحد المنتجات' });
  if (error) {
    console.error('[orders] insert failed:', error.message);
    throw new OrderError('Your order could not be saved. Please try again later. / تعذر حفظ طلبك، حاول لاحقًا.', 500);
  }
  const order = data as OrderRow;
  const posted = await postOrder(order);
  if (!posted.ok) console.error(`[orders] #${order.order_no} saved but not posted:`, posted.error);
  return posted.ok ? { ...order, discord_sent: true, channel_id: posted.channelId ?? null } : order;
}

/** What the player is told when the order is received or its status changes. */
export function orderMessage(no: number, status: OrderStatus): Message {
  const t: Record<OrderStatus, Omit<Message, 'link'>> = {
    new: {
      icon: '🛒',
      title: { en: `We received your order #${no}`, ar: `تم استلام طلبك رقم ${no}` },
      body: { en: 'Staff will contact you on Discord to complete it.', ar: 'ستتواصل معك الإدارة في الديسكورد لإكماله.' },
    },
    in_progress: {
      icon: '⏳',
      title: { en: `Your order #${no} is being handled`, ar: `طلبك رقم ${no} قيد التنفيذ` },
      body: { en: 'Staff are working on it.', ar: 'تعمل الإدارة عليه الآن.' },
    },
    completed: {
      icon: '✅',
      title: { en: `Your order #${no} is complete`, ar: `اكتمل طلبك رقم ${no}` },
      body: { en: 'Thank you for supporting Glory RP!', ar: 'شكرًا لدعمك جلوري!' },
    },
    cancelled: {
      icon: '❌',
      title: { en: `Your order #${no} was cancelled`, ar: `تم إلغاء طلبك رقم ${no}` },
      body: { en: 'If you have questions, open a ticket on Discord.', ar: 'للاستفسار، افتح تذكرة في الديسكورد.' },
    },
  };
  return { ...t[status], link: '/vipshop' };
}
