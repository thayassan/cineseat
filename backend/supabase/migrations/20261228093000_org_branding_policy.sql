create policy "owners update organizations" on public.organizations for update to authenticated
using (exists(select 1 from public.organization_members m where m.organization_id=organizations.id and m.user_id=(select auth.uid()) and m.role='owner'))
with check (exists(select 1 from public.organization_members m where m.organization_id=organizations.id and m.user_id=(select auth.uid()) and m.role='owner'));
