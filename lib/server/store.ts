// VIP store data — server only. Products, bundles and sales come from Supabase.
// Prices: "orders" mode uses the price set in the admin page (or the linked Tebex package's price if
// none is set); "tebex" mode always uses Tebex.
import { db } from './db';
import { getPackages, tebexConfigured, type TebexPackage } from './tebex';
import { getStoreCategories, getStoreSettings, type StoreMode } from './storeSettings';
import { DEFAULT_CATEGORIES, type StoreCategoryDef } from '@/lib/storeCategories';

type Bi = { en: string; ar: string };
/** key of a category made in the admin page (see lib/storeCategories.ts) */
export type StoreCategory = string;
export const PERIODS = ['once', 'month', 'season'] as const;
export type Period = (typeof PERIODS)[number];

export type ProductRow = {
  id: string; tebex_package_id: string; name_en: string; name_ar: string; desc_en: string; desc_ar: string;
  image: string | null; image_path: string | null; category: StoreCategory; badge_en: string; badge_ar: string;
  price?: number | null; period?: Period;
  stock?: number | null; sold_out?: boolean; // 009_store_stock.sql
  visible: boolean; position: number; created_at: string;
};
export type BundleRow = {
  id: string; name_en: string; name_ar: string; desc_en: string; desc_ar: string; image: string | null; image_path: string | null;
  product_ids: string[]; discount_percent: number; coupon_id: string | null; coupon_code: string | null;
  visible: boolean; position: number; created_at: string;
};
export type SaleRow = {
  id: string; name_en: string; name_ar: string; discount_percent: number; product_ids: string[];
  starts_at: string; ends_at: string | null; show_on_home: boolean; coupon_id: string | null; coupon_code: string | null; created_at: string;
};
export type StoreRows = { products: ProductRow[]; bundles: BundleRow[]; sales: SaleRow[] };

/** What the public store page receives (no coupon codes). */
export type PublicProduct = {
  id: string; name: Bi; desc: Bi; image: string | null; category: StoreCategory; badge: Bi; period: Period;
  price: number; salePrice: number | null; salePercent: number; saleEnds: string | null;
  soldOut: boolean; left: number | null; // left: null = no limit
};
export type PublicBundle = {
  id: string; name: Bi; desc: Bi; image: string | null; items: { id: string; name: Bi }[];
  price: number; finalPrice: number; discountPercent: number; soldOut: boolean; left: number | null;
};
export type PublicSale = { id: string; name: Bi; percent: number; endsAt: string | null; productIds: string[] };
export type LiveStorefront = { mode: StoreMode; currency: string; categories: StoreCategoryDef[]; products: PublicProduct[]; bundles: PublicBundle[]; sales: PublicSale[] };
export type Storefront = { mode: 'legacy' } /* nothing to sell yet → old static shop */ | LiveStorefront;

/** Sold out = switched on by an admin, or none left. */
export const isSoldOut = (r: Pick<ProductRow, 'stock' | 'sold_out'>) => !!r.sold_out || (typeof r.stock === 'number' && r.stock <= 0);

export const round = (n: number) => Math.round(n * 100) / 100;

export async function loadStoreRows() {
  const client = db();
  if (!client) return null;
  const [p, b, s] = await Promise.all([
    client.from('store_products').select('*').order('position').order('created_at'),
    client.from('store_bundles').select('*').order('position').order('created_at'),
    client.from('store_sales').select('*').order('created_at', { ascending: false }),
  ]);
  if (p.error || b.error || s.error) return { error: (p.error || b.error || s.error)!.message };
  return { products: p.data as ProductRow[], bundles: b.data as BundleRow[], sales: s.data as SaleRow[] };
}

export function isSaleActive(s: Pick<SaleRow, 'starts_at' | 'ends_at'>, now = Date.now()) {
  return new Date(s.starts_at).getTime() <= now && (!s.ends_at || new Date(s.ends_at).getTime() > now);
}

/** Best active sale for each product id. */
export function saleByProduct(sales: SaleRow[]) {
  const map = new Map<string, SaleRow>();
  for (const s of sales.filter((x) => isSaleActive(x))) {
    for (const pid of s.product_ids) {
      const cur = map.get(pid);
      if (!cur || s.discount_percent > cur.discount_percent) map.set(pid, s);
    }
  }
  return map;
}

