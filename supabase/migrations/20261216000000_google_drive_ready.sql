-- Google Drive readiness.
--
-- integration_settings: one row per academy + provider + area, holding the
-- Drive folder an area of the app files into (students' work, customers,
-- makeup jobs, stock, documents). Admins fill these in under
-- Settings -> Google Drive; the drive-sync Edge Function and any future
-- Drive feature read them instead of hard-coding folder ids.
--
-- external_links: attach a Drive (or other) file/folder link to any record
-- (a student, a customer lead, a makeup booking, a stock product...), so a
-- later feature can show "Open in Drive" without another schema change.
--
-- Safe to run more than once.

create table if not exists public.integration_settings (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null references public.academies(id) on delete cascade,
  provider text not null default 'google_drive',
  area text not null,
  folder_url text,
  folder_id text,
  enabled boolean not null default true,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (academy_id, provider, area)
);

create table if not exists public.external_links (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null references public.academies(id) on delete cascade,
  provider text not null default 'google_drive',
  entity_table text not null,
  entity_id uuid not null,
  url text not null,
  external_id text,
  label text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists external_links_entity_idx on public.external_links (entity_table, entity_id);

drop trigger if exists trg_set_academy_id on public.integration_settings;
create trigger trg_set_academy_id
  before insert on public.integration_settings
  for each row execute function public.set_academy_id_from_session();

drop trigger if exists trg_set_academy_id on public.external_links;
create trigger trg_set_academy_id
  before insert on public.external_links
  for each row execute function public.set_academy_id_from_session();

drop trigger if exists trg_integration_settings_updated_at on public.integration_settings;
create trigger trg_integration_settings_updated_at
  before update on public.integration_settings
  for each row execute function public.update_updated_at_column();

alter table public.integration_settings enable row level security;
alter table public.external_links enable row level security;

drop policy if exists integration_settings_select on public.integration_settings;
create policy integration_settings_select on public.integration_settings
  for select using (
    public.in_my_academy(academy_id)
    and (public.is_backoffice_staff() or public.is_teaching_staff())
  );

drop policy if exists integration_settings_manage on public.integration_settings;
create policy integration_settings_manage on public.integration_settings
  for all using (public.is_academy_admin() and public.in_my_academy(academy_id))
  with check (public.in_my_academy(academy_id));

drop policy if exists external_links_select on public.external_links;
create policy external_links_select on public.external_links
  for select using (
    public.in_my_academy(academy_id)
    and (public.is_backoffice_staff() or public.is_teaching_staff())
  );

drop policy if exists external_links_insert on public.external_links;
create policy external_links_insert on public.external_links
  for insert with check (
    public.in_my_academy(academy_id)
    and (public.is_backoffice_staff() or public.is_teaching_staff())
  );

drop policy if exists external_links_admin on public.external_links;
create policy external_links_admin on public.external_links
  for all using (public.is_academy_admin() and public.in_my_academy(academy_id))
  with check (public.in_my_academy(academy_id));

comment on table public.integration_settings is 'Per-area folder settings for Google Drive (and later other integrations).';
comment on table public.external_links is 'Links from any record to a Drive file or folder.';
