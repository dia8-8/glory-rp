import { NextResponse } from 'next/server';
import { requireVipAdmin, dbError } from '@/lib/server/guard';
import { adminSnapshot, readRequest, removeImage, txt, uploadImage } from '@/lib/server/storeAdmin';
import { PERIODS } from '@/lib/server/store';
import { getStoreCategories, getStoreSettings, type StoreMode } from '@/lib/server/storeSettings';

export const dynamic = 'force-dynamic';

function clean(d: Record<string, any>, mode: StoreMode, categories: string[]) {
  const hasPrice = d.price !== null && d.price !== undefined && String(d.price).trim() !== '';
  const price = hasPrice ? Math.round(Number(d.price) * 100) / 100 : null;
  // Stock is only touched when it's sent: orders count it down while the editor is open
  const stock: { stock?: number | null; sold_out?: boolean } = {};
  if ('stock' in d) {
    const empty = d.stock === null || String(d.stock).trim() === '';
    const n = empty ? null : Number(d.stock);
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 1_000_000)) return { error: 'The remaining number must be 0 or more (or empty for no limit).' };
    stock.stock = n;
  }
  if (typeof d.sold_out === 'boolean') stock.sold_out = d.sold_out;
  const row = {
    ...stock,
    price,
    period: PERIODS.includes(d.period) ? d.period : 'once',
    tebex_package_id: String(d.tebex_package_id ?? '').replace(/\D/g, ''),
    name_en: txt(d.name_en, 120),
    name_ar: txt(d.name_ar, 120),
    desc_en: txt(d.desc_en, 1000),
    desc_ar: txt(d.desc_ar, 1000),
    category: categories.includes(d.category) ? d.category : categories[0],
    badge_en: txt(d.badge_en, 30),
    badge_ar: txt(d.badge_ar, 30),
    visible: d.visible !== false,
  };
  if (!row.name_en || !row.name_ar) return { error: 'Write the product name in English and Arabic.' };
  if (price !== null && (!Number.isFinite(price) || price < 0 || price > 1_000_000)) return { error: 'Check the price.' };
  if (mode === 'tebex' && !row.tebex_package_id) return { error: 'Choose the Tebex package this product sells.' };
  if (mode === 'orders' && price === null && !row.tebex_package_id) return { error: 'Enter a price.' };
  return { row };
}

/** Create a product (multipart: data JSON + optional image) */
export async function POST(req: Request) {
  const g = await requireVipAdmin();
  if (g.error) return g.error;
  const { data, image } = await readRequest(req);
  const [settings, cats] = await Promise.all([getStoreSettings(), getStoreCategories()]);
  const c = clean(data, settings.mode, cats.map((x) => x.key));
  if ('error' in c) return NextResponse.json({ error: c.error }, { status: 400 });

  const { data: last } = await g.client.from('store_products').select('position').order('position', { ascending: false }).limit(1);
  let pic: { src: string; path: string | null } = { src: txt(data.image, 500), path: null };
  if (image) {
    const up = await uploadImage(g.client, image);
    if ('error' in up) return NextResponse.json({ error: up.error }, { status: 400 });
    pic = up;
  }
  const { error } = await g.client
    .from('store_products')
    .insert({ ...c.row, image: pic.src || null, image_path: pic.path, position: (last?.[0]?.position ?? -1) + 1 });
  if (error) {
    await removeImage(g.client, pic.path);
    return dbError(error.message);
  }
  return adminSnapshot();
}

/** Edit a product ({ id, ...fields } + optional new image), or reorder with { order: [ids] } */
export async function PATCH(req: Request) {
  const g = await requireVipAdmin();
  if (g.error) return g.error;
  const { data, image } = await readRequest(req);

  if (Array.isArray(data.order)) {
    const ids = data.order.filter((x: unknown) => typeof x === 'string').slice(0, 300);
    const res = await Promise.all(ids.map((id: string, i: number) => g.client.from('store_products').update({ position: i }).eq('id', id)));
    const bad = res.find((r) => r.error);
    if (bad?.error) return dbError(bad.error.message);
    return adminSnapshot();
  }

  if (typeof data.id !== 'string') return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  const [settings, cats] = await Promise.all([getStoreSettings(), getStoreCategories()]);
  const c = clean(data, settings.mode, cats.map((x) => x.key));
  if ('error' in c) return NextResponse.json({ error: c.error }, { status: 400 });

  const { data: cur } = await g.client.from('store_products').select('image_path').eq('id', data.id).maybeSingle();
  const update: Record<string, unknown> = { ...c.row };
  if (image) {
    const up = await uploadImage(g.client, image);
    if ('error' in up) return NextResponse.json({ error: up.error }, { status: 400 });
    update.image = up.src;
    update.image_path = up.path;
  } else if (data.removeImage) {
    update.image = null;
    update.image_path = null;
  }
  const { error } = await g.client.from('store_products').update(update).eq('id', data.id);
  if (error) return dbError(error.message);
  if ((image || data.removeImage) && cur?.image_path) await removeImage(g.client, cur.image_path);
  return adminSnapshot();
}

/** ?id=… → removes the product from the website (the Tebex package is not touched) */
export async function DELETE(req: Request) {
  const g = await requireVipAdmin();
  if (g.error) return g.error;
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

  // Bundles/sales that include it would break, so block and say which
  const [{ data: bundles }, { data: sales }] = await Promise.all([
    g.client.from('store_bundles').select('name_en').contains('product_ids', [id]),
    g.client.from('store_sales').select('name_en').contains('product_ids', [id]),
  ]);
  const usedBy = [...(bundles ?? []).map((b: any) => `bundle “${b.name_en}”`), ...(sales ?? []).map((s: any) => `sale “${s.name_en}”`)];
  if (usedBy.length) return NextResponse.json({ error: `Remove it from ${usedBy.join(', ')} first.` }, { status: 409 });

  const { data: cur } = await g.client.from('store_products').select('image_path').eq('id', id).maybeSingle();
  const { error } = await g.client.from('store_products').delete().eq('id', id);
  if (error) return dbError(error.message);
  await removeImage(g.client, cur?.image_path);
  return adminSnapshot();
}
