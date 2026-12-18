import { NextResponse } from 'next/server';
import { requireVipAdmin, dbError } from '@/lib/server/guard';
import { adminSnapshot, txt } from '@/lib/server/storeAdmin';
import { normalizeCode, validCode } from '@/lib/server/coupons';
import { getMemberName } from '@/lib/server/discord';

export const dynamic = 'force-dynamic';
const MAX_MEMBERS = 100;

async function clean(d: Record<string, any>) {
  const code = normalizeCode(d.code);
  if (!validCode(code)) return { error: 'Code: 3–32 letters, numbers, - or _.' };
  const kind = d.kind === 'fixed' ? 'fixed' : 'percent';
  const amount = Math.round(Number(d.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || (kind === 'percent' && amount > 100) || amount > 1_000_000)
    return { error: kind === 'percent' ? 'Discount must be between 1 and 100%.' : 'Check the discount amount.' };
  // accepts IDs, <@mentions> or a pasted list
  const ids = Array.from(new Set(String(d.discord_ids ?? '').match(/\d{15,25}/g) ?? []));
  if (ids.length > MAX_MEMBERS) return { error: `Maximum ${MAX_MEMBERS} members per coupon.` };
  const int = (v: unknown) => (v === '' || v === null || v === undefined ? null : Math.floor(Number(v)));
  const maxUses = int(d.max_uses), perUser = int(d.per_user) ?? 1;
  if ((maxUses !== null && !(maxUses > 0)) || !(perUser > 0)) return { error: 'Uses must be 1 or more.' };
  const minTotal = Number(d.min_total || 0);
  if (!Number.isFinite(minTotal) || minTotal < 0) return { error: 'Check the minimum order.' };
  const ends = d.ends_at ? new Date(d.ends_at) : null;
  if (ends && isNaN(ends.getTime())) return { error: 'Check the end date.' };

  // names for the admin list (members not in the server are kept, marked as unknown)
  const names: Record<string, string> = {};
  const found = await Promise.all(ids.map((id) => getMemberName(id)));
  ids.forEach((id, i) => { if (found[i]) names[id] = found[i]!; });
  return {
    row: {
      code, kind, amount, discord_ids: ids, member_names: names, max_uses: maxUses, per_user: perUser,
      min_total: Math.round(minTotal * 100) / 100, ends_at: ends?.toISOString() ?? null, active: d.active !== false, note: txt(d.note, 300),
    },
    missing: ids.filter((_, i) => !found[i]),
  };
}

const taken = (msg: string) => /duplicate|unique/i.test(msg);
const withWarning = async (missing: string[]) => {
  const res = await adminSnapshot();
  if (!missing.length || !res.ok) return res;
  return NextResponse.json({ ...(await res.json()), warning: `Not found in the Discord server: ${missing.join(', ')}` });
};

export async function POST(req: Request) {
  const g = await requireVipAdmin();
  if (g.error) return g.error;
  const c = await clean(await req.json().catch(() => ({})));
  if ('error' in c) return NextResponse.json({ error: c.error }, { status: 400 });
  const { error } = await g.client.from('store_coupons').insert({ ...c.row, created_by: g.who });
  if (error) return taken(error.message) ? NextResponse.json({ error: 'This code already exists.' }, { status: 409 }) : dbError(error.message);
  return withWarning(c.missing);
}

export async function PATCH(req: Request) {
  const g = await requireVipAdmin();
  if (g.error) return g.error;
  const body = await req.json().catch(() => ({}));
  if (typeof body.id !== 'string') return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  const c = await clean(body);
  if ('error' in c) return NextResponse.json({ error: c.error }, { status: 400 });
  const { error } = await g.client.from('store_coupons').update(c.row).eq('id', body.id);
  if (error) return taken(error.message) ? NextResponse.json({ error: 'This code already exists.' }, { status: 409 }) : dbError(error.message);
  return withWarning(c.missing);
}

export async function DELETE(req: Request) {
  const g = await requireVipAdmin();
  if (g.error) return g.error;
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  const { error } = await g.client.from('store_coupons').delete().eq('id', id);
  if (error) return dbError(error.message);
  return adminSnapshot(); // past orders keep their code and discount
}
