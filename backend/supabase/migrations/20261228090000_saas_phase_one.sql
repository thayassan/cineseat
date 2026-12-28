create table if not exists public.organizations (
 id uuid primary key default gen_random_uuid(), name text not null, slug text not null unique,
 logo_url text, primary_color text not null default '#4fd1c5', secondary_color text not null default '#0e1a2b',
 default_language text not null default 'en', currency text not null default 'LKR', active boolean not null default true,
 created_at timestamptz not null default now()
);
create table if not exists public.organization_members (
 organization_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null check (role in ('owner','manager','counter')),
 created_at timestamptz not null default now(),
 primary key (organization_id,user_id)
);
alter table public.profiles add column if not exists organization_id uuid references public.organizations(id);
alter table public.films add column if not exists organization_id uuid references public.organizations(id);
alter table public.halls add column if not exists organization_id uuid references public.organizations(id);
alter table public.shows add column if not exists organization_id uuid references public.organizations(id);
alter table public.bookings add column if not exists organization_id uuid references public.organizations(id);
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
do $$ declare oid uuid; begin
 select id into oid from public.organizations where slug='default-cinema';
 if oid is null then insert into public.organizations(name,slug) values('Default Cinema','default-cinema') returning id into oid; end if;
 update public.profiles set organization_id=oid where organization_id is null;
 update public.films set organization_id=oid where organization_id is null;
 update public.halls set organization_id=oid where organization_id is null;
 update public.shows set organization_id=oid where organization_id is null;
 update public.bookings set organization_id=oid where organization_id is null;
end $$;
insert into public.organization_members(organization_id,user_id,role)
select organization_id,id,case when role in ('owner','manager','counter') then role else 'owner' end from public.profiles where organization_id is not null on conflict do nothing;
create index if not exists films_org_idx on public.films(organization_id);
create index if not exists halls_org_idx on public.halls(organization_id);
create index if not exists shows_org_idx on public.shows(organization_id);
create index if not exists bookings_org_idx on public.bookings(organization_id);
create policy "members read own organizations" on public.organizations for select to authenticated using (exists(select 1 from organization_members m where m.organization_id=id and m.user_id=(select auth.uid())));
create policy "members read own memberships" on public.organization_members for select to authenticated using (user_id=(select auth.uid()));
