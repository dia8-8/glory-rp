-- Glory RP — VIP store: coupon codes + "claimed by" for orders.
-- Run once in Supabase AFTER 006_store_orders.sql:
-- SQL Editor → New query → paste → Run. Safe to run more than once.
-- (Custom categories need no table: they are saved in site_settings.)

create table if not exists public.store_coupons (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique check (code ~ '^[A-Z0-9_-]{3,32}$'),  -- saved in capitals
  kind         text not null default 'percent' check (kind in ('percent', 'fixed')),
  amount       numeric(10,2) not null check (amount > 0),             -- % or money off the order
  discord_ids  text[] not null default '{}',                           -- empty = any signed-in player
  member_names jsonb not null default '{}'::jsonb,                     -- { "discord id": "name" } for the admin list
  max_uses     integer check (max_uses is null or max_uses > 0),       -- empty = unlimited
  per_user     integer not null default 1 check (per_user > 0),
  min_total    numeric(10,2) not null default 0 check (min_total >= 0),
  ends_at      timestamptz,
  active       boolean not null default true,
  note         text not null default '',                               -- only staff see it
  created_by   text,
  created_at   timestamptz not null default now()
);
alter table public.store_coupons enable row level security;

alter table public.store_orders add column if not exists channel_id    text;  -- (also in 006, repeated in case 006 ran before it had it)
alter table public.store_orders add column if not exists coupon_code   text;
alter table public.store_orders add column if not exists discount      numeric(10,2) not null default 0;
alter table public.store_orders add column if not exists claimed_by    text;
alter table public.store_orders add column if not exists claimed_by_id text;
create index if not exists store_orders_coupon_idx on public.store_orders (coupon_code, discord_id) where coupon_code is not null;
