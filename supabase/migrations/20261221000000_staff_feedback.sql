-- Staff feedback: daily student time and practice, stock use classifications.
-- Additive: legacy stock remains unclassified until staff assign its use.
alter table public.stock_products
  add column if not exists usage_type text not null default 'unclassified'
  check (usage_type in ('teaching','sample','retail','unclassified'));

-- Only use explicit labels already present in product names; do not infer
-- that all other products are retail, and never change quantities.
update public.stock_products set usage_type = 'teaching'
where usage_type = 'unclassified' and name ~* '教学用品|teaching supplies';
update public.stock_products set usage_type = 'sample'
where usage_type = 'unclassified' and name ~* '(^|[^a-z])sample([^a-z]|$)|试用装|試用裝';

create table if not exists public.student_daily_logs (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null references public.academies(id),
  student_id uuid not null references public.students(id) on delete cascade,
  log_date date not null,
  arrival time,
  lunch_start time,
  lunch_end time,
  departure time,
  makeup_count integer not null default 0 check (makeup_count >= 0),
  notes text,
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (student_id, log_date),
  check (departure is null or (arrival is not null and departure >= arrival)),
  check (lunch_start is null or (arrival is not null and lunch_start >= arrival)),
  check (lunch_end is null or (lunch_start is not null and lunch_end >= lunch_start)),
  check (departure is null or lunch_start is null or departure >= lunch_start),
  check (departure is null or lunch_end is null or departure >= lunch_end)
);
create index if not exists student_daily_logs_date_idx on public.student_daily_logs(academy_id, log_date);
drop trigger if exists trg_set_academy_id on public.student_daily_logs;
create trigger trg_set_academy_id before insert on public.student_daily_logs
  for each row execute function public.set_academy_id_from_session();
drop trigger if exists trg_student_daily_logs_updated_at on public.student_daily_logs;
create trigger trg_student_daily_logs_updated_at before update on public.student_daily_logs
  for each row execute function public.update_updated_at_column();

alter table public.student_daily_logs enable row level security;
drop policy if exists student_daily_logs_read on public.student_daily_logs;
create policy student_daily_logs_read on public.student_daily_logs for select to authenticated using (
  exists (select 1 from public.users u where u.auth_user_id = (select auth.uid()) and u.status = 'active') and public.in_my_academy(academy_id) and public.is_academy_leadership()
);
drop policy if exists student_daily_logs_write on public.student_daily_logs;
create policy student_daily_logs_write on public.student_daily_logs for all to authenticated using (
  exists (select 1 from public.users u where u.auth_user_id = (select auth.uid()) and u.status = 'active') and public.in_my_academy(academy_id) and public.is_academy_admin()
) with check (
  exists (select 1 from public.users u where u.auth_user_id = (select auth.uid()) and u.status = 'active') and public.in_my_academy(academy_id) and public.is_academy_admin()
  and exists (select 1 from public.students s where s.id = student_daily_logs.student_id
    and s.academy_id = student_daily_logs.academy_id)
);
create or replace view public.student_makeup_totals with (security_invoker = true) as
  select student_id, sum(makeup_count)::bigint as total
  from public.student_daily_logs group by student_id;
grant select on public.student_makeup_totals to authenticated;
grant select, insert, update, delete on public.student_daily_logs to authenticated;

-- The raw ledger is paginated by PostgREST; use DB aggregates for stock figures.
create or replace view public.stock_monthly_out with (security_invoker = true) as
  select academy_id, date_trunc('month', moved_on::timestamp)::date as month,
    sum(quantity)::bigint as total
  from public.stock_movements where direction = 'out' group by academy_id, date_trunc('month', moved_on::timestamp)::date;
grant select on public.stock_monthly_out, public.stock_balances to authenticated;
