'use client';
import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { Check, Copy, ExternalLink, Inbox, Loader2, Package, RefreshCw, RotateCcw, Search, Send, X, Hourglass, AlertTriangle } from 'lucide-react';
import { timeAgo } from '@/lib/timeAgo';
import { money } from '@/components/store/StoreFront';
import { api, Notice } from './ui';

type Status = 'new' | 'in_progress' | 'completed' | 'cancelled';
type Line = { kind: 'product' | 'bundle'; id: string; name_en: string; name_ar: string; period: 'once' | 'month' | 'season' | null; price: number; final: number; includes: string[] };
type Order = {
  id: string; order_no: number; discord_id: string; discord_name: string; avatar: string | null; items: Line[];
  subtotal: number; total: number; currency: string; note: string; status: Status; staff_note: string | null;
  handled_by: string | null; discord_sent: boolean; channel_url: string | null; created_at: string;
  coupon_code?: string | null; discount?: number; claimed_by?: string | null;
};

const TABS: { key: Status | 'all'; en: string; ar: string }[] = [
  { key: 'new', en: 'New', ar: 'جديدة' },
  { key: 'in_progress', en: 'In progress', ar: 'قيد التنفيذ' },
  { key: 'completed', en: 'Completed', ar: 'مكتملة' },
  { key: 'cancelled', en: 'Cancelled', ar: 'ملغاة' },
  { key: 'all', en: 'All', ar: 'الكل' },
];
const STYLE: Record<Status, string> = {
  new: 'bg-amber-400/10 text-amber-300 ring-amber-400/30',
  in_progress: 'bg-sky-400/10 text-sky-300 ring-sky-400/30',
  completed: 'bg-brand/10 text-brand ring-brand/30',
  cancelled: 'bg-red-400/10 text-red-300 ring-red-400/30',
};
const PERIOD = { once: { en: '', ar: '' }, month: { en: ' / month', ar: ' / شهر' }, season: { en: ' / season', ar: ' / موسم' } };