/** Turns the saved rows into what the store shows. Products without a price are left out. */
export function buildStorefront(rows: StoreRows, mode: StoreMode, currency: string, packages: TebexPackage[], categories: StoreCategoryDef[] = DEFAULT_CATEGORIES): LiveStorefront {
  const known = new Set(categories.map((c) => c.key));
  const pkg = new Map(packages.map((p) => [String(p.id), p]));
  const tebexPrice = (r: ProductRow) => (r.tebex_package_id ? pkg.get(String(r.tebex_package_id))?.total_price : undefined);
  const priceOf = (r: ProductRow): number | undefined =>
    mode === 'tebex' ? tebexPrice(r) : r.price !== null && r.price !== undefined ? Number(r.price) : tebexPrice(r);

  // In Tebex mode a discount only exists if it has a Tebex coupon; never show one Tebex won't apply
  const usableSales = mode === 'tebex' ? rows.sales.filter((s) => s.coupon_code) : rows.sales;
  const sales = saleByProduct(usableSales);

  const products: PublicProduct[] = rows.products.flatMap((r) => {
    const raw = priceOf(r);
    if (!r.visible || raw === undefined) return [];
    const price = round(raw);
    const sale = sales.get(r.id);
    return [{
      id: r.id,
      name: { en: r.name_en, ar: r.name_ar },
      desc: { en: r.desc_en, ar: r.desc_ar },
      image: r.image,
      category: known.has(r.category) ? r.category : categories[0].key, // category was deleted → first tab
      badge: { en: r.badge_en, ar: r.badge_ar },
      period: r.period ?? 'once',
      price,
      salePercent: sale?.discount_percent ?? 0,
      salePrice: sale ? round(price * (1 - sale.discount_percent / 100)) : null,
      saleEnds: sale?.ends_at ?? null,
      soldOut: isSoldOut(r),
      left: r.stock ?? null,
    }];
  });

  const byId = new Map(products.map((p) => [p.id, p]));
  const bundles: PublicBundle[] = rows.bundles
    .filter((b) => b.visible && b.product_ids.length > 0 && b.product_ids.every((id) => byId.has(id)))
    .map((b) => {
      const items = b.product_ids.map((id) => byId.get(id)!);
      const price = round(items.reduce((sum, p) => sum + p.price, 0));
      const limits = items.flatMap((p) => (p.left === null ? [] : [p.left]));
      const percent = mode === 'tebex' && !b.coupon_code ? 0 : b.discount_percent;
      return {
        id: b.id,
        name: { en: b.name_en, ar: b.name_ar },
        desc: { en: b.desc_en, ar: b.desc_ar },
        image: b.image,
        items: items.map((p) => ({ id: p.id, name: p.name })),
        price,
        discountPercent: percent,
        finalPrice: round(price * (1 - percent / 100)),
        soldOut: items.some((p) => p.soldOut),
        left: limits.length ? Math.min(...limits) : null,
      };
    });

  const publicSales: PublicSale[] = usableSales
    .filter((s) => isSaleActive(s) && s.product_ids.some((id) => byId.has(id)))
    .map((s) => ({ id: s.id, name: { en: s.name_en, ar: s.name_ar }, percent: s.discount_percent, endsAt: s.ends_at, productIds: s.product_ids }));

  return { mode, currency, categories, products, bundles, sales: publicSales };
}

async function loadStorefront(): Promise<{ storefront: Storefront; rows: StoreRows | null }> {
  const legacy = { storefront: { mode: 'legacy' } as Storefront, rows: null };
  const [settings, rows, categories] = await Promise.all([getStoreSettings(), loadStoreRows(), getStoreCategories()]);
  if (!rows || 'error' in rows || rows.products.length === 0) return legacy;
  const data = rows as StoreRows;

  // Tebex is only needed in Tebex mode, or for linked products that have no own price yet
  const needsTebex = settings.mode === 'tebex' || data.products.some((p) => (p.price === null || p.price === undefined) && p.tebex_package_id);
  let packages: TebexPackage[] = [];
  if (needsTebex && tebexConfigured()) {
    try {
      packages = await getPackages();
    } catch (e) {
      console.error('[store] Tebex packages failed:', (e as Error).message);
    }
  }
  const currency = settings.mode === 'tebex' ? packages[0]?.currency ?? settings.currency : settings.currency;
  const storefront = buildStorefront(data, settings.mode, currency, packages, categories);
  return storefront.products.length ? { storefront, rows: data } : legacy;
}

export async function getStorefront(): Promise<Storefront> {
  return (await loadStorefront()).storefront;
}

/** Active sales marked "show on home", with their products — for the home page banner. */
export async function getHomeSales() {
  const { storefront: sf, rows } = await loadStorefront();
  if (sf.mode === 'legacy' || !rows) return null;
  const homeIds = new Set(rows.sales.filter((s) => s.show_on_home).map((s) => s.id));
  const sales = sf.sales.filter((s) => homeIds.has(s.id));
  if (!sales.length) return null;
  // don't advertise what can't be bought
  const available = new Map(sf.products.filter((p) => p.salePrice !== null && !p.soldOut).map((p) => [p.id, p]));
  const open = sales.filter((s) => s.productIds.some((id) => available.has(id)));
  if (!open.length) return null;
  const ids = new Set(open.flatMap((s) => s.productIds));
  return { currency: sf.currency, sales: open, products: Array.from(available.values()).filter((p) => ids.has(p.id)) };
}
