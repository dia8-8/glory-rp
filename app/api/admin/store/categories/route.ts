import { NextResponse } from 'next/server';
import { requireVipAdmin, dbError } from '@/lib/server/guard';
import { adminSnapshot } from '@/lib/server/storeAdmin';
import { cleanCategories } from '@/lib/storeCategories';

export const dynamic = 'force-dynamic';

/** PUT { categories: [{ key?, en, ar, icon }], move?: { [removedKey]: keyToMoveItsProductsTo } }
 *  Saves the whole list in its order. Products of a removed category are moved (default: the first category). */
export async function PUT(req: Request) {
  const g = await requireVipAdmin();
  if (g.error) return g.error;
  const body = await req.json().catch(() => ({}));
  const c = cleanCategories(body.categories);
  if ('error' in c) return NextResponse.json({ error: c.error }, { status: 400 });
  const keys = new Set(c.list.map((x) => x.key));

  // products whose category is no longer in the list
  const { data: used, error: readErr } = await g.client.from('store_products').select('id, category');
  if (readErr) return dbError(readErr.message);
  const orphans = (used ?? []).filter((p: any) => !keys.has(p.category));
  const move: Record<string, string> = body.move && typeof body.move === 'object' ? body.move : {};
  for (const from of Array.from(new Set(orphans.map((p: any) => p.category as string)))) {
    const to = keys.has(move[from]) ? move[from] : c.list[0].key;
    const { error } = await g.client.from('store_products').update({ category: to }).eq('category', from);
    if (error) return dbError(error.message);
  }

  const { error } = await g.client
    .from('site_settings')
    .upsert({ key: 'store_categories', value: c.list, updated_by: g.who, updated_at: new Date().toISOString() });
  if (error) return dbError(error.message);
  return adminSnapshot();
}
