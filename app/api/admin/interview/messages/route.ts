import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getAccess } from '@/lib/server/discord';
import { requireAdmin } from '@/lib/server/guard';
import { getInterviewMessages } from '@/lib/server/interviewMessages';
import { MAX_MESSAGE } from '@/lib/server/deptMessages';

export const dynamic = 'force-dynamic';

/** GET → { interview: { accept, reject, under18 } } (staff) */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!(await getAccess(session?.user?.id)).staff) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  return NextResponse.json({ interview: await getInterviewMessages() });
}

/** PUT { accept, reject, under18 } → saves the messages (admins) */
export async function PUT(req: Request) {
  const g = await requireAdmin();
  if (g.error) return g.error;
  const body = await req.json().catch(() => ({}));
  const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, MAX_MESSAGE) : '');
  const value = { accept: text(body?.accept), reject: text(body?.reject), under18: text(body?.under18) };
  if (!value.accept || !value.reject || !value.under18)
    return NextResponse.json({ error: 'Write all three messages. / اكتب الرسائل الثلاث.' }, { status: 400 });
  const { error } = await g.client
    .from('site_settings')
    .upsert({ key: 'interview_messages', value, updated_by: g.who, updated_at: new Date().toISOString() });
  if (error) {
    const missing = /does not exist|schema cache/i.test(error.message);
    return NextResponse.json({ error: missing ? 'Run supabase/004_content.sql in Supabase first.' : error.message }, { status: 500 });
  }
  return NextResponse.json({ interview: value });
}
