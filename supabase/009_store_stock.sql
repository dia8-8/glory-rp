-- Glory RP — VIP store: sold out switch + how many are left.
-- Run once in Supabase AFTER 006 and 007: SQL Editor → New query → paste → Run. Safe to run more than once.

-- stock: how many are left (empty = no limit) · sold_out: switched on by an admin, whatever the number is
alter table public.store_products add column if not exists stock    int check (stock is null or stock >= 0);
alter table public.store_products add column if not exists sold_out boolean not null default false;

-- product_ids: every product in the order (also the ones inside bundles)
-- stock_taken: the ones that were counted down, so a cancelled order gives back exactly those
alter table public.store_orders add column if not exists product_ids uuid[] not null default '{}';
alter table public.store_orders add column if not exists stock_taken uuid[] not null default '{}';

-- Counts stock together with the order itself, so two players can never both get the last one:
--   new order → takes 1 of each · cancelled → gives them back · cancelled order reopened → takes them again
create or replace function public.store_order_stock() returns trigger
language plpgsql set search_path = '' as $$
declare
  r record;
begin
  if tg_op = 'UPDATE' then
    if new.status = old.status or (new.status <> 'cancelled' and old.status <> 'cancelled') then
      return new;
    end if;
  end if;

  if new.status = 'cancelled' then
    if tg_op = 'UPDATE' then
      update public.store_products p
         set stock = p.stock + t.n
        from (select x.id, count(*)::int as n from unnest(old.stock_taken) as x(id) group by x.id) t
       where p.id = t.id and p.stock is not null;
    end if;
    new.stock_taken := '{}';
    return new;
  end if;

  new.stock_taken := '{}';
  for r in
    select p.id, p.stock, p.sold_out, t.n
      from public.store_products p
      join (select x.id, count(*)::int as n from unnest(new.product_ids) as x(id) group by x.id) t on t.id = p.id
     order by p.id
       for update of p
  loop
    -- staff may reopen an order for something switched to sold out, but never go below zero
    if (tg_op = 'INSERT' and r.sold_out) or r.stock < r.n then
      raise exception 'sold_out:%', r.id;
    end if;
    if r.stock is not null then
      update public.store_products set stock = stock - r.n where id = r.id;
      new.stock_taken := new.stock_taken || array_fill(r.id, array[r.n]);
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists store_order_stock on public.store_orders;
create trigger store_order_stock before insert or update of status on public.store_orders
  for each row execute function public.store_order_stock();

notify pgrst, 'reload schema';
