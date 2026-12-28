create or replace function public.is_org_owner(target_org uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.organization_members where organization_id=target_org and user_id=(select auth.uid()) and role='owner');
$$;
revoke all on function public.is_org_owner(uuid) from public;
revoke all on function public.is_org_owner(uuid) from anon;
revoke all on function public.is_org_owner(uuid) from authenticated;
create policy "owners manage memberships" on public.organization_members for all to authenticated
using (public.is_org_owner(organization_id)) with check (public.is_org_owner(organization_id));
