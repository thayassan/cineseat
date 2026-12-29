-- Use Supabase's signed authentication methods, never user-editable metadata.
-- Track successful staff access separately from customer activity and token refresh.
begin;
create table cs.staff_activity (
  session_id uuid references auth.sessions(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete cascade,
  last_seen timestamptz not null default now(),
  primary key (session_id, organization_id)
);
revoke all on cs.staff_activity from public, anon, authenticated;

create function cs.staff_step(org uuid, member_role text, sensitive boolean default false)
returns text language plpgsql stable set search_path='' as $$
declare
  claims jsonb := auth.jwt();
  sid uuid := (claims->>'session_id')::uuid;
  primary_at timestamptz;
  verified_at timestamptz;
  seen timestamptz;
begin
  select max(to_timestamp((a->>'timestamp')::double precision)) filter (
           where a->>'method'='password' or
             (member_role='owner' and a->>'method'='oauth'
              and claims->'app_metadata'->'providers' ? 'google'
              and claims->'app_metadata'->'providers' <@ '["email","google"]'::jsonb)),
         max(to_timestamp((a->>'timestamp')::double precision)) filter (where a->>'method'='totp')
    into primary_at, verified_at from jsonb_array_elements(claims->'amr') a;
  if primary_at is null then return 'signin'; end if;
  select activity.last_seen into seen from auth.sessions s
    left join cs.staff_activity activity on activity.session_id=s.id and activity.organization_id=org
    where s.id=sid and s.user_id=auth.uid();
  if not found or greatest(seen,primary_at) <= now()-interval '30 minutes' then return 'expired'; end if;
  if member_role in ('manager','owner') then
    if claims->>'aal' is distinct from 'aal2' or verified_at is null then return 'mfa'; end if;
    if sensitive and verified_at < now()-interval '5 minutes' then return 'reauth'; end if;
  end if;
  return 'ready';
end $$;

-- The only information available before MFA is the caller's own next sign-in step.
create function public.staff_assurance(p_org uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  member_role text;
  step text;
  sid uuid := (auth.jwt()->>'session_id')::uuid;
begin
  select m.role into member_role from public.organization_members m
    join public.organizations o on o.id=m.organization_id and o.active
    where m.organization_id=p_org and m.user_id=auth.uid() and m.revoked_at is null;
  if not found then return null; end if;
  step := cs.staff_step(p_org,member_role);
  if step='ready' then
    insert into cs.staff_activity(session_id,organization_id) values(sid,p_org)
      on conflict do nothing;
    if found then
      perform cs.log(p_org,'Staff sign-in','staff',auth.uid()::text,jsonb_build_object('role',member_role));
    else
      update cs.staff_activity set last_seen=now() where session_id=sid and organization_id=p_org;
    end if;
  end if;
  return jsonb_build_object('role',member_role,'step',step,
    'fresh',cs.staff_step(p_org,member_role,true)='ready');
end $$;
revoke all on function public.staff_assurance(uuid) from public, anon;
grant execute on function public.staff_assurance(uuid) to authenticated;

-- This guard is also called by desk(), manage_cinema() and the original owner operation.
create or replace function cs.staff(org uuid, allowed text[]) returns text
language plpgsql set search_path='' as $$
declare member_role text;
begin
  select m.role into member_role from public.organization_members m
    join public.organizations o on o.id=m.organization_id and o.active
    where m.organization_id=org and m.user_id=auth.uid() and m.revoked_at is null
    and m.role=any(allowed) for share of m;
  if not found or cs.staff_step(org,member_role)<>'ready' then
    raise insufficient_privilege using message='Access denied.';
  end if;
  return member_role;
end $$;

-- Preserve the audited implementation and last-owner locks behind a private function.
alter function public.own_cinema(uuid,text,jsonb) set schema cs;
revoke all on function cs.own_cinema(uuid,text,jsonb) from public, anon, authenticated;
create function public.own_cinema(p_org uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if op in ('membership','security_change','export') and cs.staff_step(p_org,'owner',true)<>'ready' then
    raise insufficient_privilege using message='Access denied.';
  end if;
  return cs.own_cinema(p_org,op,args);
end $$;
revoke all on function public.own_cinema(uuid,text,jsonb) from public, anon;
grant execute on function public.own_cinema(uuid,text,jsonb) to authenticated;

create or replace function public.customer_ticket(p_code text) returns jsonb
language sql stable security definer set search_path='' as $$
 select cs.receipt(b) from public.bookings b where b.code=p_code and
 (b.user_id=auth.uid() or exists(select 1 from public.organization_members m
 join public.organizations o on o.id=m.organization_id and o.active
 where m.user_id=auth.uid() and m.organization_id=b.organization_id and m.revoked_at is null
 and cs.staff_step(m.organization_id,m.role)='ready'))
$$;
commit;
