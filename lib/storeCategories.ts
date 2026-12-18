// VIP store categories (tabs). Editable in the admin page; saved in site_settings under 'store_categories'.
// Shared by the server and the browser — no server-only imports here.

export type StoreCategoryDef = { key: string; en: string; ar: string; icon: string };

/** Icon names the admin can pick (drawn by components/store/categoryIcons.tsx). */
export const CATEGORY_ICONS = [
  'store', 'car', 'home', 'user', 'crown', 'star', 'gift', 'gem', 'shirt', 'shield',
  'zap', 'key', 'briefcase', 'plane', 'bike', 'sparkles', 'gamepad', 'heart', 'skull', 'phone',
] as const;

export const DEFAULT_CATEGORIES: StoreCategoryDef[] = [
  { key: 'business', en: 'Businesses', ar: 'المشاريع', icon: 'store' },
  { key: 'vehicle', en: 'Vehicles', ar: 'المركبات', icon: 'car' },
  { key: 'property', en: 'Property & Gangs', ar: 'العقارات والعصابات', icon: 'home' },
  { key: 'personal', en: 'Personal', ar: 'شخصي', icon: 'user' },
];
export const MAX_CATEGORIES = 30;
const RESERVED = new Set(['all', 'bundles', 'sale']); // used by the store's own tabs

/** "Gang Cars" → "gang-cars" (unique among `taken`) */
export function categoryKey(name: string, taken: Set<string>) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'category';
  let key = RESERVED.has(base) ? `${base}-1` : base;
  for (let i = 2; taken.has(key); i++) key = `${base}-${i}`;
  return key;
}

/** Validates a list from the admin page. New entries (no key yet) get one from their English name. */
export function cleanCategories(input: unknown): { list: StoreCategoryDef[] } | { error: string } {
  if (!Array.isArray(input) || input.length === 0) return { error: 'Keep at least one category.' };
  if (input.length > MAX_CATEGORIES) return { error: `Maximum ${MAX_CATEGORIES} categories.` };
  const s = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const taken = new Set<string>();
  // keep existing keys first so new ones never steal them
  for (const c of input) if (typeof c?.key === 'string' && /^[a-z0-9-]{1,30}$/.test(c.key)) taken.add(c.key);
  const seen = new Set<string>();
  const list: StoreCategoryDef[] = [];
  for (const c of input) {
    const en = s(c?.en, 40), ar = s(c?.ar, 40);
    if (!en || !ar) return { error: 'Write every category name in English and Arabic.' };
    let key = typeof c?.key === 'string' && /^[a-z0-9-]{1,30}$/.test(c.key) ? c.key : '';
    if (!key || seen.has(key)) {
      key = categoryKey(en, taken);
      taken.add(key);
    }
    seen.add(key);
    list.push({ key, en, ar, icon: (CATEGORY_ICONS as readonly string[]).includes(c?.icon) ? c.icon : 'store' });
  }
  return { list };
}

/** Saved value → list (falls back to the 4 original categories). */
export function readCategories(value: unknown): StoreCategoryDef[] {
  const r = cleanCategories(value);
  return 'list' in r ? r.list : DEFAULT_CATEGORIES;
}
