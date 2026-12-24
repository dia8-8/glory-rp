// Current Discord names and pictures for submissions. A saved picture link stops working once the
// player changes their picture, so the dashboard asks for fresh ones.
import type { SupabaseClient } from '@supabase/supabase-js';
import { TABLE, type Submission } from './db';
import { getProfile, type Profile } from './discord';

export const MAX_PROFILES = 20; // per request; the dashboard sends longer lists in parts
const PARALLEL = 5;

/** True when the display_name column (008_submission_display_name.sql) hasn't been added yet. */
export const noDisplayColumn = (e?: { code?: string; message: string } | null) =>
  !!e && (e.code === '42703' || e.code === 'PGRST204') && e.message.includes('display_name');

/** Looks up each player on Discord and updates their saved rows if something changed. Players Discord didn't return are left out. */
export async function refreshProfiles(client: SupabaseClient, rows: Submission[]): Promise<Record<string, Profile>> {
  const ids = Array.from(new Set(rows.map((r) => r.discord_id))).slice(0, MAX_PROFILES);
  const out: Record<string, Profile> = {};

  for (let i = 0; i < ids.length; i += PARALLEL) {
    const ok = await Promise.all(
      ids.slice(i, i + PARALLEL).map(async (id) => {
        const p = await getProfile(id);
        if (!p) return false;
        out[id] = p;
        const mine = rows.filter((r) => r.discord_id === id);
        const hasColumn = mine[0].display_name !== undefined; // 008 SQL has been run
        if (mine.some((r) => r.avatar !== p.avatar || r.discord_name !== p.discord_name || (hasColumn && r.display_name !== p.display_name))) {
          const { display_name, ...rest } = p;
          const { error } = await client.from(TABLE).update(hasColumn ? { ...rest, display_name } : rest).eq('discord_id', id);
          if (error) console.error('[submissions] saving profile failed:', error.message);
        }
        return true;
      })
    );
    if (!ok.some(Boolean)) break; // Discord is unreachable or rate limiting us
  }
  return out;
}
