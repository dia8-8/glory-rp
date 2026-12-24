import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { db, TABLE, type Submission } from '@/lib/server/db';
import { getAccess, departmentsFor } from '@/lib/server/discord';
import { refreshProfiles, MAX_PROFILES } from '@/lib/server/profiles';

export const dynamic = 'force-dynamic';

/** POST { ids: discordId[] } → { profiles: { [discordId]: { discord_name, display_name, avatar } } }, only for players whose submissions this member can see. */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const access = await getAccess(session?.user?.id);
  const depts = departmentsFor(access);
  if (!access.staff && !depts.length) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const client = db();
  if (!client) return NextResponse.json({ error: 'Supabase is not configured' }, { status: 503 });

  const body = await req.json().catch(() => null);
  const ids = (Array.isArray(body?.ids) ? body.ids : [])
    .filter((x: unknown): x is string => typeof x === 'string' && /^\d{5,25}$/.test(x))
    .slice(0, MAX_PROFILES);
  if (!ids.length) return NextResponse.json({ profiles: {} });

  let query = client.from(TABLE).select('*').in('discord_id', ids);
  if (!access.staff) query = query.eq('kind', 'job').in('category', depts);
  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ profiles: await refreshProfiles(client, (data ?? []) as Submission[]) });
}
