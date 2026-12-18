'use client';
// VIP store admin: Categories (store tabs) and Coupon codes.
import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Plus, Save, X, ArrowUp, ArrowDown, Trash2, Pencil, Copy, Shuffle, Users, Check, AlertTriangle, RotateCcw } from 'lucide-react';
import { CATEGORY_ICONS, type StoreCategoryDef } from '@/lib/storeCategories';
import { categoryIcon } from '@/components/store/categoryIcons';
import { money } from '@/components/store/StoreFront';
import { api } from './ui';

type ApplyFn = (r: { ok: boolean; data: any; error?: string }, okText?: string) => boolean;
const LABEL = 'text-xs font-semibold uppercase tracking-wide text-white/50';

/* ───────── Categories ───────── */
type CatDraft = StoreCategoryDef & { _id: string };

export function Categories({ categories, products, isAr, apply }: { categories: StoreCategoryDef[]; products: { category: string }[]; isAr: boolean; apply: ApplyFn }) {
  const fresh = () => categories.map((c, i) => ({ ...c, _id: c.key || String(i) }));
  const [list, setList] = useState<CatDraft[]>(fresh);
  const [iconFor, setIconFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setList(fresh()), [categories]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = (key: string) => products.filter((p) => p.category === key).length;
  const dirty = JSON.stringify(list.map(({ _id, ...c }) => c)) !== JSON.stringify(categories);
  const set = (id: string, patch: Partial<CatDraft>) => setList((l) => l.map((c) => (c._id === id ? { ...c, ...patch } : c)));
  const move = (i: number, d: number) => setList((l) => { const n = [...l]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; });

  function remove(c: CatDraft) {
    const n = c.key ? count(c.key) : 0;
    const rest = list.filter((x) => x._id !== c._id);
    if (!rest.length) return;
    if (n && !confirm(isAr ? `${n} منتجات في هذا القسم ستنتقل إلى "${rest[0].ar || rest[0].en}" بعد الحفظ.` : `${n} products in this category will move to "${rest[0].en}" when you save.`)) return;
    setList(rest);
  }

  async function save() {
    setBusy(true);
    const r = await api('/api/admin/store/categories', { method: 'PUT', body: JSON.stringify({ categories: list.map(({ _id, ...c }) => c) }) });
    setBusy(false);
    apply(r, isAr ? 'تم حفظ الأقسام.' : 'Categories saved.');
  }

  return (
    <div className="max-w-3xl">
      <p className="mb-4 text-sm text-white/55">
        {isAr ? 'الأقسام هي تبويبات المتجر. الأقسام الفارغة لا تظهر للاعبين.' : 'Categories are the store tabs. Empty categories are hidden from players.'}
      </p>
      <ul className="space-y-2">
        {list.map((c, i) => {
          const Icon = categoryIcon(c.icon);
          const n = c.key ? count(c.key) : 0;
          return (
            <li key={c._id} className="card p-3">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setIconFor(iconFor === c._id ? null : c._id)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand hover:bg-brand/25" title={isAr ? 'تغيير الأيقونة' : 'Change icon'} aria-expanded={iconFor === c._id}>
                  <Icon className="h-5 w-5" />
                </button>
                <input className="field mt-0 min-w-[140px] flex-1 py-2 text-sm" dir="ltr" value={c.en} maxLength={40} placeholder="English name" onChange={(e) => set(c._id, { en: e.target.value })} />
                <input className="field mt-0 min-w-[140px] flex-1 py-2 text-sm" dir="rtl" value={c.ar} maxLength={40} placeholder="الاسم بالعربي" onChange={(e) => set(c._id, { ar: e.target.value })} />
                <span className="w-20 text-center text-xs text-white/45">{n} {isAr ? 'منتج' : n === 1 ? 'product' : 'products'}</span>
                <div className="flex gap-1">
                  <button onClick={() => move(i, -1)} disabled={i === 0} className="btn btn-ghost h-9 w-9 p-0" aria-label={isAr ? 'أعلى' : 'Up'}><ArrowUp className="h-4 w-4" /></button>
                  <button onClick={() => move(i, 1)} disabled={i === list.length - 1} className="btn btn-ghost h-9 w-9 p-0" aria-label={isAr ? 'أسفل' : 'Down'}><ArrowDown className="h-4 w-4" /></button>
                  <button onClick={() => remove(c)} disabled={list.length === 1} className="btn h-9 w-9 border border-red-400/40 bg-red-400/10 p-0 text-red-300 hover:bg-red-400/20" aria-label={isAr ? 'حذف' : 'Delete'}><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
              {iconFor === c._id && (
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-white/[0.06] pt-3">
                  {CATEGORY_ICONS.map((name) => {
                    const I = categoryIcon(name);
                    return (
                      <button key={name} onClick={() => { set(c._id, { icon: name }); setIconFor(null); }} title={name} className={clsx('grid h-10 w-10 place-items-center rounded-lg border transition', c.icon === name ? 'border-brand bg-brand/15 text-brand' : 'border-white/10 text-white/60 hover:border-white/30 hover:text-white')}>
                        <I className="h-5 w-5" />
                      </button>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <button onClick={() => setList((l) => [...l, { key: '', en: '', ar: '', icon: 'star', _id: `new-${Date.now()}` }])} disabled={list.length >= 30} className="btn btn-outline"><Plus className="h-4 w-4" /> {isAr ? 'قسم جديد' : 'New category'}</button>
        <button onClick={save} disabled={busy || !dirty} className="btn btn-primary"><Save className="h-4 w-4" /> {busy ? '…' : isAr ? 'حفظ الأقسام' : 'Save categories'}</button>
        {dirty && <button onClick={() => setList(fresh())} className="btn btn-ghost"><RotateCcw className="h-4 w-4" /> {isAr ? 'تراجع' : 'Undo changes'}</button>}
      </div>
    </div>
  );
}

/* ───────── Coupons ───────── */
export type Coupon = {
  id: string; code: string; kind: 'percent' | 'fixed'; amount: number; discord_ids: string[]; member_names: Record<string, string>;
  max_uses: number | null; per_user: number; min_total: number; ends_at: string | null; active: boolean; note: string; uses: number;
};
type CouponForm = { id?: string; code: string; kind: 'percent' | 'fixed'; amount: string; discord_ids: string; max_uses: string; per_user: string; min_total: string; ends_at: string; active: boolean; note: string };

const randomCode = () => 'GLORY-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
const blank = (): CouponForm => ({ code: randomCode(), kind: 'percent', amount: '10', discord_ids: '', max_uses: '', per_user: '1', min_total: '', ends_at: '', active: true, note: '' });
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');

export function Coupons({ coupons, currency, isAr, apply, setMsg }: { coupons: Coupon[]; currency: string; isAr: boolean; apply: ApplyFn; setMsg: (m: { kind: 'ok' | 'err'; text: string } | null) => void }) {
  const [form, setForm] = useState<CouponForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => setNow(Date.now()), []);
  const set = (p: Partial<CouponForm>) => setForm((f) => (f ? { ...f, ...p } : f));
  const off = (c: Pick<Coupon, 'kind' | 'amount'>) => (c.kind === 'percent' ? `${Number(c.amount)}%` : money(Number(c.amount), currency));
  const memberCount = form ? new Set(form.discord_ids.match(/\d{15,25}/g) ?? []).size : 0;

  async function save() {
    if (!form) return;
    setBusy(true);
    const r = await api<any>('/api/admin/store/coupons', {
      method: form.id ? 'PATCH' : 'POST',
      body: JSON.stringify({ ...form, ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null }),
    });
    setBusy(false);
    if (!apply(r, isAr ? 'تم حفظ الكوبون.' : 'Coupon saved.')) return;
    setForm(null);
    if (r.data.warning) setMsg({ kind: 'err', text: (isAr ? 'تم الحفظ، لكن هؤلاء ليسوا في سيرفر الديسكورد: ' : 'Saved, but these are not in the Discord server: ') + r.data.warning.split(': ')[1] });
  }
  async function remove(c: Coupon) {
    if (!confirm(isAr ? `حذف الكوبون ${c.code}؟ الطلبات السابقة تبقى كما هي.` : `Delete coupon ${c.code}? Past orders keep their discount.`)) return;
    apply(await api('/api/admin/store/coupons?id=' + c.id, { method: 'DELETE' }), isAr ? 'تم حذف الكوبون.' : 'Coupon deleted.');
  }
  function edit(c: Coupon) {
    setForm({
      id: c.id, code: c.code, kind: c.kind, amount: String(Number(c.amount)), discord_ids: c.discord_ids.join('\n'),
      max_uses: c.max_uses ? String(c.max_uses) : '', per_user: String(c.per_user), min_total: Number(c.min_total) ? String(Number(c.min_total)) : '',
      ends_at: toLocal(c.ends_at), active: c.active, note: c.note,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function copy(code: string) {
    navigator.clipboard?.writeText(code);
    setCopied(code);
    setTimeout(() => setCopied(null), 1500);
  }
  const state = (c: Coupon) =>
    !c.active ? { en: 'Off', ar: 'متوقف', cls: 'bg-white/5 text-white/50 ring-white/15' }
    : now && c.ends_at && new Date(c.ends_at).getTime() <= now ? { en: 'Expired', ar: 'منتهي', cls: 'bg-white/5 text-white/50 ring-white/15' }
    : c.max_uses !== null && c.uses >= c.max_uses ? { en: 'Used up', ar: 'مستنفد', cls: 'bg-amber-400/10 text-amber-300 ring-amber-400/30' }
    : { en: 'Active', ar: 'فعّال', cls: 'bg-brand/15 text-brand ring-brand/30' };

  return (
    <div>
      {!form && (
        <button onClick={() => setForm(blank())} className="btn btn-primary mb-5"><Plus className="h-4 w-4" /> {isAr ? 'كوبون جديد' : 'New coupon'}</button>
      )}
      {form && (
        <div className="card mb-6 space-y-4 border-brand/30 p-5 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-[1fr_150px_150px]">
            <label>
              <span className={LABEL}>{isAr ? 'الرمز' : 'Code'}</span>
              <div className="mt-1 flex gap-2">
                <input className="field mt-0 font-mono uppercase" dir="ltr" maxLength={32} value={form.code} onChange={(e) => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })} />
                <button type="button" onClick={() => set({ code: randomCode() })} className="btn btn-ghost shrink-0" title={isAr ? 'رمز عشوائي' : 'Random code'}><Shuffle className="h-4 w-4" /></button>
              </div>
            </label>
            <label>
              <span className={LABEL}>{isAr ? 'نوع الخصم' : 'Discount type'}</span>
              <select className="field mt-1 text-sm" value={form.kind} onChange={(e) => set({ kind: e.target.value as CouponForm['kind'] })}>
                <option value="percent">{isAr ? 'نسبة %' : 'Percent %'}</option>
                <option value="fixed">{isAr ? `مبلغ (${currency})` : `Amount (${currency})`}</option>
              </select>
            </label>
            <label>
              <span className={LABEL}>{form.kind === 'percent' ? (isAr ? 'الخصم %' : 'Discount %') : isAr ? 'الخصم' : 'Amount off'}</span>
              <input type="number" dir="ltr" min={0.01} max={form.kind === 'percent' ? 100 : undefined} step="0.01" className="field mt-1" value={form.amount} onChange={(e) => set({ amount: e.target.value })} />
            </label>
          </div>

          <label className="block">
            <span className={LABEL}>{isAr ? 'أعضاء الديسكورد (اختياري)' : 'Discord members (optional)'}</span>
            <textarea rows={3} dir="ltr" className="field mt-1 resize-y font-mono text-sm" value={form.discord_ids} onChange={(e) => set({ discord_ids: e.target.value })} placeholder={'123456789012345678\n<@234567890123456789>'} />
            <span className="mt-1 block text-xs text-white/45">
              <Users className="me-1 inline h-3.5 w-3.5" />
              {memberCount
                ? isAr ? `مخصص لـ ${memberCount} أعضاء فقط.` : `Only for these ${memberCount} member${memberCount === 1 ? '' : 's'}.`
                : isAr ? 'فارغ = أي لاعب مسجّل دخول يمكنه استخدامه.' : 'Empty = any signed-in player can use it.'}
              {' '}{isAr ? 'الصق معرّفات الديسكورد (ID) أو المنشنات، عضو في كل سطر.' : 'Paste Discord IDs or mentions, one per line (right-click a member → Copy User ID).'}
            </span>
          </label>

          <div className="grid gap-4 sm:grid-cols-4">
            <label>
              <span className={LABEL}>{isAr ? 'إجمالي الاستخدامات' : 'Total uses'}</span>
              <input type="number" dir="ltr" min={1} className="field mt-1" value={form.max_uses} placeholder="∞" onChange={(e) => set({ max_uses: e.target.value })} />
            </label>
            <label>
              <span className={LABEL}>{isAr ? 'لكل عضو' : 'Per member'}</span>
              <input type="number" dir="ltr" min={1} className="field mt-1" value={form.per_user} onChange={(e) => set({ per_user: e.target.value })} />
            </label>
            <label>
              <span className={LABEL}>{isAr ? 'أقل مبلغ للطلب' : 'Minimum order'}</span>
              <input type="number" dir="ltr" min={0} step="0.01" className="field mt-1" value={form.min_total} placeholder="0" onChange={(e) => set({ min_total: e.target.value })} />
            </label>
            <label>
              <span className={LABEL}>{isAr ? 'ينتهي (اختياري)' : 'Ends (optional)'}</span>
              <input type="datetime-local" dir="ltr" className="field mt-1 [color-scheme:dark]" value={form.ends_at} onChange={(e) => set({ ends_at: e.target.value })} />
            </label>
          </div>

          <label className="block">
            <span className={LABEL}>{isAr ? 'ملاحظة للإدارة (اختياري)' : 'Staff note (optional)'}</span>
            <input className="field mt-1 text-sm" maxLength={300} value={form.note} onChange={(e) => set({ note: e.target.value })} placeholder={isAr ? 'مثال: هدية الفائزين بالفعالية' : 'e.g. reward for the event winners'} />
          </label>
          <label className="flex items-center gap-2 text-sm text-white/75">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
            {isAr ? 'فعّال' : 'Active'}
          </label>
          <div className="flex gap-2">
            <button onClick={save} disabled={busy} className="btn btn-primary"><Save className="h-4 w-4" /> {busy ? '…' : isAr ? 'حفظ' : 'Save'}</button>
            <button onClick={() => setForm(null)} className="btn btn-ghost"><X className="h-4 w-4" /> {isAr ? 'إلغاء' : 'Cancel'}</button>
          </div>
        </div>
      )}

      {coupons.length === 0 ? (
        <div className="card p-10 text-center text-white/55">{isAr ? 'لا توجد كوبونات.' : 'No coupons yet.'}</div>
      ) : (
        <ul className="space-y-2">
          {coupons.map((c) => {
            const st = state(c);
            const members = c.discord_ids.map((id) => c.member_names[id] ?? id);
            return (
              <li key={c.id} className="card flex flex-wrap items-center gap-4 p-4">
                <span className="grid h-12 min-w-[3rem] shrink-0 place-items-center rounded-xl bg-brand/15 px-2 text-sm font-black text-brand" dir="ltr">−{off(c)}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    <button onClick={() => copy(c.code)} className="inline-flex items-center gap-1 font-mono hover:text-brand" dir="ltr" title={isAr ? 'نسخ' : 'Copy'}>
                      {c.code} {copied === c.code ? <Check className="h-3.5 w-3.5 text-brand" /> : <Copy className="h-3.5 w-3.5 opacity-50" />}
                    </button>
                    {now > 0 && <span className={clsx('rounded-md px-2 py-0.5 text-xs ring-1', st.cls)}>{isAr ? st.ar : st.en}</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-white/50">
                    <span dir="ltr">{c.uses}{c.max_uses !== null ? ` / ${c.max_uses}` : ''}</span> {isAr ? 'استخدام' : 'used'}
                    {' · '}{c.per_user} {isAr ? 'لكل عضو' : 'per member'}
                    {Number(c.min_total) > 0 && <> · {isAr ? 'أقل طلب' : 'min'} <span dir="ltr">{money(Number(c.min_total), currency)}</span></>}
                    {c.ends_at && now > 0 && <> · {isAr ? 'ينتهي' : 'ends'} <span dir="ltr">{new Date(c.ends_at).toLocaleString()}</span></>}
                    {c.note && <> · {c.note}</>}
                  </p>
                  <p className="mt-1 text-xs">
                    {members.length ? (
                      <span className="text-white/70"><Users className="me-1 inline h-3.5 w-3.5 text-brand" />{members.slice(0, 6).join(isAr ? '، ' : ', ')}{members.length > 6 && ` +${members.length - 6}`}</span>
                    ) : (
                      <span className="text-white/40">{isAr ? 'لأي لاعب' : 'Any player'}</span>
                    )}
                    {c.discord_ids.some((id) => !c.member_names[id]) && <AlertTriangle className="ms-1 inline h-3.5 w-3.5 text-amber-300" aria-label="not in server" />}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button onClick={() => edit(c)} className="btn btn-ghost h-9 px-3"><Pencil className="h-4 w-4" /> {isAr ? 'تعديل' : 'Edit'}</button>
                  <button onClick={() => remove(c)} className="btn h-9 w-9 border border-red-400/40 bg-red-400/10 p-0 text-red-300 hover:bg-red-400/20" title={isAr ? 'حذف' : 'Delete'}><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