/** Orders sent from the cart: review, change status, tell the player, post again in Discord. */
export default function OrdersPanel({ isAr, channelReady, buttonsReady, onNewCount }: { isAr: boolean; channelReady: boolean; buttonsReady?: boolean; onNewCount: (n: number) => void }) {
  const [tab, setTab] = useState<Status | 'all'>('new');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const p = new URLSearchParams();
    if (tab !== 'all') p.set('status', tab);
    if (q.trim()) p.set('q', q.trim());
    const r = await api<{ items: Order[]; newCount: number }>(`/api/admin/store/orders?${p}`);
    setLoading(false);
    if (!r.ok) return setError(r.error || 'Error');
    setError(null);
    setItems(r.data.items);
    onNewCount(r.data.newCount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, q]);

  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  return (
    <div>
      {!channelReady && (
        <p className="card mb-5 border-amber-400/30 p-4 text-sm text-amber-300">
          <AlertTriangle className="me-1 inline h-4 w-4" />
          {isAr ? 'الطلبات تُحفظ هنا لكن لا تصل للديسكورد: أضف ' : 'Orders are saved here but don’t reach Discord: add '}
          <code className="rounded bg-white/10 px-1.5">DISCORD_ORDERS_CATEGORY_ID</code>
        </p>
      )}
      {channelReady && buttonsReady === false && (
        <p className="card mb-5 p-4 text-sm text-white/55">
          {isAr ? 'أزرار "استلام" و"حذف القناة" في الديسكورد غير مفعلة: أضف ' : 'The Discord Claim / Delete channel buttons are off: add '}
          <code className="rounded bg-white/10 px-1.5">DISCORD_PUBLIC_KEY</code>
          {isAr ? ' واضبط رابط Interactions Endpoint.' : ' and set the Interactions Endpoint URL.'}
        </p>
      )}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl border border-white/[0.06] bg-white/[0.03] p-1">
          {TABS.map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)} className={clsx('rounded-lg px-3.5 py-1.5 text-sm font-medium transition', tab === t.key ? 'bg-brand text-ink' : 'text-white/65 hover:text-white')}>
              {isAr ? t.ar : t.en}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={isAr ? 'رقم الطلب أو الاسم' : 'Order number or name'} className="field mt-0 w-56 py-2 ps-9 text-sm" />
          </div>
          <button onClick={load} disabled={loading} className="btn btn-ghost" aria-label={isAr ? 'تحديث' : 'Refresh'}><RefreshCw className={clsx('h-4 w-4', loading && 'animate-spin')} /></button>
        </div>
      </div>

      {error && <div className="mb-4"><Notice kind="err">{error}</Notice></div>}

      {items === null ? (
        <div className="h-40 animate-pulse rounded-2xl bg-white/[0.04]" />
      ) : items.length === 0 ? (
        <div className="card p-12 text-center text-white/50"><Inbox className="mx-auto mb-3 h-10 w-10 text-white/25" />{isAr ? 'لا توجد طلبات هنا.' : 'No orders here.'}</div>
      ) : (
        <ul className="space-y-3">
          {items.map((o) => (
            <OrderCard
              key={o.id}
              order={o}
              isAr={isAr}
              open={openId === o.id}
              onToggle={() => setOpenId((c) => (c === o.id ? null : o.id))}
              onChanged={(u, reload) => {
                setItems((xs) => xs!.map((x) => (x.id === u.id ? u : x)));
                if (reload) load();
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function OrderCard({ order: o, isAr, open, onToggle, onChanged }: { order: Order; isAr: boolean; open: boolean; onToggle: () => void; onChanged: (o: Order, reload: boolean) => void }) {
  const [note, setNote] = useState('');
  const [dm, setDm] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const label = TABS.find((t) => t.key === o.status)!;

  async function patch(body: object, done: (dm: boolean | null) => string) {
    setBusy(true);
    setMsg(null);
    const r = await api<{ item: Order; dm: boolean | null }>('/api/admin/store/orders', { method: 'PATCH', body: JSON.stringify({ id: o.id, ...body }) });
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'err', text: r.error || 'Error' });
    setNote('');
    setMsg({ kind: 'ok', text: done(r.data.dm) });
    onChanged(r.data.item, false);
  }
  const setStatus = (status: Status) =>
    patch({ status, staff_note: note, dm }, (sent) =>
      [isAr ? 'تم الحفظ' : 'Saved', sent === true ? (isAr ? 'تم إرسال رسالة خاصة' : 'DM sent') : sent === false ? (isAr ? 'تعذر إرسال الخاص (الخاص مغلق)' : 'DM failed (player has DMs closed)') : ''].filter(Boolean).join(' · ')
    );

  return (
    <li className={clsx('card overflow-hidden', open && 'border-brand/30')}>
      <button onClick={onToggle} aria-expanded={open} className="flex w-full flex-wrap items-center gap-4 p-4 text-start transition hover:bg-white/[0.03]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={o.avatar || '/logo.png'} alt="" className={clsx('h-11 w-11 rounded-xl bg-ink', o.avatar ? 'object-cover' : 'object-contain p-1.5')} />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold"><span dir="ltr">#{o.order_no}</span> · {o.discord_name}</span>
          <span className="block truncate text-sm text-white/50">{o.items.map((l) => (isAr ? l.name_ar : l.name_en)).join('، ')}</span>
        </span>
        <span className="text-end">
          <span className="block text-lg font-extrabold text-brand" dir="ltr">{money(Number(o.total), o.currency)}</span>
          <span className="block text-xs text-white/40">{timeAgo(o.created_at, isAr)}</span>
        </span>
        <span className="flex flex-col items-end gap-1">
          <span className={clsx('rounded-md px-2 py-0.5 text-xs font-semibold ring-1', STYLE[o.status])}>{isAr ? label.ar : label.en}</span>
          {o.claimed_by && <span className="text-[11px] text-white/45">🙋 {o.claimed_by}</span>}
        </span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-white/[0.06] p-4 sm:p-5">
          <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.06]">
            {o.items.map((l) => (
              <li key={l.kind + l.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                <span>
                  <span className="font-medium">{l.kind === 'bundle' && <Package className="me-1 inline h-4 w-4 text-brand" />}{isAr ? l.name_ar : l.name_en}</span>
                  {l.includes.length > 0 && <span className="block text-xs text-white/45">{l.includes.join(', ')}</span>}
                </span>
                <span className="shrink-0" dir="ltr">
                  {l.final < l.price && <span className="me-1.5 text-white/40 line-through">{money(Number(l.price), o.currency)}</span>}
                  <b>{money(Number(l.final), o.currency)}</b>{l.period && <span className="text-white/45">{PERIOD[l.period].en}</span>}
                </span>
              </li>
            ))}
          </ul>

          {o.coupon_code && (
            <p className="flex justify-between rounded-xl border border-brand/20 bg-brand/[0.06] px-3 py-2 text-sm">
              <span>{isAr ? 'كوبون' : 'Coupon'} <b className="font-mono" dir="ltr">{o.coupon_code}</b></span>
              <span className="font-semibold text-brand" dir="ltr">−{money(Number(o.discount ?? 0), o.currency)}</span>
            </p>
          )}
          {o.note && (
            <div className="rounded-xl bg-ink/50 p-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-white/45">{isAr ? 'ملاحظة اللاعب' : 'Player note'}</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-white/85">{o.note}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 text-xs text-white/50">
            <button onClick={() => navigator.clipboard?.writeText(o.discord_id)} className="inline-flex items-center gap-1 hover:text-white" dir="ltr" title={isAr ? 'نسخ' : 'Copy'}>{o.discord_id} <Copy className="h-3 w-3" /></button>
            {o.channel_url && (
              <a href={o.channel_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">
                {isAr ? 'قناة الطلب' : 'Order channel'} <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <a href={`https://discord.com/users/${o.discord_id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-white">Discord <ExternalLink className="h-3 w-3" /></a>
            {o.handled_by && <span>{isAr ? 'آخر تعديل: ' : 'Last changed by '}{o.handled_by}{o.staff_note && ` — “${o.staff_note}”`}</span>}
            {!o.discord_sent && (
              <button disabled={busy} onClick={() => patch({ resend: true }, () => (isAr ? 'تم الإرسال للديسكورد.' : 'Posted in Discord.'))} className="inline-flex items-center gap-1 text-amber-300 hover:underline">
                <Send className="h-3 w-3" /> {isAr ? 'لم يصل للديسكورد — إرسال مجددًا' : 'Not posted in Discord — send again'}
              </button>
            )}
          </div>

          <div>
            <label className="text-sm text-white/70">
              {isAr ? 'ملاحظة للاعب (اختياري)' : 'Note to the player (optional)'}
              <textarea rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="field resize-none text-sm" />
            </label>
            <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm text-white/70">
              <input type="checkbox" checked={dm} onChange={(e) => setDm(e.target.checked)} className="h-4 w-4 accent-brand" />
              {isAr ? 'إرسال رسالة خاصة للاعب في الديسكورد' : 'Send the player a Discord DM'}
              {o.channel_url && <span className="text-white/40">{isAr ? ' (التحديث يُكتب في قناة الطلب دائمًا)' : ' (updates are always written in the order channel)'}</span>}
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {o.status !== 'completed' && <button onClick={() => setStatus('completed')} disabled={busy} className="btn btn-primary"><Check className="h-4 w-4" /> {isAr ? 'اكتمل' : 'Complete'}</button>}
            {o.status === 'new' && <button onClick={() => setStatus('in_progress')} disabled={busy} className="btn btn-outline"><Hourglass className="h-4 w-4" /> {isAr ? 'قيد التنفيذ' : 'In progress'}</button>}
            {(o.status === 'new' || o.status === 'in_progress') && (
              <button onClick={() => confirm(isAr ? 'إلغاء هذا الطلب؟' : 'Cancel this order?') && setStatus('cancelled')} disabled={busy} className="btn border border-red-400/40 bg-red-400/10 text-red-300 hover:bg-red-400/20"><X className="h-4 w-4" /> {isAr ? 'إلغاء الطلب' : 'Cancel order'}</button>
            )}
            {o.status !== 'new' && <button onClick={() => setStatus('new')} disabled={busy} className="btn btn-ghost"><RotateCcw className="h-4 w-4" /> {isAr ? 'إعادة فتح' : 'Reopen'}</button>}
            {busy && <Loader2 className="h-4 w-4 animate-spin text-white/50" />}
            {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          </div>
        </div>
      )}
    </li>
  );
}
