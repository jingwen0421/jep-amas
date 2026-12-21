-- Prevent self-service role/status/academy changes via legacy users policies.
-- Authenticated admin provisioning remains possible; trusted SQL/service role
-- operations without a caller JWT are unaffected.
create or replace function public.guard_user_privilege_fields()
returns trigger language plpgsql security definer set search_path=public as $$
declare actor_role text;
begin
  if auth.uid() is null then return new; end if;
  select role::text into actor_role from public.users
    where auth_user_id = auth.uid() and status = 'active';
  if actor_role = 'super_admin' then return new; end if;
  if tg_op = 'INSERT' then
    if actor_role = 'admin' and new.role::text <> 'super_admin' then return new; end if;
    if new.auth_user_id = auth.uid() and new.status = 'pending' and new.role::text <> 'super_admin' then return new; end if;
    raise exception 'User provisioning is not permitted';
  end if;
  if actor_role = 'admin' and old.role::text <> 'super_admin' and new.role::text <> 'super_admin'
      and new.academy_id is not distinct from old.academy_id then return new; end if;
  if new.role is distinct from old.role or new.status is distinct from old.status
      or new.academy_id is distinct from old.academy_id or new.auth_user_id is distinct from old.auth_user_id then
    raise exception 'Only authorised administrators may change user access';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_user_privilege_fields on public.users;
create trigger trg_guard_user_privilege_fields before insert or update on public.users
for each row execute function public.guard_user_privilege_fields();
revoke execute on function public.guard_user_privilege_fields() from public, anon, authenticated;

-- Correct permissive INSERT checks on the affected daily-management tables.
drop policy if exists stock_products_manage on public.stock_products;
create policy stock_products_manage on public.stock_products for all
using (public.is_academy_admin() and public.in_my_academy(academy_id))
with check (public.is_academy_admin() and public.in_my_academy(academy_id));
drop policy if exists stock_movements_admin on public.stock_movements;
create policy stock_movements_admin on public.stock_movements for all
using (public.is_academy_admin() and public.in_my_academy(academy_id))
with check (public.is_academy_admin() and public.in_my_academy(academy_id));
drop policy if exists integration_settings_manage on public.integration_settings;
create policy integration_settings_manage on public.integration_settings for all
using (public.is_academy_admin() and public.in_my_academy(academy_id))
with check (public.is_academy_admin() and public.in_my_academy(academy_id));
