import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { db, TABLE } from '@/lib/server/db';
import { getAccess, departmentsFor } from '@/lib/server/discord';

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

  let query = client.from(TABLE).select('*').order('created_at', { ascending: false }).limit(100);
  let pending = client.from(TABLE).select('id', { count: 'exact', head: true }).eq('status', 'pending');

  if (view === 'jobs') {
    const allowed = departmentsFor(access);
    if (!allowed.length) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const depts = department && allowed.includes(department) ? [department] : allowed;
    query = query.eq('kind', 'job').in('category', depts);
    pending = pending.eq('kind', 'job').in('category', depts);
  } else {
    if (!access.staff) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    query = query.in('kind', kind && STAFF_KINDS.includes(kind) ? [kind] : STAFF_KINDS);
    pending = pending.in('kind', STAFF_KINDS);
  }

  if (status && STATUSES.includes(status)) query = query.eq('status', status);
  if (q) query = query.or(`discord_name.ilike.%${q.replace(/[%,()]/g, '')}%,discord_id.eq.${q.replace(/\D/g, '') || '0'}`);

  const [{ data, error }, counts] = await Promise.all([query, pending]);
  if (error) {
    const missing = /relation .* does not exist|Could not find the table/i.test(error.message);
    return NextResponse.json({ error: missing ? 'table-missing' : error.message }, { status: missing ? 503 : 500 });
  }
  return NextResponse.json({ items: data, pending: counts.count ?? 0 });
}
