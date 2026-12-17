import { NextResponse } from 'next/server';
import { requireVipAdmin, dbError } from '@/lib/server/guard';
import { adminSnapshot } from '@/lib/server/storeAdmin';
import { cleanSettings, getStoreSettings } from '@/lib/server/storeSettings';
import { tebexConfigured } from '@/lib/server/tebex';

export const dynamic = 'force-dynamic';

/** PUT { mode?: 'orders' | 'tebex', currency? } */
export async function PUT(req: Request) {
  const g = await requireVipAdmin();
  if (g.error) return g.error;
  const body = await req.json().catch(() => ({}));
  const value = cleanSettings({ ...(await getStoreSettings()), ...body });
  if (value.mode === 'tebex' && !tebexConfigured())
    return NextResponse.json({ error: 'Connect Tebex first (TEBEX_PUBLIC_TOKEN is missing).' }, { status: 400 });
  const { error } = await g.client
    .from('site_settings')
    .upsert({ key: 'store', value, updated_by: g.who, updated_at: new Date().toISOString() });
  if (error) return dbError(error.message);
  return adminSnapshot();
}
