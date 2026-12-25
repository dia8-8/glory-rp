'use client';
import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { signIn, useSession } from 'next-auth/react';
import { X, Trash2, ShoppingCart, Package, Loader2, ShieldCheck, Lock, Send, CheckCircle2, TicketPercent } from 'lucide-react';
import { SiDiscord } from 'react-icons/si';
import { useLang } from '@/lib/providers';
import { money, periodText, type StoreData } from './StoreFront';
import { BRAND } from '@/lib/brand';
import type { useCart } from './useCart';
import BodyPortal from '@/components/BodyPortal';

type Bi = { en: string; ar: string };
type Line = { kind: 'product' | 'bundle'; id: string; name: Bi; image: string | null; price: number; final: number; soldOut: boolean; note?: Bi; period?: string };

/** Side panel with the cart contents, totals and the "Send order" (or Tebex checkout) button. */
export default function CartDrawer({
  open, onClose, cart, data, onError,
}: {
  open: boolean;
  onClose: () => void;
  cart: ReturnType<typeof useCart>;
  data: StoreData;
  onError: (msg: string) => void;
}) {
  const { lang } = useLang();
  const isAr = lang === 'ar';
  const tr = (b: Bi) => (isAr ? b.ar || b.en : b.en || b.ar);
  const orders = data.mode === 'orders';
  const router = useRouter();
  const { status: auth } = useSession();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [orderError, setOrderError] = useState<string | null>(null);
  // coupon code: checked by the server for this player and cart, and again when the order is sent
  const [couponOpen, setCouponOpen] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [coupon, setCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ orderNo: number; total: number; currency: string; channel?: string | null } | null>(null);

  // the next time the cart has something in it, show it instead of the last confirmation
  useEffect(() => {
    if (!open) return;
    setOrderError(null);
    if (cart.items.length) setSent(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Turn cart ids into lines; anything no longer sold is dropped
  const lines: Line[] = useMemo(
    () =>
      cart.items.flatMap<Line>((i) => {
        if (i.kind === 'product') {
          const p = data.products.find((x) => x.id === i.id);
          return p ? [{ kind: 'product', id: p.id, soldOut: p.soldOut, name: p.name, image: p.image, period: p.period, price: p.price, final: p.salePrice ?? p.price, note: p.salePrice !== null ? { en: `${p.salePercent}% off`, ar: `خصم ${p.salePercent}%` } : undefined }] : [];
        }
        const b = data.bundles.find((x) => x.id === i.id);
        return b ? [{ kind: 'bundle', id: b.id, soldOut: b.soldOut, name: b.name, image: b.image, price: b.price, final: b.finalPrice, note: { en: `Bundle · ${b.items.length} items`, ar: `باقة · ${b.items.length} منتجات` } }] : [];
      }),
    [cart.items, data]
  );

  // Clean up items that disappeared from the store
  useEffect(() => {
    if (!cart.ready) return;
    for (const i of cart.items) if (!lines.some((l) => l.kind === i.kind && l.id === i.id)) cart.remove(i.kind, i.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, cart.ready]);

  // Close on Escape, lock page scroll while open
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  const hasSoldOut = lines.some((l) => l.soldOut);
  const itemsTotal = lines.reduce((s, l) => s + l.final, 0);
  const total = Math.max(0, itemsTotal - (coupon?.discount ?? 0));
  const saved = lines.reduce((s, l) => s + (l.price - l.final), 0);

  async function checkCoupon(code: string, quiet = false) {
    if (!code.trim()) return;
    if (auth === 'unauthenticated') return setCouponError(isAr ? 'سجّل الدخول بالديسكورد لاستخدام الكوبون.' : 'Sign in with Discord to use a coupon.');
    setCouponBusy(true);
    if (!quiet) setCouponError(null);
    const r = await fetch('/api/store/coupon', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, items: lines.map(({ kind, id }) => ({ kind, id })) }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setCouponBusy(false);
    if (r?.ok) {
      setCoupon({ code: j.code, discount: j.discount });
      setCouponError(null);
    } else {
      setCoupon(null);
      setCouponError(j.error || (isAr ? 'تعذر التحقق من الكوبون.' : 'Could not check the coupon.'));
    }
  }

  // cart changed → the discount may change (percent, minimum order): check again
  const cartKey = lines.map((l) => l.kind + l.id).join();
  useEffect(() => {
    if (coupon && lines.length) checkCoupon(coupon.code, true);
    if (!lines.length) setCoupon(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey]);

  /** Saves the order and posts it in Discord. Prices are calculated again on the server. */
  async function sendOrder() {
    setBusy(true);
    setOrderError(null);
    const r = await fetch('/api/store/order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: lines.map(({ kind, id }) => ({ kind, id })), note, coupon: coupon?.code }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok && j.coupon) {
      // the coupon stopped working (used up, expired…): remove it and let the player decide
      setCoupon(null);
      setCouponOpen(true);
      return setCouponError(j.error);
    }
    if (r?.ok || r?.status === 409) router.refresh(); // show what's left now
    if (!r?.ok) return setOrderError(j.error || (isAr ? 'حدث خطأ، حاول مرة أخرى.' : 'Something went wrong, please try again.'));
    setSent(j);
    setNote('');
    setCoupon(null);
    setCouponInput('');
    setCouponOpen(false);
    cart.clear();
  }

  async function checkout() {
    setBusy(true);
    const r = await fetch('/api/store/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: lines.map(({ kind, id }) => ({ kind, id })) }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (r?.ok && j.url) {
      window.location.href = j.url; // Tebex sign-in / payment page
      return;
    }
    setBusy(false);
    onError(j.error || (isAr ? 'حدث خطأ، حاول مرة أخرى.' : 'Something went wrong, please try again.'));
  }

  return (
    <BodyPortal>
    <AnimatePresence>
      {open && (
        <>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} className="fixed inset-0 z-[90] bg-ink/70 backdrop-blur-sm" />
          <motion.aside
            role="dialog"
            aria-modal
            aria-label={isAr ? 'السلة' : 'Cart'}
            initial={{ x: isAr ? '-100%' : '100%' }}
            animate={{ x: 0 }}
            exit={{ x: isAr ? '-100%' : '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 38 }}
            className="fixed inset-y-0 end-0 z-[95] flex w-full max-w-md flex-col border-s border-white/10 bg-surface shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-white/[0.06] p-5">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <ShoppingCart className="h-5 w-5 text-brand" /> {isAr ? 'السلة' : 'Your cart'}
                <span className="text-sm font-medium text-white/40">({lines.length})</span>
              </h2>
              <button onClick={onClose} className="btn btn-ghost h-9 w-9 p-0" aria-label={isAr ? 'إغلاق' : 'Close'}><X className="h-5 w-5" /></button>
            </header>

            {sent ? (
              <div className="grid flex-1 place-items-center overflow-y-auto p-8 text-center" role="status">
                <div>
                  <CheckCircle2 className="mx-auto h-16 w-16 text-brand" />
                  <h3 className="mt-5 text-2xl font-extrabold">{isAr ? 'تم إرسال طلبك!' : 'Order sent!'}</h3>
                  <p className="mt-2 text-lg font-bold text-brand" dir="ltr">#{sent.orderNo} · {money(sent.total, sent.currency)}</p>
                  <p className="mx-auto mt-3 max-w-xs text-sm text-white/65">
                    {sent.channel
                      ? isAr ? 'فتحنا لك قناة خاصة بطلبك في الديسكورد، سترد الإدارة هناك لإكمال الدفع والتسليم.' : 'A private channel for your order is open on our Discord. Staff will reply there to arrange payment and delivery.'
                      : isAr ? 'ستتواصل معك الإدارة في الديسكورد لإكمال الدفع والتسليم. احتفظ برقم الطلب.' : 'Staff will contact you on Discord to arrange payment and delivery. Keep your order number.'}
                  </p>
                  <div className="mt-6 flex flex-wrap justify-center gap-2">
                    <a href={sent.channel || BRAND.discord} target="_blank" rel="noreferrer" className={sent.channel ? 'btn btn-primary' : 'btn btn-outline'}><SiDiscord className="h-4 w-4" /> {sent.channel ? (isAr ? 'فتح قناة الطلب' : 'Open order channel') : isAr ? 'فتح الديسكورد' : 'Open Discord'}</a>
                    <button onClick={onClose} className="btn btn-ghost">{isAr ? 'متابعة التصفح' : 'Keep browsing'}</button>
                  </div>
                </div>
              </div>
            ) : lines.length === 0 ? (
              <div className="grid flex-1 place-items-center p-8 text-center text-white/50">
                <div><ShoppingCart className="mx-auto mb-3 h-10 w-10 text-white/20" />{isAr ? 'السلة فارغة.' : 'Your cart is empty.'}</div>
              </div>
            ) : (
              <ul className="flex-1 divide-y divide-white/[0.06] overflow-y-auto">
                {lines.map((l) => (
                  <li key={l.kind + l.id} className="flex items-center gap-3 p-4">
                    <div className="relative grid h-14 w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-ink">
                      {l.image ? <Image src={l.image} alt="" fill sizes="80px" unoptimized={l.image.startsWith('http')} className="object-cover" /> : l.kind === 'bundle' ? <Package className="h-6 w-6 text-brand/50" /> : <ShoppingCart className="h-5 w-5 text-brand/40" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{tr(l.name)}</p>
                      {l.soldOut && <p className="text-xs font-bold text-red-300">{isAr ? 'نفدت الكمية' : 'Sold out'}</p>}
                      {l.note && <p className="text-xs text-brand/80">{tr(l.note)}</p>}
                      <p className="mt-0.5 text-sm" dir="ltr">
                        {l.final < l.price && <span className="me-1.5 text-white/40 line-through">{money(l.price, data.currency)}</span>}
                        <span className="font-bold">{money(l.final, data.currency)}</span>
                        {orders && <span className="text-xs text-white/45" dir="auto">{periodText(l.period, isAr)}</span>}
                      </p>
                    </div>
                    <button onClick={() => cart.remove(l.kind, l.id)} className="btn btn-ghost h-9 w-9 p-0 text-white/50 hover:text-red-300" title={isAr ? 'إزالة' : 'Remove'}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {!sent && lines.length > 0 && (
              <footer className="space-y-3 border-t border-white/[0.06] p-5">
                {saved > 0.009 && (
                  <div className="flex justify-between text-sm text-brand">
                    <span>{isAr ? 'وفّرت' : 'You save'}</span>
                    <span dir="ltr">−{money(saved, data.currency)}</span>
                  </div>
                )}
                {orders && (
                  coupon ? (
                    <div className="flex items-center justify-between rounded-xl border border-brand/25 bg-brand/[0.07] px-3 py-2 text-sm">
                      <span className="flex items-center gap-2">
                        <TicketPercent className="h-4 w-4 text-brand" />
                        <b className="font-mono" dir="ltr">{coupon.code}</b>
                        <button onClick={() => { setCoupon(null); setCouponError(null); }} className="text-white/40 hover:text-red-300" aria-label={isAr ? 'إزالة الكوبون' : 'Remove coupon'}><X className="h-3.5 w-3.5" /></button>
                      </span>
                      <span className="font-semibold text-brand" dir="ltr">−{money(coupon.discount, data.currency)}</span>
                    </div>
                  ) : couponOpen ? (
                    <div>
                      <form onSubmit={(e) => { e.preventDefault(); checkCoupon(couponInput); }} className="flex gap-2">
                        <input
                          autoFocus
                          value={couponInput}
                          onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                          maxLength={32}
                          dir="ltr"
                          aria-label={isAr ? 'رمز الكوبون' : 'Coupon code'}
                          placeholder={isAr ? 'رمز الكوبون' : 'Coupon code'}
                          className="field mt-0 flex-1 py-2 font-mono text-sm uppercase"
                        />
                        <button type="submit" disabled={couponBusy || !couponInput.trim()} className="btn btn-outline shrink-0">
                          {couponBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : isAr ? 'تطبيق' : 'Apply'}
                        </button>
                      </form>
                      {couponError && <p role="alert" className="mt-1.5 text-xs text-red-300">{couponError}</p>}
                    </div>
                  ) : (
                    <button onClick={() => setCouponOpen(true)} className="flex items-center gap-1.5 text-sm text-brand hover:underline">
                      <TicketPercent className="h-4 w-4" /> {isAr ? 'لديك كوبون خصم؟' : 'Have a coupon code?'}
                    </button>
                  )
                )}
                <div className="flex items-end justify-between">
                  <span className="text-white/70">{isAr ? 'المجموع' : 'Total'}</span>
                  <span className="text-2xl font-extrabold text-brand" dir="ltr">{money(total, data.currency)}</span>
                </div>
                {orders ? (
                  <>
                    <label className="block text-sm text-white/70">
                      {isAr ? 'ملاحظة (اختياري)' : 'Note (optional)'}
                      <textarea
                        rows={2}
                        maxLength={500}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="field resize-none text-sm"
                        placeholder={isAr ? 'مثال: نوع السيارة، نص اللوحة، اسم شخصيتك' : 'e.g. car model, plate text, your character name'}
                      />
                    </label>
                    {hasSoldOut && !orderError && <p role="alert" className="text-sm text-red-300">{isAr ? 'أزل المنتجات التي نفدت كميتها للمتابعة.' : 'Remove the sold out items to continue.'}</p>}
                    {orderError && <p role="alert" className="rounded-xl border border-red-400/30 bg-red-400/10 px-3 py-2 text-sm text-red-300">{orderError}</p>}
                    {auth === 'unauthenticated' ? (
                      <button onClick={() => signIn('discord', { callbackUrl: '/vipshop' })} className="btn btn-primary h-12 w-full text-base">
                        <SiDiscord className="h-5 w-5" /> {isAr ? 'سجّل الدخول بالديسكورد لإرسال الطلب' : 'Sign in with Discord to order'}
                      </button>
                    ) : (
                      <button onClick={sendOrder} disabled={busy || hasSoldOut || auth === 'loading'} className="btn btn-primary h-12 w-full text-base">
                        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-4 w-4 rtl:-scale-x-100" />} {isAr ? 'إرسال الطلب' : 'Send order'}
                      </button>
                    )}
                    <p className="text-center text-xs text-white/40">{isAr ? 'لا يتم خصم أي مبلغ الآن.' : 'Nothing is charged now.'}</p>
                  </>
                ) : (
                  <>
                {/* What happens next */}
                <ol className="space-y-1.5 rounded-xl border border-white/[0.06] bg-ink/40 p-3 text-xs text-white/60">
                  {[
                    { en: 'Log in with your FiveM (cfx.re) account — so the items go to your character', ar: 'سجّل الدخول بحساب FiveM (cfx.re) — لتصل المشتريات لشخصيتك' },
                    { en: 'Pay securely on Tebex (final price with any taxes shown there)', ar: 'ادفع بأمان عبر Tebex (السعر النهائي مع الضرائب يظهر هناك)' },
                    { en: 'Items arrive in game + your Discord role is added automatically', ar: 'تصلك المشتريات داخل اللعبة وتُضاف رتبة الديسكورد تلقائيًا' },
                  ].map((st, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand/15 text-[10px] font-bold text-brand">{i + 1}</span>
                      {isAr ? st.ar : st.en}
                    </li>
                  ))}
                </ol>
                <button onClick={checkout} disabled={busy || hasSoldOut} className="btn btn-primary h-12 w-full text-base">
                  {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Lock className="h-4 w-4" />}
                  {isAr ? 'تسجيل الدخول بـ FiveM والدفع' : 'Log in with FiveM & pay'}
                </button>
                  </>
                )}
                <button onClick={() => cart.clear()} disabled={busy} className="w-full text-center text-xs text-white/40 hover:text-red-300">
                  {isAr ? 'إفراغ السلة' : 'Empty cart'}
                </button>
                {!orders && (
                  <p className="flex items-center justify-center gap-1.5 text-[11px] text-white/35">
                    <ShieldCheck className="h-3.5 w-3.5 text-brand" /> {isAr ? 'دفع آمن عبر Tebex' : 'Secure payment by Tebex'}
                  </p>
                )}
              </footer>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
    </BodyPortal>
  );
}
