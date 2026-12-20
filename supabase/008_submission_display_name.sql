-- Glory RP — keep the player's Discord display name next to their username.
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste → Run. Safe to run again.
-- discord_name = username (e.g. ahmad_77), display_name = the name shown on Discord (e.g. Ahmad).
-- Older applications are filled in automatically when staff open the dashboard.

alter table public.submissions add column if not exists display_name text;

notify pgrst, 'reload schema';
