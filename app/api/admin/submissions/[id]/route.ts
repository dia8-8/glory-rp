import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { db, TABLE, type Submission, type SubmissionStatus } from '@/lib/server/db';
import { getAccess, departmentsFor, addRole, removeRole, sendDM } from '@/lib/server/discord';
import { decisionMessage, dmText } from '@/lib/server/messages';
import { notify } from '@/lib/server/notify';
import { getDeptMessages, renderMessage, MAX_MESSAGE } from '@/lib/server/deptMessages';
import { getInterviewMessages, DEFAULT_INTERVIEW_MESSAGES } from '@/lib/server/interviewMessages';
import { requireAdmin } from '@/lib/server/guard';

export const dynamic = 'force-dynamic';

const ALLOWED: SubmissionStatus[] = ['pending', 'accepted', 'rejected', 'under18', 'closed'];

/** PATCH { status, note?, message?, notify? } — staff (or, for job applications, that department's chief / admins). Applies Discord roles for interviews, notifies the player on the site, and (optionally) by DM. */
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  const staffId = session?.user?.id;
  const access = await getAccess(staffId);
  if (!access.staff && !departmentsFor(access).length) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const client = db();
  if (!client) return NextResponse.json({ error: 'Supabase is not configured' }, { status: 503 });

  const body = await req.json().catch(() => ({}));
  const status = body.status as SubmissionStatus;
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';
  const sendDm = body.notify !== false;
  if (!ALLOWED.includes(status)) return NextResponse.json({ error: 'Bad status' }, { status: 400 });

  const { data: current, error: readErr } = await client.from(TABLE).select('*').eq('id', params.id).single();
  if (readErr || !current) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const sub = current as Submission;

  // Job applications: only that department's chiefs (and admins). Everything else: staff.
  const allowed = sub.kind === 'job' ? departmentsFor(access).includes(sub.category) : access.staff;
  if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { data: updated, error } = await client
    .from(TABLE)
    .update({
      status,
      note: note || null,
      reviewed_by: session?.user?.name || staffId,
      reviewed_at: status === 'pending' ? null : new Date().toISOString(),
    })
    .eq('id', params.id)
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Discord roles for interviews:
  //   accepted → add Whitelist, remove Guest
  //   under18  → add Under18,   remove Guest
  //   rejected → no role change (the player may apply again later)
  const result = { roles: null as null | boolean, dm: null as null | boolean, missingEnv: [] as string[] };
  if (sub.kind === 'interview' && (status === 'accepted' || status === 'under18')) {
    const addEnv = status === 'accepted' ? 'DISCORD_ROLE_WHITELIST' : 'DISCORD_ROLE_UNDER18';
    const addId = process.env[addEnv];
    const guestId = process.env.DISCORD_ROLE_GUEST;
    if (!addId) result.missingEnv.push(addEnv);
    if (!guestId) result.missingEnv.push('DISCORD_ROLE_GUEST');
    const added = addId ? await addRole(sub.discord_id, addId) : false;
    // removing a role the member doesn't have still succeeds on Discord's side
    const removed = guestId ? await removeRole(sub.discord_id, guestId) : false;
    result.roles = added && removed;
  }
  // Interviews and department (job) applications: the DM is a custom message — typed for this
  // decision, or the saved one (Admin → messages). Job decisions change no Discord roles.
  const key = status === 'accepted' ? 'accept' : status === 'rejected' ? 'reject' : status === 'under18' && sub.kind === 'interview' ? 'under18' : null;
  if (key && (sub.kind === 'interview' || sub.kind === 'job')) {
    const typed = typeof body.message === 'string' ? body.message.trim().slice(0, MAX_MESSAGE) : '';
    const messages: Record<string, string> =
      sub.kind === 'interview' ? await getInterviewMessages() : (await getDeptMessages([sub.category]))[sub.category];
    const template = typed || messages[key];
    const text = renderMessage(template, { name: sub.display_name || sub.discord_name, department: sub.category });
    // The site notification already has a standard title and text, so only add the message when it's a custom one
    const standard = sub.kind === 'interview' && text === DEFAULT_INTERVIEW_MESSAGES[key];
    await client.from(TABLE).update({ note: text }).eq('id', params.id); // keep what was sent, for the "previous message" view
    const [, dm] = await Promise.all([
      notify(sub.discord_id, decisionMessage(sub, status), standard ? null : text),
      sendDm ? sendDM(sub.discord_id, text) : Promise.resolve(null),
    ]);
    result.dm = dm;
    return NextResponse.json({ item: { ...updated, note: text }, ...result });
  }

  // Tell the player: always on the site (bell), and by Discord DM unless staff unticked it
  if (status !== 'pending') {
    const message = decisionMessage(sub, status);
    const [, dm] = await Promise.all([
      notify(sub.discord_id, message, note),
      sendDm ? sendDM(sub.discord_id, dmText(message, note)) : Promise.resolve(null),
    ]);
    result.dm = dm;
  }

  return NextResponse.json({ item: updated, ...result });
}

/** DELETE — admins only. Permanently removes an interview or job application (Discord roles and messages are not touched). */
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const g = await requireAdmin();
  if (g.error) return g.error;
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data, error } = await g.client.from(TABLE).delete().eq('id', params.id).in('kind', ['interview', 'job']).select('id, kind, category, discord_id');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  console.log('[submissions] deleted by', g.who, JSON.stringify(data[0]));
  return NextResponse.json({ ok: true });
}
