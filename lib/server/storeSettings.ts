// How the VIP store takes purchases. Saved in site_settings under the key 'store'. Server only.
//   orders → own prices, the cart sends an order (saved + posted in Discord)  ← default
//   tebex  → Tebex prices and Tebex checkout
import { db } from './db';
import { DEFAULT_CATEGORIES, readCategories, type StoreCategoryDef } from '@/lib/storeCategories';

export type StoreMode = 'orders' | 'tebex';
export const STORE_CURRENCIES = ['USD', 'EUR', 'GBP', 'SAR', 'AED'];
export type StoreSettings = { mode: StoreMode; currency: string };

const DEFAULTS: StoreSettings = { mode: 'orders', currency: 'USD' };

export function cleanSettings(v: any): StoreSettings {
  return {
    mode: v?.mode === 'tebex' ? 'tebex' : 'orders',
    currency: STORE_CURRENCIES.includes(v?.currency) ? v.currency : DEFAULTS.currency,
  };
}

/** Store tabs, in order (the 4 original ones until the admin changes them). */
export async function getStoreCategories(): Promise<StoreCategoryDef[]> {
  const client = db();
  if (!client) return DEFAULT_CATEGORIES;
  const { data, error } = await client.from('site_settings').select('value').eq('key', 'store_categories').maybeSingle();
  return error || !data ? DEFAULT_CATEGORIES : readCategories(data.value);
}

export async function getStoreSettings(): Promise<StoreSettings> {
  const client = db();
  if (!client) return DEFAULTS;
  const { data, error } = await client.from('site_settings').select('value').eq('key', 'store').maybeSingle();
  return error || !data ? DEFAULTS : cleanSettings(data.value);
}
