import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { db, TABLE } from '@/lib/server/db';
import { getAccess, departmentsFor } from '@/lib/server/discord';
import { fillDisplayNames, noDisplayColumn } from '@/lib/server/displayNames';

export const dynamic = 'force-dynamic';

const STATUSES = ['pending', 'accepted', 'rejected', 'under18', 'closed'];
const STAFF_KINDS = ['interview', 'cityhall', 'ticket']; // job applications live in the department view

/**
 * GET ?status=&kind=&q=                     → staff view: interviews, tickets, city hall (no job applications)
 * GET ?view=jobs&department=police&status=  → department view: job applications, only for departments
 *                                              the member leads (admins: all departments)
 * Newest first, max 100.
 */
export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  const access = await getAccess(session?.user?.id);

  const client = db();
  if (!client) return NextResponse.json({ error: 'Supabase is not configured' }, { status: 503 });

  const url = new URL(req.url);
  const view = url.searchParams.get('view') === 'jobs' ? 'jobs' : 'staff';
  const status = url.searchParams.get('status');
  const kind = url.searchParams.get('kind');
  const department = url.searchParams.get('department');
  const q = url.searchParams.get('q')?.trim();

  let kinds: string[];
  let depts: string[] | null = null;
  if (view === 'jobs') {
    const allowed = departmentsFor(access);
    if (!allowed.length) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    kinds = ['job'];
    depts = department && allowed.includes(department) ? [department] : allowed;
  } else {
    if (!access.staff) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    kinds = kind && STAFF_KINDS.includes(kind) ? [kind] : STAFF_KINDS;
  }

  let pending = client.from(TABLE).select('id', { count: 'exact', head: true }).eq('status', 'pending').in('kind', view === 'jobs' ? kinds : STAFF_KINDS);
  if (depts) pending = pending.in('category', depts);

  // Search: display name, username (with or without @) or Discord ID
  const list = (searchDisplay: boolean) => {
    let query = client.from(TABLE).select('*').in('kind', kinds).order('created_at', { ascending: false }).limit(100);
    if (depts) query = query.in('category', depts);
    if (status && STATUSES.includes(status)) query = query.eq('status', status);
    if (q) {
      const text = q.replace(/^@/, '').replace(/[%,()"\\]/g, '');
      const parts = [`discord_name.ilike.%${text}%`, `discord_id.eq.${q.replace(/\D/g, '') || '0'}`];
      if (searchDisplay) parts.push(`display_name.ilike.%${text}%`);
      query = query.or(parts.join(','));
    }
    return query;
  };

  const [first, counts] = await Promise.all([list(true), pending]);
  // Until 008_submission_display_name.sql is run, search by username and ID only
  const { data, error } = noDisplayColumn(first.error) ? await list(false) : first;
  if (error) {
    const missing = /relation .* does not exist|Could not find the table/i.test(error.message);
    return NextResponse.json({ error: missing ? 'table-missing' : error.message }, { status: missing ? 503 : 500 });
  }
  return NextResponse.json({ items: await fillDisplayNames(client, data ?? []), pending: counts.count ?? 0 });
}
