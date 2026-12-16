-- =====================================================================
-- JEP AMAS — daily-management redesign
-- Generated: 2026-12-15
--
-- Apply   : supabase db push   (or paste into the SQL editor)
-- Safe to re-run: yes — every statement is IF NOT EXISTS / OR REPLACE.
--
-- 1. crm_leads: what the customer is interested in + customer tags
--    (student / makeup customer / product buyer / room renter / VIP).
-- 2. service_bookings (makeup jobs): a real date/time, contact, deposit
--    and reminder status, and sync into calendar_events so makeup jobs
--    show on the calendar and day planner and the existing teacher
--    overlap constraint stops an MUA being double-booked.
-- 3. room_rentals: deposit.
-- 4. Stock: products + an in/out ledger (balance = sum of movements).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. crm_leads
-- ---------------------------------------------------------------------
alter table if exists public.crm_leads
  add column if not exists interested_in text[] not null default '{}',
  add column if not exists customer_tags text[] not null default '{}';

-- ---------------------------------------------------------------------
-- 2. service_bookings (makeup jobs)
-- ---------------------------------------------------------------------
alter table public.service_bookings
  add column if not exists booking_code    text,
  add column if not exists client_phone    text,
  add column if not exists starts_at       timestamptz,
  add column if not exists ends_at         timestamptz,
  add column if not exists deposit_amount  numeric(10,2) not null default 0,
  add column if not exists confirmed       boolean not null default false,
  add column if not exists reminder_sent_at timestamptz,
  add column if not exists notes           text;

alter table public.service_bookings
  drop constraint if exists service_bookings_time_order;
alter table public.service_bookings
  add constraint service_bookings_time_order
  check (starts_at is null or ends_at is null or ends_at > starts_at);

create index if not exists idx_service_bookings_starts_at on public.service_bookings(starts_at);

-- Only bookings with a time go on the calendar (older rows have none).
create or replace function public.sync_service_booking_to_calendar_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if TG_OP = 'DELETE' then
    delete from calendar_events where source_table = 'service_bookings' and source_id = old.id;
    return old;
  end if;

  if new.starts_at is null or new.ends_at is null then
    delete from calendar_events where source_table = 'service_bookings' and source_id = new.id;
    return new;
  end if;

  begin
    insert into calendar_events (
      event_type, source_table, source_id, title, starts_at, ends_at,
      teacher_id, venue_id, status, academy_id
    ) values (
      'external_service', 'service_bookings', new.id,
      coalesce(new.booking_code || ' ', '') || new.service_type || ': ' || new.client_name,
      new.starts_at, new.ends_at, new.staff_id, null, new.status, new.academy_id
    )
    on conflict (source_table, source_id) do update set
      title = excluded.title,
      starts_at = excluded.starts_at,
      ends_at = excluded.ends_at,
      teacher_id = excluded.teacher_id,
      status = excluded.status,
      academy_id = excluded.academy_id,
      updated_at = now();
  exception
    when exclusion_violation then
      raise exception 'Scheduling conflict: this MUA already has another booking at that time.'
        using errcode = '23P01';
  end;

  return new;
end;
$$;

drop trigger if exists trg_sync_service_booking_to_calendar_event on public.service_bookings;
create trigger trg_sync_service_booking_to_calendar_event
  after insert or update or delete on public.service_bookings
  for each row execute function public.sync_service_booking_to_calendar_event();

-- ---------------------------------------------------------------------
-- 3. room_rentals
-- ---------------------------------------------------------------------
alter table public.room_rentals
  add column if not exists deposit numeric;

-- ---------------------------------------------------------------------
-- 4. Stock
-- ---------------------------------------------------------------------
create table if not exists public.stock_products (
  id              uuid primary key default gen_random_uuid(),
  academy_id      uuid not null references public.academies(id),
  name            text not null,
  category        text not null default 'cosmetics'
                  check (category in ('cosmetics', 'documents', 'accessories', 'other')),
  unit            text,
  low_stock_level integer not null default 0,
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.stock_movements (
  id            uuid primary key default gen_random_uuid(),
  academy_id    uuid not null references public.academies(id),
  product_id    uuid not null references public.stock_products(id) on delete cascade,
  direction     text not null check (direction in ('in', 'out')),
  quantity      integer not null check (quantity > 0),
  moved_on      date not null default current_date,
  reference     text,          -- sale / bill / invoice number
  customer_name text,          -- who bought it, for stock out
  notes         text,
  created_by    uuid references public.users(id) on delete set null,
  created_at    timestamptz not null default now()
);

create index if not exists idx_stock_movements_product on public.stock_movements(product_id);
create index if not exists idx_stock_movements_moved_on on public.stock_movements(moved_on);

drop trigger if exists trg_stock_products_updated_at on public.stock_products;
create trigger trg_stock_products_updated_at
  before update on public.stock_products
  for each row execute function public.update_updated_at_column();

drop trigger if exists trg_set_academy_id on public.stock_products;
create trigger trg_set_academy_id
  before insert on public.stock_products
  for each row execute function public.set_academy_id_from_session();

drop trigger if exists trg_set_academy_id on public.stock_movements;
create trigger trg_set_academy_id
  before insert on public.stock_movements
  for each row execute function public.set_academy_id_from_session();

create or replace view public.stock_balances
with (security_invoker = true) as
select
  p.id as product_id,
  coalesce(sum(case when m.direction = 'in' then m.quantity else -m.quantity end), 0)::integer as balance
from public.stock_products p
left join public.stock_movements m on m.product_id = p.id
group by p.id;

alter table public.stock_products  enable row level security;
alter table public.stock_movements enable row level security;

drop policy if exists stock_products_select on public.stock_products;
create policy stock_products_select on public.stock_products
  for select using (
    public.in_my_academy(academy_id)
    and (public.is_backoffice_staff() or public.is_teaching_staff())
  );

drop policy if exists stock_products_manage on public.stock_products;
create policy stock_products_manage on public.stock_products
  for all using (public.is_academy_admin() and public.in_my_academy(academy_id))
  with check (public.in_my_academy(academy_id));

drop policy if exists stock_movements_select on public.stock_movements;
create policy stock_movements_select on public.stock_movements
  for select using (
    public.in_my_academy(academy_id)
    and (public.is_backoffice_staff() or public.is_teaching_staff())
  );

-- Any back-office or teaching staff can record stock in / out;
-- only admins can correct or delete ledger lines.
drop policy if exists stock_movements_insert on public.stock_movements;
create policy stock_movements_insert on public.stock_movements
  for insert with check (
    public.in_my_academy(academy_id)
    and (public.is_backoffice_staff() or public.is_teaching_staff())
  );

drop policy if exists stock_movements_admin on public.stock_movements;
create policy stock_movements_admin on public.stock_movements
  for all using (public.is_academy_admin() and public.in_my_academy(academy_id))
  with check (public.in_my_academy(academy_id));

comment on table public.stock_products is 'Cosmetics, documents and accessories kept in stock.';
comment on table public.stock_movements is 'Stock in / out ledger. Balance = sum(in) - sum(out), see stock_balances.';
