'use client';
import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import clsx from 'clsx';
import {
  Plus, Pencil, Trash2, Save, X, ArrowUp, ArrowDown, EyeOff, AlertTriangle, CheckCircle2, Plug, Package,
  Percent, ShoppingBag, ImagePlus, ExternalLink, Home, Settings2, ClipboardList, LayoutGrid, TicketPercent,
} from 'lucide-react';
import { useLang } from '@/lib/providers';
import { api, PageHeader, SetupNeeded, BiInput, Notice } from './ui';
import { money } from '@/components/store/StoreFront';
import OrdersPanel from './OrdersPanel';
import { Categories, Coupons, type Coupon } from './StoreExtras';
import type { StoreCategoryDef } from '@/lib/storeCategories';

/* ───────── types (mirror the API) ───────── */
type Product = {
  id: string; tebex_package_id: string; name_en: string; name_ar: string; desc_en: string; desc_ar: string;
  image: string | null; category: string; badge_en: string; badge_ar: string; visible: boolean; position: number;
  price: number | null; period: 'once' | 'month' | 'season';
  stock: number | null; sold_out: boolean;
};
type Bundle = {
  id: string; name_en: string; name_ar: string; desc_en: string; desc_ar: string; image: string | null;
  product_ids: string[]; discount_percent: number; coupon_code: string | null; visible: boolean;
};
type Sale = {
  id: string; name_en: string; name_ar: string; discount_percent: number; product_ids: string[];
  starts_at: string; ends_at: string | null; show_on_home: boolean; coupon_code: string | null;
};
type TebexPkg = { id: number; name: string; price: number; currency: string; category: string; image: string | null };
type Snapshot = {
  products: Product[]; bundles: Bundle[]; sales: Sale[];
  settings: { mode: 'orders' | 'tebex'; currency: string };
  categories: StoreCategoryDef[];
  coupons: Coupon[];
  discordButtons: boolean;
  newOrders: number;
  ordersChannel: boolean;
  tebex: {
    configured: boolean; coupons: boolean; error: string | null;
    serverKey: { ok: true; server: string } | { ok: false; error: string };
    store: { name: string; currency: string; url?: string; usernames?: boolean } | null;
    packageInfo: { fromPackages: number; fromCategories: number; categories: number } | null;
    packages: TebexPkg[];
  };
};

const PERIODS = [
  { v: 'once', en: 'One-time', ar: 'مرة واحدة' },
  { v: 'month', en: 'Monthly', ar: 'شهري' },
  { v: 'season', en: 'Per season', ar: 'للموسم' },
];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'SAR', 'AED'];
/** Maps a Tebex category name to one of the store tabs (null if it doesn't clearly match). */
export function guessCategory(tebexCategory?: string | null): string | null {
  const n = (tebexCategory || '').toLowerCase();
  if (!n) return null;
  // business first, so "Car Dealers" is a business, not a vehicle
  if (/business|shop|store|dealer|company|مشار|محل|معرض|تجار/.test(n)) return 'business';
  if (/vehic|car|bike|moto|boat|ride|مرك|سيار|دراج/.test(n)) return 'vehicle';
  if (/propert|gang|villa|house|home|garage|real estate|عقار|عصاب|فل|كراج/.test(n)) return 'property';
  if (/personal|character|plate|sim|phone|slot|شخص|لوح|رقم/.test(n)) return 'personal';
  return null;
}

const SECTIONS = [
  { key: 'orders', en: 'Orders', ar: 'الطلبات', Icon: ClipboardList },
  { key: 'products', en: 'Products', ar: 'المنتجات', Icon: ShoppingBag },
  { key: 'bundles', en: 'Bundles', ar: 'الباقات', Icon: Package },
  { key: 'sales', en: 'Sales', ar: 'العروض', Icon: Percent },
  { key: 'coupons', en: 'Coupons', ar: 'الكوبونات', Icon: TicketPercent },
  { key: 'categories', en: 'Categories', ar: 'الأقسام', Icon: LayoutGrid },
  { key: 'connection', en: 'Settings', ar: 'الإعدادات', Icon: Settings2 },
] as const;

/** Sends { data, image? } as multipart (what the store APIs expect) */
function send(url: string, method: string, data: object, image?: File | null) {
  const fd = new FormData();
  fd.append('data', JSON.stringify(data));
  if (image) fd.append('image', image);
  return api<Snapshot>(url, { method, body: fd });
}

