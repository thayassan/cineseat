alter table public.profiles add column if not exists role text not null default 'customer' check (role in ('customer','counter','manager','owner'));
alter table public.films add column if not exists hidden boolean not null default false;
alter table public.halls add column if not exists cinema_name text not null default 'Harbour Screen';
alter table public.halls add column if not exists active boolean not null default true;
alter table public.shows add column if not exists cancelled boolean not null default false;
create table if not exists public.audit_log (
 id bigint generated always as identity primary key, actor_id uuid not null references auth.users(id), action text not null,
 entity text not null, entity_id text, details jsonb not null default '{}', created_at timestamptz not null default now()
);
alter table public.audit_log enable row level security;
create policy "staff read audit" on public.audit_log for select to authenticated
 using (exists(select 1 from profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager')));
create policy "staff manage films" on public.films for all to authenticated
 using (exists(select 1 from profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager')))
 with check (exists(select 1 from profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager')));
create policy "staff manage halls" on public.halls for all to authenticated
 using (exists(select 1 from profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager')))
 with check (exists(select 1 from profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager')));
create policy "staff manage seats" on public.seats for all to authenticated
 using (exists(select 1 from profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager')))
 with check (exists(select 1 from profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager')));
create policy "staff manage shows" on public.shows for all to authenticated
 using (exists(select 1 from profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager')))
 with check (exists(select 1 from profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager')));
create policy "staff read all bookings" on public.bookings for select to authenticated
 using (exists(select 1 from profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager','counter')));
create policy "staff read booking seats" on public.booking_seats for select to authenticated
 using (exists(select 1 from profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager','counter')));
create or replace function public.admin_role() returns text language sql stable set search_path=public as $$ select role from profiles where id=(select auth.uid()) $$;
revoke all on function public.admin_role() from public; grant execute on function public.admin_role() to authenticated;
