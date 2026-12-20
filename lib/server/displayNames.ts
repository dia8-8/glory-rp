// Discord display names ("Ahmad") for submissions, which store the username ("ahmad_77").
import type { SupabaseClient } from '@supabase/supabase-js';
import { TABLE, type Submission } from './db';
import { getDisplayName } from './discord';

const MAX_LOOKUPS = 20; // per page load, so a long list of old rows doesn't hit Discord's rate limit
const PARALLEL = 5;
const TTL = 10 * 60_000;
const cache = new Map<string, { name: string; at: number }>();

/** True when the display_name column (008_submission_display_name.sql) hasn't been added yet. */
export const noDisplayColumn = (e?: { code?: string; message: string } | null) =>
  !!e && (e.code === '42703' || e.code === 'PGRST204') && e.message.includes('display_name');

/** Fills display_name on rows that don't have one (newest first) and saves it for next time. */
export async function fillDisplayNames(client: SupabaseClient, rows: Submission[]): Promise<Submission[]> {
  const now = Date.now();
  const found = new Map<string, string>();
  const todo: Submission[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.display_name || seen.has(r.discord_id)) continue;
    seen.add(r.discord_id);
    const hit = cache.get(r.discord_id);
    if (hit && now - hit.at < TTL) found.set(r.discord_id, hit.name);
    else if (todo.length < MAX_LOOKUPS) todo.push(r);
  }

  for (let i = 0; i < todo.length; i += PARALLEL) {
    const names = await Promise.all(
      todo.slice(i, i + PARALLEL).map(async (r) => {
        const name = await getDisplayName(r.discord_id);
        if (!name) return false;
        found.set(r.discord_id, name);
        cache.set(r.discord_id, { name, at: now });
        // `undefined` means the column doesn't exist yet, so there is nowhere to save it
        if (r.display_name !== undefined) {
          const { error } = await client.from(TABLE).update({ display_name: name }).eq('discord_id', r.discord_id).is('display_name', null);
          if (error) console.error('[submissions] saving display name failed:', error.message);
        }
        return true;
      })
    );
    if (!names.some(Boolean)) break; // Discord is unreachable or rate limiting us
  }

  return rows.map((r) => (r.display_name ? r : { ...r, display_name: found.get(r.discord_id) ?? null }));
}
