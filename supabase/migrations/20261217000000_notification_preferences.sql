-- Notification settings that really save.
--
-- One row per academy + kind of reminder, with a switch per channel.
-- Settings -> Notification Settings edits these rows; notify(),
-- createNotification() and createWhatsAppReminder() read them and skip a
-- channel that is switched off. A kind with no row is treated as all on,
-- so nothing changes until someone flips a switch.
--
-- Safe to run more than once.

create table if not exists public.notification_preferences (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null references public.academies(id) on delete cascade,
  kind text not null
    check (kind in ('payment', 'class', 'registration', 'certificate', 'attendance', 'portfolio')),
  in_app boolean not null default true,
  whatsapp boolean not null default true,
  email boolean not null default true,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (academy_id, kind)
);

drop trigger if exists trg_set_academy_id on public.notification_preferences;
create trigger trg_set_academy_id
  before insert on public.notification_preferences
  for each row execute function public.set_academy_id_from_session();

drop trigger if exists trg_notification_preferences_updated_at on public.notification_preferences;
create trigger trg_notification_preferences_updated_at
  before update on public.notification_preferences
  for each row execute function public.update_updated_at_column();

alter table public.notification_preferences enable row level security;

-- Anyone in the academy can read them: notifications are created from many
-- roles' screens (a student submitting work, a teacher sending a reminder).
drop policy if exists notification_preferences_select on public.notification_preferences;
create policy notification_preferences_select on public.notification_preferences
  for select using (public.in_my_academy(academy_id));

drop policy if exists notification_preferences_manage on public.notification_preferences;
create policy notification_preferences_manage on public.notification_preferences
  for all using (public.is_academy_admin() and public.in_my_academy(academy_id))
  with check (public.in_my_academy(academy_id));

grant select, insert, update, delete on public.notification_preferences to authenticated;

comment on table public.notification_preferences is 'Which channels (in-app, WhatsApp, email) each kind of reminder is sent by.';
