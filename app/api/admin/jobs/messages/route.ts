import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getAccess, departmentsFor } from '@/lib/server/discord';
import { getDeptMessages, saveDeptMessages, MAX_MESSAGE } from '@/lib/server/deptMessages';

export const dynamic = 'force-dynamic';

/** GET → { [department]: { accept, reject } } for the departments this member leads (admins: all) */
export async function GET() {
  const session = await getServerSession(authOptions);
  const depts = departmentsFor(await getAccess(session?.user?.id));
  if (!depts.length) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  return NextResponse.json(await getDeptMessages(depts));
}

/** PUT { department, accept, reject } → saves that department's messages (its chief or an admin) */
export async function PUT(req: Request) {
  const session = await getServerSession(authOptions);
  const depts = departmentsFor(await getAccess(session?.user?.id));
  const body = await req.json().catch(() => ({}));
  const department = String(body.department ?? '');
  if (!depts.includes(department)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const accept = typeof body.accept === 'string' ? body.accept.trim().slice(0, MAX_MESSAGE) : '';
  const reject = typeof body.reject === 'string' ? body.reject.trim().slice(0, MAX_MESSAGE) : '';
  if (!accept || !reject) return NextResponse.json({ error: 'Write both messages (accepted and refused).' }, { status: 400 });
  try {
    await saveDeptMessages(department, { accept, reject }, session?.user?.name || 'chief');
  } catch (e) {
    const msg = (e as Error).message;
    return NextResponse.json({ error: /does not exist|schema cache/i.test(msg) ? 'Run supabase/004_content.sql in Supabase first.' : msg }, { status: 500 });
  }
  return NextResponse.json(await getDeptMessages(depts));
}
