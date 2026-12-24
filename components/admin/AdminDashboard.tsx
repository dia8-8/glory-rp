'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  Check, X, Archive, RotateCcw, Baby, Search, RefreshCw, Inbox, ExternalLink, Database, Copy, ShieldCheck, MessageSquare, Save, Trash2,
} from 'lucide-react';
import { useLang } from '@/lib/providers';
import { timeAgo } from '@/lib/timeAgo';

type Bi = { en: string; ar: string };
export type Labels = { fields: Record<string, Bi>; categories: Record<string, Bi> };

type Status = 'pending' | 'accepted' | 'rejected' | 'under18' | 'closed';
type Kind = 'interview' | 'job' | 'cityhall' | 'ticket';
type Item = {
  id: string;
  kind: Kind;
  category: string;
  discord_id: string;
  discord_name: string; // username
  display_name?: string | null;
  avatar: string | null;
  answers: Record<string, unknown>;
  status: Status;
  note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
};

const STATUS_TABS: { key: Status | 'all'; en: string; ar: string }[] = [
  { key: 'pending', en: 'Pending', ar: 'قيد المراجعة' },
  { key: 'accepted', en: 'Accepted', ar: 'مقبول' },
  { key: 'rejected', en: 'Rejected', ar: 'مرفوض' },
  { key: 'under18', en: 'Under 18', ar: 'أقل من 18' },
  { key: 'closed', en: 'Closed', ar: 'مغلق' },
  { key: 'all', en: 'All', ar: 'الكل' },
];
const KIND_TABS: { key: Kind | 'all'; en: string; ar: string }[] = [
  { key: 'all', en: 'All types', ar: 'كل الأنواع' },
  { key: 'interview', en: 'Interviews', ar: 'المقابلات' },
  { key: 'ticket', en: 'Tickets', ar: 'التذاكر' },
  { key: 'cityhall', en: 'City Hall', ar: 'البلدية' },
];
const STATUS_STYLE: Record<Status, string> = {
  pending: 'bg-amber-400/10 text-amber-300 ring-amber-400/30',
  accepted: 'bg-brand/10 text-brand ring-brand/30',
  rejected: 'bg-red-400/10 text-red-300 ring-red-400/30',
  under18: 'bg-orange-400/10 text-orange-300 ring-orange-400/30',
  closed: 'bg-white/5 text-white/60 ring-white/15',
};

/**
 * mode "staff": interviews, tickets, city hall.
 * mode "jobs":  job applications for the given departments only (each department chief sees their own).
 */