/** datetime-local <-> ISO in the admin's own timezone */
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export default function StoreEditor() {
  const { lang } = useLang();
  const isAr = lang === 'ar';
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [setup, setSetup] = useState<string | null>(null); // SQL file that still needs to be run
  const [section, setSection] = useState<(typeof SECTIONS)[number]['key']>('products');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  function apply(r: { ok: boolean; data: any; error?: string }, okText?: string) {
    if (r.ok) {
      setSnap(r.data);
      if (okText) setMsg({ kind: 'ok', text: okText });
      return true;
    }
    if (r.error === 'setup-needed') setSetup(r.data?.file || 'supabase/006_store_orders.sql');
    else setMsg({ kind: 'err', text: r.error || 'Error' });
    return false;
  }

  useEffect(() => {
    api<Snapshot>('/api/admin/store').then((r) => {
      apply(r);
      if (!r.ok) return;
      if (r.data.settings.mode === 'tebex' && (!r.data.tebex.configured || r.data.tebex.error || !r.data.tebex.packages.length)) setSection('connection');
      else if (r.data.newOrders > 0) setSection('orders');
    });
  }, []);

  if (setup) return <SetupNeeded isAr={isAr} file={setup} />;
  if (!snap) return msg ? <Notice kind={msg.kind}>{msg.text}</Notice> : <div className="h-64 animate-pulse rounded-2xl bg-white/[0.04]" />;

  const pkgById = new Map(snap.tebex.packages.map((p) => [String(p.id), p]));
  const orders = snap.settings.mode === 'orders';
  const currency = orders ? snap.settings.currency : snap.tebex.store?.currency ?? snap.tebex.packages[0]?.currency ?? 'USD';
  // same rule as the store page: own price in orders mode (or the linked package's), Tebex's price in Tebex mode
  const priceOf = (p?: Product): number | null => {
    const tebex = p?.tebex_package_id ? pkgById.get(p.tebex_package_id)?.price ?? null : null;
    return !p ? null : orders && p.price !== null ? Number(p.price) : tebex;
  };
  const ctx = { snap, isAr, pkgById, currency, orders, priceOf, apply, setMsg };

  return (
    <div>
      <PageHeader
        title={isAr ? 'متجر VIP' : 'VIP store'}
        subtitle={
          orders
            ? isAr ? 'أضف منتجاتك وأسعارك. طلبات اللاعبين تُحفظ هنا وتُرسل إلى قناة الديسكورد.' : 'Add your products and prices. Player orders are saved here and posted in your Discord channel.'
            : isAr
              ? 'الدفع والتسليم (داخل اللعبة ورتبة الديسكورد) يتم عبر Tebex. هنا تتحكم بما يظهر في الموقع.'
              : 'Tebex handles payment and delivery (in game + Discord role). Here you control what the website shows.'
        }
      >
        <a href="/vipshop" target="_blank" className="btn btn-ghost"><ExternalLink className="h-4 w-4" /> {isAr ? 'عرض المتجر' : 'View store'}</a>
      </PageHeader>

      <div className="mb-6 flex flex-wrap gap-2">
        {SECTIONS.map(({ key, en, ar, Icon }) => {
          const count = key === 'orders' ? snap.newOrders : key === 'products' ? snap.products.length : key === 'bundles' ? snap.bundles.length : key === 'sales' ? snap.sales.length : key === 'coupons' ? snap.coupons.length : key === 'categories' ? snap.categories.length : null;
          const warn = key === 'connection' && !orders && (!snap.tebex.configured || !!snap.tebex.error || !snap.tebex.packages.length);
          return (
            <button
              key={key}
              onClick={() => { setSection(key); setMsg(null); }}
              className={clsx('btn', section === key ? 'btn-primary' : 'btn-ghost')}
            >
              <Icon className="h-4 w-4" /> {isAr ? ar : en}
              {count !== null && <span className="opacity-60">{count}</span>}
              {warn && <AlertTriangle className="h-4 w-4 text-amber-300" />}
            </button>
          );
        })}
      </div>

      {msg && <div className="mb-4"><Notice kind={msg.kind}>{msg.text}</Notice></div>}

      {section === 'orders' && <OrdersPanel isAr={isAr} channelReady={snap.ordersChannel} buttonsReady={snap.discordButtons} onNewCount={(n) => setSnap((x) => (x ? { ...x, newOrders: n } : x))} />}
      {section === 'products' && <Products {...ctx} />}
      {section === 'bundles' && <Bundles {...ctx} />}
      {section === 'sales' && <Sales {...ctx} />}
      {section === 'coupons' && (orders
        ? <Coupons coupons={snap.coupons} currency={currency} isAr={isAr} apply={apply} setMsg={setMsg} />
        : <Notice kind="err">{isAr ? 'الكوبونات تعمل في وضع "إرسال طلب" فقط. في وضع Tebex استخدم كوبونات Tebex.' : 'Coupons work with Send order only. In Tebex mode, use Tebex coupons.'}</Notice>)}
      {section === 'categories' && <Categories categories={snap.categories} products={snap.products} isAr={isAr} apply={apply} />}
      {section === 'connection' && <><StoreSettings {...ctx} /><Connection {...ctx} /></>}
    </div>
  );
}

type Ctx = {
  snap: Snapshot; isAr: boolean; pkgById: Map<string, TebexPkg>; currency: string;
  /** true = own prices + Send order, false = Tebex checkout */
  orders: boolean;
  priceOf: (p?: Product) => number | null;
  apply: (r: { ok: boolean; data: any; error?: string }, okText?: string) => boolean;
  setMsg: (m: { kind: 'ok' | 'err'; text: string } | null) => void;
};

/* ───────── shared bits ───────── */
function ImagePicker({ current, file, onFile, onRemove, isAr }: { current: string | null; file: File | null; onFile: (f: File | null) => void; onRemove?: () => void; isAr: boolean }) {
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const src = preview ?? current;
  return (
    <div>
      <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{isAr ? 'الصورة' : 'Picture'}</span>
      <label className="relative mt-1 grid aspect-[5/3] cursor-pointer place-items-center overflow-hidden rounded-xl border-2 border-dashed border-white/15 text-center text-sm text-white/50 hover:border-brand/50">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <span><ImagePlus className="mx-auto mb-1 h-7 w-7 text-brand" />{isAr ? 'اختر صورة' : 'Choose a picture'}<span className="block text-xs text-white/35">JPG · PNG · WEBP · GIF — 5 MB</span></span>
        )}
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
      </label>
      {src && onRemove && (
        <button type="button" onClick={() => { onFile(null); onRemove(); }} className="mt-1 text-xs text-red-300 hover:underline">{isAr ? 'إزالة الصورة' : 'Remove picture'}</button>
      )}
    </div>
  );
}

