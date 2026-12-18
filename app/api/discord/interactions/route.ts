// Discord buttons under order messages (Claim / Delete channel).
// Set this URL as "Interactions Endpoint URL" of the bot's application in the Discord Developer Portal,
// and DISCORD_PUBLIC_KEY to that application's Public Key.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { db } from '@/lib/server/db';
import { adminRoleIds, vipAdminRoleIds } from '@/lib/server/discord';
import { bot, orderButtons, orderMessage, ordersRole, type OrderRow } from '@/lib/server/orders';
import { notify } from '@/lib/server/notify';
import { isSignedByDiscord } from '@/lib/server/discordVerify';

const ADMINISTRATOR = BigInt(1 << 3);
const EPHEMERAL = 64;

const reply = (content: string, extra: object = {}) =>
  NextResponse.json({ type: 4, data: { content, flags: EPHEMERAL, allowed_mentions: { parse: [] }, ...extra } });
const update = (data: object) => NextResponse.json({ type: 7, data });

export async function POST(req: Request) {
  const body = await req.text();
  if (!isSignedByDiscord(body, req.headers.get('x-signature-ed25519'), req.headers.get('x-signature-timestamp')))
    return new NextResponse('invalid request signature', { status: 401 });

  const i = JSON.parse(body);
  if (i.type === 1) return NextResponse.json({ type: 1 }); // PING when the URL is saved in the portal
  if (i.type !== 3) return reply('Unknown action.');

  const m = /^order:(claim|delete|delete-yes|delete-no):([0-9a-f-]{36})$/.exec(String(i.data?.custom_id ?? ''));
  if (!m) return reply('Unknown button.');
  const [, action, orderId] = m;

  // Staff only: orders role, VIP admins, website admins, or Discord server administrators
  const member = i.member;
  if (!member?.user) return reply('Use this inside the server.');
  const allowed = new Set([ordersRole(), ...vipAdminRoleIds(), ...adminRoleIds()].filter(Boolean) as string[]);
  const isStaff = (member.roles as string[]).some((r) => allowed.has(r)) || (BigInt(member.permissions ?? '0') & ADMINISTRATOR) === ADMINISTRATOR;
  if (!isStaff) return reply('Only staff can use this button. / هذا الزر للإدارة فقط.');

  const client = db();
  if (!client) return reply('The website database is not configured.');
  const { data, error } = await client.from('store_orders').select('*').eq('id', orderId).maybeSingle();
  if (error) return reply('Could not read the order. Try again.');
  if (!data) return reply('This order no longer exists on the website.');
  const order = data as OrderRow;
  const staffId: string = member.user.id;
  const staffName: string = member.nick || member.user.global_name || member.user.username;

  if (action === 'claim') {
    if (order.claimed_by_id && order.claimed_by_id !== staffId) return reply(`Already claimed by ${order.claimed_by}.`);
    const status = order.status === 'new' ? 'in_progress' : order.status;
    const now = new Date().toISOString();
    const { error: upErr } = await client
      .from('store_orders')
      .update({ claimed_by: staffName, claimed_by_id: staffId, handled_by: staffName, handled_at: now, status })
      .eq('id', order.id);
    if (upErr) return reply('Could not save the claim. Try again.');
    await Promise.all([
      bot(`/channels/${i.channel_id}/messages`, {
        method: 'POST',
        body: {
          content: `🙋 <@${staffId}> claimed this order and will help you, <@${order.discord_id}>.\n🙋 <@${staffId}> استلم هذا الطلب وسيساعدك.`,
          allowed_mentions: { parse: [], users: [order.discord_id] },
        },
      }).catch(() => null),
      status !== order.status ? notify(order.discord_id, orderMessage(order.order_no, status)) : null,
    ]);
    return update({ components: orderButtons(order.id, staffName) });
  }

  if (action === 'delete') {
    return reply('Delete this channel? This can’t be undone. The order stays saved on the website.\nحذف هذه القناة؟ لا يمكن التراجع، ويبقى الطلب محفوظًا في الموقع.', {
      components: [{
        type: 1,
        components: [
          { type: 2, style: 4, label: 'Delete', emoji: { name: '🗑️' }, custom_id: `order:delete-yes:${order.id}` },
          { type: 2, style: 2, label: 'Cancel', custom_id: `order:delete-no:${order.id}` },
        ],
      }],
    });
  }

  if (action === 'delete-no') return update({ content: 'Cancelled.', components: [] });

  // delete-yes: only the order's own channel can be deleted this way
  if (!order.channel_id || order.channel_id !== i.channel_id) return update({ content: 'This is not the channel of this order.', components: [] });
  const del = await bot(`/channels/${order.channel_id}`, { method: 'DELETE' }).catch(() => null);
  if (!del?.ok) return update({ content: `Could not delete the channel${del ? ` (Discord ${del.status})` : ''}. The bot needs Manage Channels.`, components: [] });
  await client.from('store_orders').update({ channel_id: null }).eq('id', order.id);
  return update({ content: 'Deleted.', components: [] });
}