export default function AdminDashboard({
  labels,
  configured,
  mode = 'staff',
  departments = [],
  isAdmin = false,
}: {
  labels: Labels;
  configured: boolean;
  mode?: 'staff' | 'jobs';
  departments?: { key: string; en: string; ar: string }[];
  /** Web admins can delete applications and edit the saved interview messages. */
  isAdmin?: boolean;
}) {
  const jobs = mode === 'jobs';
  const [department, setDepartment] = useState('all');
  const [templates, setTemplates] = useState<Templates | null>(null);
  const [editingTemplates, setEditingTemplates] = useState(false);

  const messagesUrl = jobs ? '/api/admin/jobs/messages' : '/api/admin/interview/messages';

  // Saved decision messages: one set per department, or the interview ones
  useEffect(() => {
    if (!configured) return;
    fetch(messagesUrl)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setTemplates(j))
      .catch(() => {});
  }, [messagesUrl, configured]);
  const { lang } = useLang();
  const isAr = lang === 'ar';
  const tr = (b?: Bi, fallback = '') => (b ? (isAr ? b.ar : b.en) : fallback);

  const [status, setStatus] = useState<Status | 'all'>('pending');
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [pending, setPending] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(configured ? null : 'not-configured');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Names and pictures as they are on Discord now (saved picture links break when a player changes theirs)
  const loadNo = useRef(0);
  const refreshProfiles = useCallback(async (rows: Item[], no: number) => {
    const ids = Array.from(new Set(rows.map((r) => r.discord_id)));
    for (let i = 0; i < ids.length; i += 20) {
      const r = await fetch('/api/admin/submissions/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ids.slice(i, i + 20) }),
      }).catch(() => null);
      const profiles = r?.ok ? (await r.json().catch(() => ({}))).profiles : null;
      if (no !== loadNo.current || !profiles || !Object.keys(profiles).length) return;
      setItems((xs) => xs.map((x) => (profiles[x.discord_id] ? { ...x, ...profiles[x.discord_id] } : x)));
    }
  }, []);

  const load = useCallback(async () => {
    if (!configured) return;
    const no = ++loadNo.current;
    setLoading(true);
    const params = new URLSearchParams();
    if (status !== 'all') params.set('status', status);
    if (jobs) {
      params.set('view', 'jobs');
      if (department !== 'all') params.set('department', department);
    } else if (kind !== 'all') params.set('kind', kind);
    if (q.trim()) params.set('q', q.trim());
    const r = await fetch(`/api/admin/submissions?${params}`).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : { error: 'network' };
    if (no !== loadNo.current) return; // a newer search or filter is already loading
    if (!r || !r.ok) setError(j.error || 'error');
    else {
      setError(null);
      setItems(j.items ?? []);
      setPending(j.pending ?? 0);
      refreshProfiles(j.items ?? [], no);
    }
    setLoading(false);
  }, [configured, status, kind, q, jobs, department, refreshProfiles]);

  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const selected = useMemo(() => items.find((i) => i.id === selectedId) ?? null, [items, selectedId]);

  if (error === 'not-configured' || error === 'table-missing') return <SetupNotice reason={error} isAr={isAr} />;

  return (
    <div>
      {/* Header */}
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="pill mb-3">
            <ShieldCheck className="h-3.5 w-3.5" /> {jobs ? (isAr ? 'الأقسام' : 'Departments') : isAr ? 'الإدارة' : 'Staff'}
          </span>
          <h1 className="text-3xl font-extrabold sm:text-4xl">
            {jobs ? (isAr ? 'طلبات الوظائف' : 'Department applications') : isAr ? 'لوحة الإدارة' : 'Staff Dashboard'}
          </h1>
          {jobs && departments.length === 1 && (
            <p className="mt-1 font-semibold text-brand">{isAr ? departments[0].ar : departments[0].en}</p>
          )}
          <p className="mt-1 text-white/55">
            {isAr ? `${pending} طلب بانتظار المراجعة` : `${pending} waiting for review`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(jobs || isAdmin) && templates && (
            <button onClick={() => setEditingTemplates((v) => !v)} className={clsx('btn', editingTemplates ? 'btn-primary' : 'btn-ghost')}>
              <MessageSquare className="h-4 w-4" /> {jobs ? (isAr ? 'رسائل القبول والرفض' : 'Accept / refuse messages') : isAr ? 'رسائل المقابلات' : 'Interview messages'}
            </button>
          )}
          <button onClick={load} className="btn btn-ghost" disabled={loading}>
            <RefreshCw className={clsx('h-4 w-4', loading && 'animate-spin')} /> {isAr ? 'تحديث' : 'Refresh'}
          </button>
        </div>
      </div>

      {(jobs || isAdmin) && templates && editingTemplates && (
        <TemplateEditor
          templates={templates}
          departments={jobs ? departments : INTERVIEW}
          url={messagesUrl}
          isAr={isAr}
          onSaved={setTemplates}
        />
      )}

      {/* Filters */}
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
          <div className="flex w-max gap-1 rounded-xl border border-white/[0.06] bg-white/[0.03] p-1">
            {STATUS_TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setStatus(t.key)}
                className={clsx(
                  'whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-medium transition',
                  status === t.key ? 'bg-brand text-ink' : 'text-white/65 hover:text-white'
                )}
              >
                {isAr ? t.ar : t.en}
                {t.key === 'pending' && pending > 0 && (
                  <span className={clsx('ms-1.5 rounded-full px-1.5 text-xs', status === 'pending' ? 'bg-ink/20' : 'bg-amber-400/20 text-amber-300')}>
                    {pending}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {jobs ? (
            departments.length > 1 && (
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="field mt-0 w-auto py-2 text-sm"
                aria-label={isAr ? 'القسم' : 'Department'}
              >
                <option value="all">{isAr ? 'كل الأقسام' : 'All departments'}</option>
                {departments.map((d) => (
                  <option key={d.key} value={d.key}>{isAr ? d.ar : d.en}</option>
                ))}
              </select>
            )
          ) : (
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as Kind | 'all')}
              className="field mt-0 w-auto py-2 text-sm"
              aria-label={isAr ? 'النوع' : 'Type'}
            >
              {KIND_TABS.map((k) => (
                <option key={k.key} value={k.key}>{isAr ? k.ar : k.en}</option>
              ))}
            </select>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={isAr ? 'الاسم أو اليوزر أو ID' : 'Name, username or ID'}
              className="field mt-0 w-56 py-2 ps-9 text-sm"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="card mb-4 border-red-400/30 p-4 text-sm text-red-300">
          {isAr ? 'حدث خطأ: ' : 'Error: '}
          {error}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        {/* List */}
        <div className="card overflow-hidden">
          {loading && items.length === 0 ? (
            <div className="space-y-2 p-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="p-12 text-center text-white/50">
              <Inbox className="mx-auto h-10 w-10 text-white/25" />
              <p className="mt-3">{isAr ? 'لا توجد طلبات هنا.' : 'Nothing here.'}</p>
            </div>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-white/[0.06] overflow-y-auto">
              {items.map((it) => (
                <li key={it.id}>
                  <button
                    onClick={() => setSelectedId(it.id)}
                    className={clsx(
                      'flex w-full items-center gap-3 p-3.5 text-start transition hover:bg-white/[0.04]',
                      selectedId === it.id && 'bg-brand/[0.07]'
                    )}
                  >
                    <AvatarImg src={it.avatar} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span dir="auto" className="truncate font-semibold">{it.display_name || it.discord_name}</span>
                        <span className="shrink-0 text-xs text-white/40">{timeAgo(it.created_at, isAr)}</span>
                      </div>
                      <div className="truncate text-xs text-white/45"><bdi dir="ltr">@{it.discord_name}</bdi></div>
                      <div className="mt-0.5 truncate text-sm text-white/55">{tr(labels.categories[it.category], it.category)}</div>
                    </div>
                    <StatusBadge status={it.status} isAr={isAr} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Detail */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          {selected ? (
            <Detail
              key={selected.id}
              item={selected}
              labels={labels}
              isAr={isAr}
              templates={templates}
              canDelete={isAdmin && (selected.kind === 'interview' || selected.kind === 'job')}
              onDeleted={() => {
                setItems((xs) => xs.filter((x) => x.id !== selected.id));
                if (selected.status === 'pending') setPending((p) => Math.max(0, p - 1));
                setSelectedId(null);
              }}
              onUpdated={(u) => {
                setItems((xs) => xs.map((x) => (x.id === u.id ? { ...x, ...u, display_name: u.display_name || x.display_name } : x)));
                setPending((p) => p + (u.status === 'pending' ? 1 : 0) - (selected.status === 'pending' ? 1 : 0));
              }}
            />
          ) : (
            <div className="card hidden p-12 text-center text-white/45 lg:block">
              {isAr ? 'اختر طلبًا لعرض التفاصيل.' : 'Select a submission to see the details.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AvatarImg({ src, size = 'h-10 w-10' }: { src: string | null; size?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const ok = !!src && broken !== src; // show the logo while an old picture link is being replaced
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={ok ? src! : '/logo.png'} alt="" onError={() => ok && setBroken(src)} className={clsx(size, 'shrink-0 rounded-xl bg-ink', ok ? 'object-cover' : 'object-contain p-1.5')} />;
}

function StatusBadge({ status, isAr }: { status: Status; isAr: boolean }) {
  const t = STATUS_TABS.find((s) => s.key === status)!;
  return (
    <span className={clsx('shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ring-1', STATUS_STYLE[status])}>
      {isAr ? t.ar : t.en}
    </span>
  );
}

type Templates = Record<string, { accept: string; reject: string; under18?: string }>;
type Decision = 'accepted' | 'rejected' | 'under18';
const INTERVIEW = [{ key: 'interview', en: 'Interviews', ar: 'المقابلات' }];
const DECISION_STYLE: Record<Decision, { box: string; btn: string }> = {
  accepted: { box: 'border-brand/40 bg-brand/[0.05]', btn: 'btn btn-primary' },
  rejected: { box: 'border-red-400/40 bg-red-400/[0.05]', btn: 'btn border border-red-400/40 bg-red-400/10 text-red-300 hover:bg-red-400/20' },
  under18: { box: 'border-orange-400/40 bg-orange-400/[0.05]', btn: 'btn border border-orange-400/40 bg-orange-400/10 text-orange-300 hover:bg-orange-400/20' },
};

function Detail({
  item, labels, isAr, onUpdated, templates, canDelete, onDeleted,
}: {
  item: Item; labels: Labels; isAr: boolean; onUpdated: (i: Item) => void; templates?: Templates | null; canDelete: boolean; onDeleted: () => void;
}) {
  // Interviews and job applications: a decision first opens a message box with the saved message
  const messageFlow = (item.kind === 'job' || item.kind === 'interview') && !!templates?.[item.category];
  const [composing, setComposing] = useState<Decision | null>(null);
  const [message, setMessage] = useState('');
  const fill = (t: string) =>
    t.replaceAll('{name}', item.display_name || item.discord_name)
      .replaceAll('{department_ar}', labels.categories[item.category]?.ar ?? item.category)
      .replaceAll('{department}', labels.categories[item.category]?.en ?? item.category);
  function compose(status: Decision) {
    const t = templates?.[item.category];
    setMessage(fill((status === 'accepted' ? t?.accept : status === 'rejected' ? t?.reject : t?.under18) ?? ''));
    setComposing(status);
    setMsg(null);
  }
  // Always starts empty so an old note is never re-sent with a new decision
  const [note, setNote] = useState('');
  const [notify, setNotify] = useState(true);
  const [acting, setBusy] = useState<Status | null>(null);
  const [deleting, setDeleting] = useState(false);
  const busy = acting ?? (deleting ? 'deleting' : null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const isDecision = item.kind === 'interview' || item.kind === 'job';
  const tr = (b?: Bi, f = '') => (b ? (isAr ? b.ar : b.en) : f);

  async function remove() {
    const who = `${item.display_name || item.discord_name} (@${item.discord_name})`;
    if (!confirm(isAr
      ? `حذف طلب ${who} نهائيًا؟ لا يمكن التراجع. لن تتغير رتب الديسكورد.`
      : `Permanently delete the application from ${who}? This can’t be undone. Discord roles don’t change.`)) return;
    setDeleting(true);
    setMsg(null);
    const r = await fetch(`/api/admin/submissions/${item.id}`, { method: 'DELETE' }).catch(() => null);
    if (r?.ok) return onDeleted();
    const j = r ? await r.json().catch(() => ({})) : {};
    setDeleting(false);
    setMsg({ ok: false, text: j.error || 'Error' });
  }

  async function act(status: Status) {
    if (
      status === 'under18' && !composing &&
      !confirm(isAr ? 'سيحصل اللاعب على رتبة أقل من 18 وتُزال رتبة الضيف، ولن يستطيع التقديم مجددًا. متابعة؟' : 'The player gets the Under 18 role, loses the Guest role and can’t apply again. Continue?')
    ) return;
    setBusy(status);
    setMsg(null);
    const r = await fetch(`/api/admin/submissions/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, note, notify, ...(messageFlow && composing ? { message } : {}) }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(null);
    if (!r?.ok) return setMsg({ ok: false, text: j.error || 'Error' });
    onUpdated(j.item);
    setNote('');
    setComposing(null);
    const parts = [isAr ? 'تم الحفظ' : 'Saved'];
    if (j.roles === true) parts.push(isAr ? 'تم تحديث الرتب' : 'roles updated');
    if (j.missingEnv?.length) parts.push((isAr ? '⚠️ إعداد ناقص: ' : '⚠️ missing setting: ') + j.missingEnv.join(', '));
    else if (j.roles === false) parts.push(isAr ? '⚠️ فشل تحديث الرتب (تحقق من صلاحيات البوت)' : '⚠️ role update failed (check bot permissions)');
    if (j.dm === true) parts.push(isAr ? 'تم إرسال رسالة خاصة' : 'DM sent');
    if (j.dm === false) parts.push(isAr ? '⚠️ تعذر إرسال رسالة (الخاص مغلق)' : '⚠️ DM failed (player has DMs closed)');
    setMsg({ ok: j.roles !== false, text: parts.join(' · ') });
  }

  const entries = Object.entries(item.answers ?? {}).filter(([, v]) => v !== '' && v !== null && v !== undefined);

  return (
    <div className="card p-5 sm:p-6">
      <div className="flex items-start gap-4">
        <AvatarImg src={item.avatar} size="h-14 w-14" />
        <div className="min-w-0 flex-1">
          <h2 className="flex text-xl font-bold"><span dir="auto" className="truncate">{item.display_name || item.discord_name}</span></h2>
          <button
            onClick={() => navigator.clipboard?.writeText(item.discord_name)}
            className="flex max-w-full items-center gap-1 text-sm text-white/65 hover:text-white"
            title={isAr ? 'نسخ اسم المستخدم' : 'Copy username'}
            dir="ltr"
          >
            <span className="truncate">@{item.discord_name}</span> <Copy className="h-3 w-3 shrink-0" />
          </button>
          <button
            onClick={() => navigator.clipboard?.writeText(item.discord_id)}
            className="mt-0.5 inline-flex items-center gap-1 text-xs text-white/45 hover:text-white"
            title={isAr ? 'نسخ' : 'Copy'}
            dir="ltr"
          >
            {item.discord_id} <Copy className="h-3 w-3" />
          </button>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="pill">{tr(labels.categories[item.category], item.category)}</span>
            <StatusBadge status={item.status} isAr={isAr} />
          </div>
        </div>
        <a
          href={`https://discord.com/users/${item.discord_id}`}
          target="_blank"
          rel="noreferrer"
          className="btn btn-ghost h-9 w-9 p-0"
          title="Discord"
        >
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>

      <dl className="mt-6 max-h-[38vh] space-y-3 overflow-y-auto pe-1">
        {entries.map(([k, v]) => (
          <div key={k} className="rounded-xl border border-white/[0.06] bg-ink/40 p-3">
            <dt className="text-xs font-semibold uppercase tracking-wide text-white/45">{tr(labels.fields[k], k)}</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-white/85">
              {typeof v === 'boolean' ? (v ? '✓' : '✗') : String(v)}
            </dd>
          </div>
        ))}
      </dl>

      {item.reviewed_by && (
        <div className="mt-4 rounded-xl border border-white/[0.06] p-3 text-xs text-white/45">
          {isAr ? 'آخر مراجعة: ' : 'Last reviewed by '}
          <span className="text-white/70">{item.reviewed_by}</span>
          {item.note && (
            <p className="mt-1.5 whitespace-pre-wrap break-words text-white/60">
              {isDecision ? (isAr ? 'الرسالة المرسلة: ' : 'Message sent: ') : isAr ? 'الملاحظة السابقة: ' : 'Previous note: '}“{item.note}”
            </p>
          )}
        </div>
      )}

      <div className="mt-5 border-t border-white/[0.06] pt-5">
        {messageFlow ? (
          composing && (
            <div className={clsx('mb-4 rounded-xl border p-3', DECISION_STYLE[composing].box)}>
              <label className="text-sm font-semibold" htmlFor="dm">
                {composing === 'accepted'
                  ? isAr ? 'رسالة القبول (تُرسل للاعب في الخاص)' : 'Acceptance message (sent to the player by DM)'
                  : composing === 'rejected'
                    ? isAr ? 'رسالة الرفض (تُرسل للاعب في الخاص)' : 'Refusal message (sent to the player by DM)'
                    : isAr ? 'رسالة أقل من 18 (تُرسل للاعب في الخاص)' : 'Under 18 message (sent to the player by DM)'}
              </label>
              <textarea id="dm" rows={6} value={message} onChange={(e) => setMessage(e.target.value)} className="field text-sm" maxLength={1500} />
              <div className="mt-1 flex justify-between text-[11px] text-white/40">
                <span>
                  {composing === 'under18'
                    ? isAr ? 'سيحصل على رتبة أقل من 18 ولن يستطيع التقديم مجددًا.' : 'Gets the Under 18 role and can’t apply again.'
                    : item.kind === 'interview' && composing === 'accepted'
                      ? isAr ? 'سيحصل على رتبة Interview وتُزال رتبة الضيف.' : 'Gets the Interview role, loses Guest.'
                      : isAr ? 'لن تتغير أي رتب.' : 'No roles are added or removed.'}
                </span>
                <span dir="ltr">{message.length}/1500</span>
              </div>
            </div>
          )
        ) : (
          <>
            <label className="text-sm text-white/70" htmlFor="note">
              {isAr ? 'ملاحظة / سبب (تُرسل للاعب)' : 'Note / reason (sent to the player)'}
            </label>
            <textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} className="field resize-none text-sm" maxLength={500} />
          </>
        )}
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-white/70">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="h-4 w-4 accent-brand" />
          {isAr ? 'إرسال رسالة خاصة للاعب في الديسكورد' : 'Send the player a Discord DM'}
        </label>

        <div className="mt-4 flex flex-wrap gap-2">
          {messageFlow && composing ? (
            <>
              <button
                onClick={() => act(composing)}
                disabled={!!busy || !message.trim()}
                className={DECISION_STYLE[composing].btn}
              >
                {composing === 'accepted' ? <Check className="h-4 w-4" /> : composing === 'rejected' ? <X className="h-4 w-4" /> : <Baby className="h-4 w-4" />}
                {busy ? '…' : composing === 'accepted'
                  ? notify ? (isAr ? 'إرسال وقبول' : 'Send & accept') : isAr ? 'قبول' : 'Accept'
                  : composing === 'rejected'
                    ? notify ? (isAr ? 'إرسال ورفض' : 'Send & refuse') : isAr ? 'رفض' : 'Refuse'
                    : notify ? (isAr ? 'إرسال وتحديد أقل من 18' : 'Send & mark under 18') : isAr ? 'أقل من 18' : 'Mark under 18'}
              </button>
              <button onClick={() => setComposing(null)} disabled={!!busy} className="btn btn-ghost">{isAr ? 'إلغاء' : 'Cancel'}</button>
            </>
          ) : messageFlow ? (
            <>
              <button onClick={() => compose('accepted')} disabled={!!busy} className="btn btn-primary">
                <Check className="h-4 w-4" /> {isAr ? 'قبول' : 'Accept'}
              </button>
              <button onClick={() => compose('rejected')} disabled={!!busy} className="btn border border-red-400/40 bg-red-400/10 text-red-300 hover:bg-red-400/20">
                <X className="h-4 w-4" /> {isAr ? 'رفض' : 'Refuse'}
              </button>
              {item.kind === 'interview' && (
                <button onClick={() => compose('under18')} disabled={!!busy} className={DECISION_STYLE.under18.btn}>
                  <Baby className="h-4 w-4" /> {isAr ? 'أقل من 18' : 'Under 18'}
                </button>
              )}
            </>
          ) : isDecision ? (
            <>
              <button onClick={() => act('accepted')} disabled={!!busy} className="btn btn-primary">
                <Check className="h-4 w-4" /> {busy === 'accepted' ? '…' : isAr ? 'قبول' : 'Accept'}
              </button>
              <button
                onClick={() => act('rejected')}
                disabled={!!busy}
                className="btn border border-red-400/40 bg-red-400/10 text-red-300 hover:bg-red-400/20"
              >
                <X className="h-4 w-4" /> {busy === 'rejected' ? '…' : isAr ? 'رفض' : 'Reject'}
              </button>
              {item.kind === 'interview' && (
                <button
                  onClick={() => act('under18')}
                  disabled={!!busy}
                  className="btn border border-orange-400/40 bg-orange-400/10 text-orange-300 hover:bg-orange-400/20"
                >
                  <Baby className="h-4 w-4" /> {busy === 'under18' ? '…' : isAr ? 'أقل من 18' : 'Under 18'}
                </button>
              )}
            </>
          ) : (
            <button onClick={() => act('closed')} disabled={!!busy} className="btn btn-primary">
              <Archive className="h-4 w-4" /> {busy === 'closed' ? '…' : isAr ? 'إغلاق' : 'Close'}
            </button>
          )}
          {item.status !== 'pending' && !composing && (
            <button onClick={() => act('pending')} disabled={!!busy} className="btn btn-ghost">
              <RotateCcw className="h-4 w-4" /> {isAr ? 'إعادة فتح' : 'Reopen'}
            </button>
          )}
          {canDelete && !composing && (
            <button onClick={remove} disabled={!!busy} className="btn btn-ghost ms-auto text-red-300 hover:text-red-200">
              <Trash2 className="h-4 w-4" /> {deleting ? '…' : isAr ? 'حذف' : 'Delete'}
            </button>
          )}
        </div>
        {item.kind === 'interview' && (
          <p className="mt-3 text-xs text-white/40">
            {isAr
              ? 'قبول: يعطي رتبة Interview ويزيل رتبة الضيف. أقل من 18: يعطي رتبة Under 18 ويزيل رتبة الضيف. رفض: بدون تغيير رتب، ويمكنه التقديم لاحقًا.'
              : 'Accept: adds Interview, removes Guest. Under 18: adds Under 18, removes Guest. Reject: no role change — they can apply again later.'}
          </p>
        )}
        {msg && <p className={clsx('mt-3 text-sm', msg.ok ? 'text-brand' : 'text-amber-300')}>{msg.text}</p>}
      </div>
    </div>
  );
}

function SetupNotice({ reason, isAr }: { reason: string; isAr: boolean }) {
  return (
    <div className="card mx-auto max-w-2xl p-8">
      <Database className="h-10 w-10 text-brand" />
      <h1 className="mt-4 text-2xl font-extrabold">{isAr ? 'خطوة إعداد واحدة' : 'One setup step needed'}</h1>
      <p className="mt-2 text-white/65">
        {reason === 'table-missing'
          ? isAr
            ? 'قاعدة بيانات Supabase متصلة لكن جدول الطلبات غير موجود بعد.'
            : 'Supabase is connected, but the submissions table doesn’t exist yet.'
          : isAr
            ? 'لم يتم إعداد Supabase. أضف NEXT_PUBLIC_SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY.'
            : 'Supabase isn’t configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'}
      </p>
      <ol className="mt-5 list-decimal space-y-2 ps-5 text-sm text-white/75">
        <li>{isAr ? 'افتح Supabase ← SQL Editor ← New query' : 'Open Supabase → SQL Editor → New query'}</li>
        <li>
          {isAr ? 'الصق محتوى الملف ' : 'Paste the contents of '}
          <code className="rounded bg-white/10 px-1.5 py-0.5 text-brand">supabase/001_submissions.sql</code>
          {isAr ? ' واضغط Run' : ' and press Run'}
        </li>
        <li>{isAr ? 'حدّث هذه الصفحة' : 'Refresh this page'}</li>
      </ol>
    </div>
  );
}

/** Saved decision messages: per department (its chief or an admin), or for interviews (admins, with an under-18 message). */
function TemplateEditor({
  templates, departments, url, isAr, onSaved,
}: {
  templates: Templates;
  url: string;
  departments: { key: string; en: string; ar: string }[];
  isAr: boolean;
  onSaved: (t: Templates) => void;
}) {
  const [dept, setDept] = useState(departments[0]?.key ?? '');
  const [accept, setAccept] = useState(templates[dept]?.accept ?? '');
  const [reject, setReject] = useState(templates[dept]?.reject ?? '');
  const [under18, setUnder18] = useState(templates[dept]?.under18 ?? '');
  const interview = templates[dept]?.under18 !== undefined;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setAccept(templates[dept]?.accept ?? '');
    setReject(templates[dept]?.reject ?? '');
    setUnder18(templates[dept]?.under18 ?? '');
    setMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dept]);

  async function save() {
    setBusy(true);
    const r = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(interview ? { accept, reject, under18 } : { department: dept, accept, reject }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) return setMsg({ ok: false, text: j.error || 'Error' });
    onSaved(j);
    setMsg({ ok: true, text: isAr ? 'تم حفظ الرسائل.' : 'Messages saved.' });
  }

  const box = (label: string, value: string, set: (v: string) => void, tone: string) => (
    <label className="block">
      <span className={clsx('text-xs font-semibold uppercase tracking-wide', tone)}>{label}</span>
      <textarea rows={6} value={value} onChange={(e) => set(e.target.value)} maxLength={1500} className="field text-sm" />
    </label>
  );

  return (
    <div className="card mb-6 space-y-4 border-brand/30 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">
          {interview ? (isAr ? 'رسائل المقابلات' : 'Interview messages') : isAr ? 'رسائل القبول والرفض' : 'Accept / refuse messages'}
        </h2>
        {departments.length > 1 && (
          <select value={dept} onChange={(e) => setDept(e.target.value)} className="field mt-0 w-auto py-1.5 text-sm">
            {departments.map((d) => <option key={d.key} value={d.key}>{isAr ? d.ar : d.en}</option>)}
          </select>
        )}
      </div>
      <p className="text-xs text-white/50">
        {isAr
          ? 'تُرسل هذه الرسالة للاعب في الخاص عند اتخاذ القرار (ويمكن تعديلها قبل الإرسال). يمكنك استخدام: '
          : 'Sent to the player by DM when a decision is made (you can still edit it before sending). You can use: '}
        <code className="text-brand">{'{name}'}</code>{' '}
        {!interview && <><code className="text-brand">{'{department}'}</code> <code className="text-brand">{'{department_ar}'}</code></>}
      </p>
      <div className={clsx('grid gap-4', interview ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>
        {box(isAr ? 'عند القبول' : 'When accepted', accept, setAccept, 'text-brand')}
        {box(isAr ? 'عند الرفض' : 'When refused', reject, setReject, 'text-red-300')}
        {interview && box(isAr ? 'أقل من 18' : 'Under 18', under18, setUnder18, 'text-orange-300')}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={save} disabled={busy || !accept.trim() || !reject.trim() || (interview && !under18.trim())} className="btn btn-primary">
          <Save className="h-4 w-4" /> {busy ? '…' : isAr ? 'حفظ' : 'Save'}
        </button>
        {msg && <span className={clsx('text-sm', msg.ok ? 'text-brand' : 'text-red-300')}>{msg.text}</span>}
      </div>
    </div>
  );
}