function ProductChecklist({ products, selected, onChange, isAr, priceOf, currency }: { products: Product[]; selected: string[]; onChange: (ids: string[]) => void; isAr: boolean; priceOf: Ctx['priceOf']; currency: string }) {
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{isAr ? 'المنتجات' : 'Products'} ({selected.length})</span>
        <div className="flex gap-3 text-xs">
          <button type="button" className="text-brand hover:underline" onClick={() => onChange(products.map((p) => p.id))}>{isAr ? 'تحديد الكل' : 'Select all'}</button>
          <button type="button" className="text-white/50 hover:underline" onClick={() => onChange([])}>{isAr ? 'إلغاء' : 'Clear'}</button>
        </div>
      </div>
      <ul className="mt-1 grid max-h-64 gap-1 overflow-y-auto rounded-xl border border-white/[0.06] p-2 sm:grid-cols-2">
        {products.map((p) => {
          const price = priceOf(p);
          return (
            <li key={p.id}>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
                <input type="checkbox" className="h-4 w-4 accent-brand" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} />
                <span className="flex-1 truncate">{isAr ? p.name_ar : p.name_en}</span>
                {price !== null && <span className="text-xs text-white/40" dir="ltr">{money(price, currency)}</span>}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const RowActions = ({ onEdit, onDelete, isAr, extra }: { onEdit: () => void; onDelete: () => void; isAr: boolean; extra?: React.ReactNode }) => (
  <div className="flex gap-1.5">
    {extra}
    <button onClick={onEdit} className="btn btn-ghost h-9 px-3"><Pencil className="h-4 w-4" /> {isAr ? 'تعديل' : 'Edit'}</button>
    <button onClick={onDelete} className="btn h-9 w-9 border border-red-400/40 bg-red-400/10 p-0 text-red-300 hover:bg-red-400/20" title={isAr ? 'حذف' : 'Delete'}><Trash2 className="h-4 w-4" /></button>
  </div>
);

/* ───────── Products ───────── */
/** stock is left out of the request unless it was edited, so orders sent meanwhile aren't undone */
type ProductForm = Omit<Product, 'id' | 'position' | 'image' | 'price' | 'stock'> & { id?: string; image: string | null; price: string; stock: string; stockEdited?: boolean; removeImage?: boolean };
const blankProduct = (): ProductForm => ({ tebex_package_id: '', name_en: '', name_ar: '', desc_en: '', desc_ar: '', image: null, category: 'business', badge_en: '', badge_ar: '', visible: true, price: '', period: 'once', stock: '', sold_out: false });

function Products({ snap, isAr, pkgById, currency, orders, priceOf, apply }: Ctx) {
  const [form, setForm] = useState<ProductForm | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<ProductForm>) => setForm((f) => (f ? { ...f, ...p } : f));
  const used = new Set(snap.products.map((p) => p.tebex_package_id));
  // products whose website tab doesn't match their Tebex category
  const mismatched = snap.products
    .map((p) => ({ p, want: guessCategory(pkgById.get(p.tebex_package_id)?.category) }))
    .filter((x) => x.want && x.want !== x.p.category && snap.categories.some((c) => c.key === x.want));

  async function matchTebexCategories() {
    setBusy(true);
    let last: Awaited<ReturnType<typeof send>> | null = null;
    for (const { p, want } of mismatched) {
      const { stock: _stock, sold_out: _soldOut, ...rest } = p;
      last = await send('/api/admin/store/products', 'PATCH', { ...rest, category: want });
      if (!last.ok) break;
    }
    setBusy(false);
    if (last) apply(last, isAr ? 'تم ترتيب المنتجات حسب أقسام Tebex.' : 'Products now follow their Tebex categories.');
  }

  async function save() {
    if (!form) return;
    setBusy(true);
    const { stock, stockEdited, ...rest } = form;
    const r = await send('/api/admin/store/products', form.id ? 'PATCH' : 'POST', stockEdited || !form.id ? { ...rest, stock } : rest, file);
    setBusy(false);
    if (apply(r, isAr ? 'تم الحفظ — ظاهر في المتجر.' : 'Saved — it’s live in the store.')) { setForm(null); setFile(null); }
  }
  async function toggleSoldOut(p: Product) {
    setBusy(true);
    const { stock: _stock, ...rest } = p;
    const r = await send('/api/admin/store/products', 'PATCH', { ...rest, sold_out: !p.sold_out });
    setBusy(false);
    apply(r, p.sold_out ? (isAr ? 'المنتج متاح مجددًا.' : 'Back in stock.') : isAr ? 'تم وضع علامة نفدت الكمية.' : 'Marked as sold out.');
  }
  async function remove(p: Product) {
    if (!confirm(isAr ? 'حذف هذا المنتج من المتجر؟' : 'Delete this product from the store?')) return;
    apply(await api('/api/admin/store/products?id=' + p.id, { method: 'DELETE' }), isAr ? 'تمت الإزالة.' : 'Removed.');
  }
  async function move(i: number, d: -1 | 1) {
    const list = [...snap.products];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    apply(await send('/api/admin/store/products', 'PATCH', { order: list.map((p) => p.id) }));
  }

  const tebexSelect = form && (
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{orders ? (isAr ? 'ربط بمنتج Tebex (اختياري)' : 'Link to a Tebex package (optional)') : isAr ? 'منتج Tebex (السعر والتسليم)' : 'Tebex package (price & delivery)'}</span>
              <select
                className="field mt-1 text-sm"
                value={form.tebex_package_id}
                onChange={(e) => {
                  const pkg = pkgById.get(e.target.value);
                  const cat = guessCategory(pkg?.category);
                  set({
                    tebex_package_id: e.target.value,
                    ...(cat && snap.categories.some((c) => c.key === cat) ? { category: cat } : {}),
                    ...(orders && !form.price && pkg ? { price: String(pkg.price) } : {}),
                    ...(!form.name_en && pkg ? { name_en: pkg.name } : {}),
                    ...(!form.image && !file && pkg?.image ? { image: pkg.image } : {}),
                  });
                }}
              >
                <option value="">{orders ? (isAr ? '— بدون —' : '— none —') : isAr ? '— اختر —' : '— choose —'}</option>
                {snap.tebex.packages.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name} · {money(p.price, p.currency)}{p.category ? ` · ${p.category}` : ''}{used.has(String(p.id)) && String(p.id) !== form.tebex_package_id ? (isAr ? ' (مضاف)' : ' (already added)') : ''}
                  </option>
                ))}
              </select>
            </label>
  );

  return (
    <div>
      {!form && (
        <button onClick={() => { setForm({ ...blankProduct(), category: snap.categories[0]?.key ?? 'business' }); setFile(null); }} disabled={!orders && !snap.tebex.packages.length} className="btn btn-primary mb-5">
          <Plus className="h-4 w-4" /> {isAr ? 'منتج جديد' : 'New product'}
        </button>
      )}
      {!form && mismatched.length > 0 && (
        <button onClick={matchTebexCategories} disabled={busy} className="btn btn-outline mb-5 ms-2">
          {busy ? '…' : isAr ? `مطابقة أقسام Tebex (${mismatched.length})` : `Match Tebex categories (${mismatched.length})`}
        </button>
      )}
      {!orders && !snap.tebex.packages.length && !form && (
        <p className="mb-5 text-sm text-amber-300">
          {snap.tebex.configured && !snap.tebex.error
            ? isAr ? 'Tebex متصل لكن لم يُرجع أي منتج — راجع تبويب ربط Tebex.' : 'Tebex is connected but returned no packages — see the Tebex connection tab.'
            : isAr ? 'اربط Tebex أولًا (تبويب ربط Tebex) لاختيار المنتجات.' : 'Connect Tebex first (Tebex connection tab) to pick products.'}
        </p>
      )}

      {form && (
        <div className="card mb-6 grid gap-5 border-brand/30 p-5 sm:p-6 lg:grid-cols-[280px_1fr]">
          <ImagePicker current={form.removeImage ? null : form.image} file={file} onFile={setFile} onRemove={() => set({ removeImage: true })} isAr={isAr} />
          <div className="space-y-4">
            {!orders && tebexSelect}
            <BiInput label={isAr ? 'الاسم' : 'Name'} en={form.name_en} ar={form.name_ar} onEn={(v) => set({ name_en: v })} onAr={(v) => set({ name_ar: v })} max={120} />
            <BiInput label={isAr ? 'الوصف' : 'Description'} textarea rows={3} en={form.desc_en} ar={form.desc_ar} onEn={(v) => set({ desc_en: v })} onAr={(v) => set({ desc_ar: v })} max={1000} />
            {orders && (
              <div className="grid gap-4 sm:grid-cols-2">
                <label>
                  <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{isAr ? 'السعر' : 'Price'} ({currency})</span>
                  <input type="number" dir="ltr" min={0} step="0.01" inputMode="decimal" className="field mt-1" value={form.price} onChange={(e) => set({ price: e.target.value })} placeholder="0.00" />
                </label>
                <label>
                  <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{isAr ? 'نوع الدفع' : 'Payment'}</span>
                  <select className="field mt-1 text-sm" value={form.period} onChange={(e) => set({ period: e.target.value as Product['period'] })}>
                    {PERIODS.map((x) => <option key={x.v} value={x.v}>{isAr ? x.ar : x.en}</option>)}
                  </select>
                </label>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
              <label>
                <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{isAr ? 'القسم' : 'Category'}</span>
                <select className="field mt-1 text-sm" value={form.category} onChange={(e) => set({ category: e.target.value })}>
                  {snap.categories.map((c) => <option key={c.key} value={c.key}>{isAr ? c.ar : c.en}</option>)}
                </select>
              </label>
              <BiInput label={isAr ? 'شارة (اختياري)' : 'Badge (optional)'} en={form.badge_en} ar={form.badge_ar} onEn={(v) => set({ badge_en: v })} onAr={(v) => set({ badge_ar: v })} max={30} placeholderEn="Popular / New" placeholderAr="الأكثر طلبًا / جديد" />
            </div>
            <div className="grid items-start gap-4 sm:grid-cols-[200px_1fr]">
              <label>
                <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{isAr ? 'العدد المتبقي' : 'Remaining'}</span>
                <input type="number" dir="ltr" min={0} step={1} inputMode="numeric" className="field mt-1" value={form.stock} onChange={(e) => set({ stock: e.target.value, stockEdited: true })} placeholder={isAr ? 'بلا حد' : 'No limit'} />
              </label>
              <div className="sm:pt-6">
                <label className="flex items-center gap-2 text-sm text-white/75">
                  <input type="checkbox" className="h-4 w-4 accent-brand" checked={form.sold_out} onChange={(e) => set({ sold_out: e.target.checked })} />
                  {isAr ? 'نفدت الكمية' : 'Sold out'}
                </label>
                <p className="mt-1 text-xs text-white/45">
                  {orders
                    ? isAr ? 'ينقص العدد تلقائيًا مع كل طلب، ويعود إذا أُلغي الطلب. عند 0 تظهر "نفدت الكمية". اتركه فارغًا إذا لا يوجد حد.' : 'Goes down by itself with every order, and back up if the order is cancelled. At 0 it shows as sold out. Leave empty for no limit.'
                    : isAr ? 'مع Tebex لا ينقص العدد تلقائيًا، حدّثه بنفسك.' : 'With Tebex checkout this doesn’t go down by itself: update it by hand.'}
                </p>
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-white/75">
              <input type="checkbox" className="h-4 w-4 accent-brand" checked={form.visible} onChange={(e) => set({ visible: e.target.checked })} />
              {isAr ? 'ظاهر في المتجر' : 'Visible in the store'}
            </label>
            {orders && snap.tebex.packages.length > 0 && (
              <details className="text-sm text-white/60" open={!!form.tebex_package_id}>
                <summary className="cursor-pointer select-none">{isAr ? 'Tebex (لوقت لاحق)' : 'Tebex (for later)'}</summary>
                <div className="mt-2">{tebexSelect}</div>
              </details>
            )}
            <div className="flex gap-2">
              <button onClick={save} disabled={busy} className="btn btn-primary"><Save className="h-4 w-4" /> {busy ? '…' : isAr ? 'حفظ' : 'Save'}</button>
              <button onClick={() => { setForm(null); setFile(null); }} className="btn btn-ghost"><X className="h-4 w-4" /> {isAr ? 'إلغاء' : 'Cancel'}</button>
            </div>
          </div>
        </div>
      )}

      {snap.products.length === 0 ? (
        <div className="card p-10 text-center text-white/55">
          {isAr ? 'لا توجد منتجات بعد — المتجر القديم (النموذج) يظهر حتى تضيف أول منتج.' : 'No products yet — the old shop (with the form) shows until you add the first one.'}
        </div>
      ) : (
        <ul className="space-y-2">
          {snap.products.map((p, i) => {
            const pkg = pkgById.get(p.tebex_package_id);
            return (
              <li key={p.id} className={clsx('card flex flex-wrap items-center gap-4 p-3', !p.visible && 'opacity-60')}>
                <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-ink">
                  {p.image && <Image src={p.image} alt="" fill sizes="96px" unoptimized={p.image.startsWith('http')} className="object-cover" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{isAr ? p.name_ar : p.name_en} {!p.visible && <EyeOff className="inline h-4 w-4 text-white/40" />}</p>
                  {(p.sold_out || p.stock !== null) && (
                    <p className={clsx('text-xs font-semibold', p.sold_out || p.stock === 0 ? 'text-red-300' : p.stock! <= 5 ? 'text-amber-300' : 'text-white/60')}>
                      {p.sold_out || p.stock === 0 ? (isAr ? 'نفدت الكمية' : 'Sold out') : null}
                      {p.stock ? `${p.sold_out ? ' · ' : ''}${isAr ? `متبقي ${p.stock}` : `${p.stock} left`}` : null}
                    </p>
                  )}
                  <p className="text-xs text-white/45">
                    {priceOf(p) !== null ? (
                      <span>
                        <span dir="ltr">{money(priceOf(p)!, currency)}</span>
                        {orders && p.period !== 'once' && <> ({PERIODS.find((x) => x.v === p.period)?.[isAr ? 'ar' : 'en']})</>}
                        {orders && p.price === null && <> · {isAr ? 'سعر Tebex' : 'Tebex price'}</>}
                        {' · '}{isAr ? 'تبويب' : 'Tab'}: <b className="text-white/70">{(snap.categories.find((c) => c.key === p.category) ?? snap.categories[0])[isAr ? 'ar' : 'en']}</b>
                        {pkg?.category && <> · Tebex: {pkg.category}</>}
                        {(() => { const w = guessCategory(pkg?.category); return w && w !== p.category ? <span className="ms-1 text-amber-300">({isAr ? 'غير مطابق' : 'doesn’t match'})</span> : null; })()}
                      </span>
                    ) : (
                      <span className="text-amber-300"><AlertTriangle className="inline h-3.5 w-3.5" /> {orders ? (isAr ? 'بدون سعر — مخفي من المتجر' : 'No price — hidden from the store') : isAr ? 'المنتج غير موجود في Tebex — مخفي من المتجر' : 'Package not found in Tebex — hidden from the store'}</span>
                    )}
                  </p>
                </div>
                <RowActions
                  isAr={isAr}
                  onEdit={() => { const cur = priceOf(p); setForm({ ...p, stock: p.stock === null ? '' : String(p.stock), stockEdited: false, price: p.price !== null ? String(p.price) : orders && cur !== null ? String(cur) : '', removeImage: false }); setFile(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  onDelete={() => remove(p)}
                  extra={<>
                    {(p.sold_out || p.stock !== 0) && (
                      <button onClick={() => toggleSoldOut(p)} disabled={busy} className="btn btn-ghost h-9 px-3 text-xs">
                        {p.sold_out ? (isAr ? 'إتاحة' : 'Make available') : isAr ? 'إيقاف البيع' : 'Mark sold out'}
                      </button>
                    )}
                    <button onClick={() => move(i, -1)} disabled={i === 0} className="btn btn-ghost h-9 w-9 p-0"><ArrowUp className="h-4 w-4" /></button>
                    <button onClick={() => move(i, 1)} disabled={i === snap.products.length - 1} className="btn btn-ghost h-9 w-9 p-0"><ArrowDown className="h-4 w-4" /></button>
                  </>}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ───────── Bundles ───────── */
type BundleForm = Omit<Bundle, 'id' | 'coupon_code'> & { id?: string; removeImage?: boolean };
const blankBundle = (): BundleForm => ({ name_en: '', name_ar: '', desc_en: '', desc_ar: '', image: null, product_ids: [], discount_percent: 10, visible: true });

function Bundles({ snap, isAr, currency, orders, priceOf, apply }: Ctx) {
  const [form, setForm] = useState<BundleForm | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<BundleForm>) => setForm((f) => (f ? { ...f, ...p } : f));
  const sum = (ids: string[]) => ids.reduce((s, id) => s + (priceOf(snap.products.find((p) => p.id === id)) ?? 0), 0);

  async function save() {
    if (!form) return;
    setBusy(true);
    const r = await send('/api/admin/store/bundles', form.id ? 'PATCH' : 'POST', form, file);
    setBusy(false);
    if (apply(r, isAr ? 'تم حفظ الباقة.' : 'Bundle saved.')) { setForm(null); setFile(null); }
  }
  async function remove(b: Bundle) {
    if (!confirm(isAr ? 'حذف هذه الباقة؟' : 'Delete this bundle?')) return;
    apply(await api('/api/admin/store/bundles?id=' + b.id, { method: 'DELETE' }), isAr ? 'تم الحذف.' : 'Deleted.');
  }

  const total = form ? sum(form.product_ids) : 0;

  return (
    <div>
      {!form && (
        <button onClick={() => { setForm(blankBundle()); setFile(null); }} disabled={snap.products.length < 2} className="btn btn-primary mb-5">
          <Plus className="h-4 w-4" /> {isAr ? 'باقة جديدة' : 'New bundle'}
        </button>
      )}
      {form && (
        <div className="card mb-6 grid gap-5 border-brand/30 p-5 sm:p-6 lg:grid-cols-[280px_1fr]">
          <ImagePicker current={form.removeImage ? null : form.image} file={file} onFile={setFile} onRemove={() => set({ removeImage: true })} isAr={isAr} />
          <div className="space-y-4">
            <BiInput label={isAr ? 'اسم الباقة' : 'Bundle name'} en={form.name_en} ar={form.name_ar} onEn={(v) => set({ name_en: v })} onAr={(v) => set({ name_ar: v })} max={120} />
            <BiInput label={isAr ? 'الوصف' : 'Description'} textarea rows={2} en={form.desc_en} ar={form.desc_ar} onEn={(v) => set({ desc_en: v })} onAr={(v) => set({ desc_ar: v })} max={1000} />
            <ProductChecklist products={snap.products} selected={form.product_ids} onChange={(ids) => set({ product_ids: ids })} isAr={isAr} priceOf={priceOf} currency={currency} />
            <div className="flex flex-wrap items-end gap-4">
              <label>
                <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{isAr ? 'خصم الباقة %' : 'Bundle discount %'}</span>
                <input type="number" dir="ltr" min={0} max={90} className="field mt-1 w-32" value={form.discount_percent} onChange={(e) => set({ discount_percent: Number(e.target.value) })} />
              </label>
              <p className="pb-2 text-sm" dir="ltr">
                {form.discount_percent > 0 && <span className="me-2 text-white/40 line-through">{money(total, currency)}</span>}
                <span className="font-bold text-brand">{money(total * (1 - form.discount_percent / 100), currency)}</span>
              </p>
            </div>
            {!orders && form.discount_percent > 0 && !snap.tebex.coupons && (
              <p className="text-sm text-amber-300"><AlertTriangle className="inline h-4 w-4" /> {isAr ? 'الخصم يحتاج TEBEX_PRIVATE_KEY.' : 'Discounts need TEBEX_PRIVATE_KEY.'}</p>
            )}
            <label className="flex items-center gap-2 text-sm text-white/75">
              <input type="checkbox" className="h-4 w-4 accent-brand" checked={form.visible} onChange={(e) => set({ visible: e.target.checked })} />
              {isAr ? 'ظاهرة في المتجر' : 'Visible in the store'}
            </label>
            <div className="flex gap-2">
              <button onClick={save} disabled={busy} className="btn btn-primary"><Save className="h-4 w-4" /> {busy ? '…' : isAr ? 'حفظ' : 'Save'}</button>
              <button onClick={() => { setForm(null); setFile(null); }} className="btn btn-ghost"><X className="h-4 w-4" /> {isAr ? 'إلغاء' : 'Cancel'}</button>
            </div>
          </div>
        </div>
      )}

      {snap.bundles.length === 0 ? (
        <div className="card p-10 text-center text-white/55">{isAr ? 'لا توجد باقات بعد.' : 'No bundles yet.'}</div>
      ) : (
        <ul className="space-y-2">
          {snap.bundles.map((b) => {
            const price = sum(b.product_ids);
            return (
              <li key={b.id} className={clsx('card flex flex-wrap items-center gap-4 p-3', !b.visible && 'opacity-60')}>
                <div className="relative grid h-14 w-24 shrink-0 place-items-center overflow-hidden rounded-lg bg-ink">
                  {b.image ? <Image src={b.image} alt="" fill sizes="96px" unoptimized={b.image.startsWith('http')} className="object-cover" /> : <Package className="h-6 w-6 text-brand/50" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{isAr ? b.name_ar : b.name_en} {b.discount_percent > 0 && <span className="ms-1 rounded bg-brand px-1.5 text-xs font-bold text-ink">-{b.discount_percent}%</span>}</p>
                  <p className="text-xs text-white/45" dir="ltr">{b.product_ids.length} {isAr ? 'منتجات' : 'products'} · {money(price * (1 - b.discount_percent / 100), currency)}</p>
                </div>
                <RowActions isAr={isAr} onEdit={() => { setForm({ ...b, removeImage: false }); setFile(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }} onDelete={() => remove(b)} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ───────── Sales ───────── */
type SaleForm = Omit<Sale, 'id' | 'coupon_code'> & { id?: string };
const blankSale = (): SaleForm => {
  const end = new Date(Date.now() + 3 * 86400_000);
  return { name_en: '', name_ar: '', discount_percent: 20, product_ids: [], starts_at: new Date().toISOString(), ends_at: end.toISOString(), show_on_home: true };
};

function saleState(s: Sale, now: number) {
  if (new Date(s.starts_at).getTime() > now) return 'scheduled';
  if (s.ends_at && new Date(s.ends_at).getTime() <= now) return 'ended';
  return 'active';
}

function Sales({ snap, isAr, currency, orders, priceOf, apply }: Ctx) {
  const [form, setForm] = useState<SaleForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  useEffect(() => setNow(Date.now()), []);
  const set = (p: Partial<SaleForm>) => setForm((f) => (f ? { ...f, ...p } : f));

  async function save() {
    if (!form) return;
    setBusy(true);
    const r = await send('/api/admin/store/sales', form.id ? 'PATCH' : 'POST', form);
    setBusy(false);
    if (apply(r, orders ? (isAr ? 'تم حفظ العرض.' : 'Sale saved.') : isAr ? 'تم حفظ العرض وإنشاء الخصم في Tebex.' : 'Sale saved and the discount created in Tebex.')) setForm(null);
  }
  async function remove(s: Sale) {
    if (!confirm(isAr ? 'إنهاء وحذف هذا العرض؟' : 'End and delete this sale?')) return;
    apply(await api('/api/admin/store/sales?id=' + s.id, { method: 'DELETE' }), isAr ? 'تم حذف العرض.' : 'Sale deleted.');
  }

  const STATE = {
    active: { en: 'Live', ar: 'فعّال', cls: 'bg-brand/15 text-brand ring-brand/30' },
    scheduled: { en: 'Scheduled', ar: 'مجدول', cls: 'bg-amber-400/10 text-amber-300 ring-amber-400/30' },
    ended: { en: 'Ended', ar: 'منتهي', cls: 'bg-white/5 text-white/50 ring-white/15' },
  };

  return (
    <div>
      {!orders && !snap.tebex.coupons && (
        <p className="card mb-5 border-amber-400/30 p-4 text-sm text-amber-300">
          <AlertTriangle className="me-1 inline h-4 w-4" />
          {isAr ? 'العروض تحتاج TEBEX_PRIVATE_KEY لإنشاء خصم حقيقي في Tebex.' : 'Sales need TEBEX_PRIVATE_KEY to create a real discount in Tebex.'}
        </p>
      )}
      {!form && (
        <button onClick={() => setForm(blankSale())} disabled={!snap.products.length || (!orders && !snap.tebex.coupons)} className="btn btn-primary mb-5">
          <Plus className="h-4 w-4" /> {isAr ? 'عرض جديد' : 'New sale'}
        </button>
      )}
      {form && (
        <div className="card mb-6 space-y-4 border-brand/30 p-5 sm:p-6">
          <BiInput label={isAr ? 'اسم العرض' : 'Sale name'} en={form.name_en} ar={form.name_ar} onEn={(v) => set({ name_en: v })} onAr={(v) => set({ name_ar: v })} max={120} placeholderEn="Summer Sale" placeholderAr="عروض الصيف" />
          <div className="grid gap-4 sm:grid-cols-3">
            <label>
              <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{isAr ? 'الخصم %' : 'Discount %'}</span>
              <input type="number" dir="ltr" min={1} max={90} className="field mt-1" value={form.discount_percent} onChange={(e) => set({ discount_percent: Number(e.target.value) })} />
            </label>
            <label>
              <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{isAr ? 'يبدأ' : 'Starts'}</span>
              <input type="datetime-local" dir="ltr" className="field mt-1 [color-scheme:dark]" value={toLocalInput(form.starts_at)} onChange={(e) => set({ starts_at: fromLocalInput(e.target.value) ?? new Date().toISOString() })} />
            </label>
            <label>
              <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{isAr ? 'ينتهي (اختياري)' : 'Ends (optional)'}</span>
              <input type="datetime-local" dir="ltr" className="field mt-1 [color-scheme:dark]" value={toLocalInput(form.ends_at)} onChange={(e) => set({ ends_at: fromLocalInput(e.target.value) })} />
            </label>
          </div>
          <ProductChecklist products={snap.products} selected={form.product_ids} onChange={(ids) => set({ product_ids: ids })} isAr={isAr} priceOf={priceOf} currency={currency} />
          <label className="flex items-center gap-2 text-sm text-white/75">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={form.show_on_home} onChange={(e) => set({ show_on_home: e.target.checked })} />
            <Home className="h-4 w-4 text-brand" /> {isAr ? 'إظهار العرض في الصفحة الرئيسية' : 'Show this sale on the home page'}
          </label>
          <div className="flex gap-2">
            <button onClick={save} disabled={busy} className="btn btn-primary"><Save className="h-4 w-4" /> {busy ? '…' : isAr ? 'حفظ ونشر' : 'Save & publish'}</button>
            <button onClick={() => setForm(null)} className="btn btn-ghost"><X className="h-4 w-4" /> {isAr ? 'إلغاء' : 'Cancel'}</button>
          </div>
        </div>
      )}

      {snap.sales.length === 0 ? (
        <div className="card p-10 text-center text-white/55">{isAr ? 'لا توجد عروض.' : 'No sales yet.'}</div>
      ) : (
        <ul className="space-y-2">
          {snap.sales.map((s) => {
            const st = now ? STATE[saleState(s, now)] : null;
            return (
              <li key={s.id} className="card flex flex-wrap items-center gap-4 p-4">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-brand/15 text-lg font-black text-brand">{s.discount_percent}%</span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {isAr ? s.name_ar : s.name_en}
                    {st && <span className={clsx('rounded-md px-2 py-0.5 text-xs ring-1', st.cls)}>{isAr ? st.ar : st.en}</span>}
                    {s.show_on_home && <Home className="h-4 w-4 text-brand" />}
                  </p>
                  <p className="text-xs text-white/45" dir="ltr">
                    {s.product_ids.length} {isAr ? 'منتجات' : 'products'} · {new Date(s.starts_at).toLocaleString()} → {s.ends_at ? new Date(s.ends_at).toLocaleString() : '∞'}
                  </p>
                </div>
                <RowActions isAr={isAr} onEdit={() => { setForm(s); window.scrollTo({ top: 0, behavior: 'smooth' }); }} onDelete={() => remove(s)} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ───────── Settings: how the store takes purchases ───────── */
function StoreSettings({ snap, isAr, orders, apply }: Ctx) {
  const [busy, setBusy] = useState(false);
  async function save(patch: Partial<Snapshot['settings']>) {
    if (patch.mode === 'tebex' && !confirm(isAr ? 'التبديل إلى Tebex؟ ستظهر فقط المنتجات المرتبطة بـ Tebex وبأسعار Tebex، ويتوقف إرسال الطلبات.' : 'Switch to Tebex? Only products linked to a Tebex package will show, with Tebex prices, and Send order stops.')) return;
    setBusy(true);
    apply(await api('/api/admin/store/settings', { method: 'PUT', body: JSON.stringify(patch) }), isAr ? 'تم الحفظ.' : 'Saved.');
    setBusy(false);
  }
  const option = (on: boolean, mode: 'orders' | 'tebex', Icon: typeof Plug, title: string, text: string) => (
    <button onClick={() => !on && save({ mode })} disabled={busy} aria-pressed={on} className={clsx('rounded-xl border p-4 text-start transition', on ? 'border-brand/60 bg-brand/[0.07]' : 'border-white/10 hover:border-white/25')}>
      <span className="flex items-center gap-2 font-semibold"><Icon className={clsx('h-5 w-5', on ? 'text-brand' : 'text-white/50')} /> {title} {on && <CheckCircle2 className="ms-auto h-5 w-5 text-brand" />}</span>
      <span className="mt-1 block text-sm text-white/55">{text}</span>
    </button>
  );
  return (
    <div className="card mb-6 max-w-3xl space-y-4 p-5 sm:p-6">
      <h2 className="text-lg font-bold">{isAr ? 'طريقة الشراء' : 'How players buy'}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {option(orders, 'orders', ClipboardList, isAr ? 'إرسال طلب' : 'Send order', isAr ? 'أسعارك الخاصة. الطلب يُحفظ ويُرسل لقناة الديسكورد.' : 'Your own prices. The order is saved and posted in a Discord channel.')}
        {option(!orders, 'tebex', Plug, 'Tebex', isAr ? 'أسعار Tebex والدفع والتسليم عبر Tebex.' : 'Tebex prices, payment and delivery.')}
      </div>
      {orders ? (
        <label className="block max-w-[200px]">
          <span className="text-xs font-semibold uppercase tracking-wide text-white/50">{isAr ? 'العملة' : 'Currency'}</span>
          <select className="field mt-1 text-sm" value={snap.settings.currency} disabled={busy} onChange={(e) => save({ currency: e.target.value })}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      ) : (
        <p className="text-sm text-white/50">{isAr ? 'العروض والباقات التي أُنشئت في وضع "إرسال طلب" تحتاج فتحها وحفظها مرة أخرى ليُنشأ خصمها في Tebex.' : 'Sales and bundles made while using Send order need to be opened and saved again, so their discount is created in Tebex.'}</p>
      )}
    </div>
  );
}

/* ───────── Connection ───────── */
function Connection({ snap, isAr }: Ctx) {
  const t = snap.tebex;
  const Row = ({ ok, title, detail }: { ok: boolean; title: string; detail: React.ReactNode }) => (
    <li className="flex gap-3 rounded-xl border border-white/[0.06] p-4">
      {ok ? <CheckCircle2 className="h-5 w-5 shrink-0 text-brand" /> : <AlertTriangle className="h-5 w-5 shrink-0 text-amber-300" />}
      <div><p className="font-semibold">{title}</p><div className="mt-0.5 text-sm text-white/60">{detail}</div></div>
    </li>
  );
  const code = (s: string) => <code className="rounded bg-white/10 px-1.5 py-0.5 text-brand">{s}</code>;
  return (
    <div className="card max-w-3xl p-5 sm:p-6">
      <h2 className="mb-4 text-lg font-bold">{isAr ? 'ربط Tebex' : 'Tebex connection'}</h2>
      <ul className="space-y-3">
        <Row
          ok={t.configured && !t.error && !!t.store}
          title={isAr ? 'المتجر (Headless API)' : 'Store (Headless API)'}
          detail={
            t.error ? <span className="text-red-300">{t.error}</span>
            : t.store ? <>{isAr ? 'متصل بـ' : 'Connected to'} <b className="text-white">{t.store.name}</b> · {t.store.currency} · {t.packages.length} {isAr ? 'منتج في Tebex' : 'Tebex packages'}</>
            : <>{isAr ? 'أضف' : 'Add'} {code('TEBEX_PUBLIC_TOKEN')} — Tebex → Integrations → Headless API</>
          }
        />
        {t.configured && !t.error && (
          <Row
            ok={t.packages.length > 0}
            title={isAr ? 'المنتجات في Tebex' : 'Packages in Tebex'}
            detail={
              t.packages.length > 0 ? (
                <>{t.packages.length} {isAr ? 'منتج متاح للاختيار' : 'packages available to add'}{t.packageInfo ? ` · ${t.packageInfo.categories} ${isAr ? 'أقسام' : 'categories'}` : ''}</>
              ) : (
                <>
                  <span className="text-amber-300">{isAr ? 'Tebex لم يُرجع أي منتج.' : 'Tebex returned no packages.'}</span>
                  {t.packageInfo && <span className="text-white/40"> ({t.packageInfo.categories} {isAr ? 'أقسام' : 'categories'})</span>}
                  <ul className="mt-2 list-disc space-y-1 ps-5">
                    <li>{isAr ? 'أنشئ المنتجات في لوحة Tebex وضعها داخل قسم (Category).' : 'Create the packages in the Tebex panel and put them inside a category.'}</li>
                    <li>{isAr ? 'تأكد أن المنتجات غير مخفية/معطلة.' : 'Make sure the packages aren’t disabled or hidden.'}</li>
                    <li>
                      {isAr ? 'تأكد أن ' : 'Check that '}{code('TEBEX_PUBLIC_TOKEN')}
                      {isAr ? ' هو مفتاح Headless العام لنفس المتجر (وليس المفتاح السري).' : ' is the Headless public token of this same store (not the secret key).'}
                    </li>
                  </ul>
                </>
              )
            }
          />
        )}
        <Row
          ok={t.coupons}
          title={isAr ? 'الخصومات (للعروض والباقات)' : 'Discounts (sales & bundles)'}
          detail={
            t.serverKey.ok ? (
              <>{isAr ? 'المفتاح صحيح — مرتبط بالسيرفر' : 'Key works — linked to game server'} <b className="text-white">{t.serverKey.server}</b>. {isAr ? 'يمكن إنشاء خصومات.' : 'Discounts can be created.'}</>
            ) : t.serverKey.error === 'missing' ? (
              <>{isAr ? 'أضف' : 'Add'} {code('TEBEX_PRIVATE_KEY')} — Tebex → Game Servers → {isAr ? 'سيرفر FiveM ← المفتاح السري' : 'your FiveM server → Secret Key'}</>
            ) : (
              <span className="text-red-300">{t.serverKey.error}</span>
            )
          }
        />
        {t.store && (
          <Row
            ok
            title={isAr ? 'تسجيل الدخول عند الدفع' : 'Login at checkout'}
            detail={isAr
              ? 'عند الدفع يرسل الموقع المشتري لصفحة تسجيل الدخول في Tebex (حساب FiveM / cfx.re) حتى يعرف Tebex لمن يسلّم المشتريات.'
              : 'At checkout the site sends buyers to Tebex’s login page (FiveM / cfx.re account) so Tebex knows who to deliver to.'}
          />
        )}
      </ul>
      <p className="mt-5 text-sm text-white/50">
        {isAr
          ? 'المنتجات الجديدة، أوامر التسليم داخل اللعبة ورتب الديسكورد تُعدّ داخل لوحة Tebex. بعدها اختر المنتج هنا وأضف صورته واسمه.'
          : 'New products, in-game delivery commands and Discord roles are set up in the Tebex panel. Then pick the package here and add its picture and name.'}
      </p>
    </div>
  );
}
