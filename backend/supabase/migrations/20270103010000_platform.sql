-- Platform privileges are assigned out of band, never inferred from a cinema role.
begin;
create table cs.platform_home (
 singleton boolean primary key default true check(singleton),
 org uuid not null unique references public.organizations(id)
);
insert into cs.platform_home(org) values ((select id from public.organizations where slug='default-cinema'));
create table cs.platform_admins (
 principal uuid primary key references auth.users(id) on delete cascade,
 granted_at timestamptz not null default now()
);
create table cs.platform_events (
 id bigint generated always as identity primary key, occurred timestamptz not null default now(),
 actor uuid not null, target uuid, package text, action text not null, reason text not null,
 previous jsonb not null, current_state jsonb not null
);
create table cs.packages (
 name text primary key, halls int check(halls between 1 and 5000),
 staff int check(staff between 1 and 5000), price int check(price between 1 and 99999999),
 map3d boolean not null, branding boolean not null, reports boolean not null,
 revision integer not null default 0
);
insert into cs.packages(name,halls,staff,map3d,branding,reports) values
 ('Starter',1,3,false,false,false), ('Professional',5,15,true,true,true), ('Enterprise',null,null,true,true,true);
alter table cs.cinema_plans
 add column package text references cs.packages(name),
 add column review text not null default 'approved' check(review in ('pending','approved','rejected')),
 add column suspended boolean not null default false,
 add column archived boolean not null default false,
 add column grant_end timestamptz,
 add column grant_kind text check(grant_kind in ('manual','complimentary')),
 add column revision integer not null default 0;
-- Existing registrations retain access. Only new directory listings need review.
alter table cs.cinema_plans alter column review set default 'pending';
create table cs.plan_mail (
 id uuid primary key default gen_random_uuid(), org uuid not null references cs.cinema_plans(org),
 kind text not null, due timestamptz not null, deadline timestamptz not null,
 expires timestamptz not null, sent timestamptz, attempts int not null default 0,
 retry timestamptz, retired boolean not null default false,
 unique(org,kind,deadline)
);
create index plan_mail_due on cs.plan_mail(due) where sent is null and not retired;
alter table cs.platform_home enable row level security;
alter table cs.platform_admins enable row level security;
alter table cs.platform_events enable row level security;
alter table cs.packages enable row level security;
alter table cs.plan_mail enable row level security;
revoke all on cs.platform_home,cs.platform_admins,cs.platform_events,cs.packages,cs.plan_mail
 from public,anon,authenticated;

create function cs.plan_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from cs.platform_home where org=new.org) then raise exception 'The original cinema is exempt.'; end if;
 if tg_op='UPDATE' then
  if new.org<>old.org then raise exception 'Cannot transfer a plan.'; end if;
  new.revision:=old.revision+1;
 end if;
 if new.listed and (new.review<>'approved' or new.archived) then
   raise exception 'Directory listing requires an approved cinema.';
 end if;
 return new;
end $$;
create trigger guard_plan before insert or update on cs.cinema_plans for each row execute function cs.plan_guard();

create function cs.plan_end(p cs.cinema_plans) returns timestamptz language sql immutable set search_path='' as $$
 select greatest(p.trial_end,p.paid_until,p.grant_end)
$$;
create function cs.plan_info(p cs.cinema_plans) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('deadline',cs.plan_end(p),'review',p.review,'package',p.package,'suspended',p.suspended,
 'archived',p.archived,'revision',p.revision,'listed',p.listed,'trial',p.trial_end,'paidUntil',p.paid_until,
 'grantEnd',p.grant_end,'grantKind',p.grant_kind,'sales',p.sales,
 'status',case when p.org is null then 'Original' when cs.plan_end(p)<=now() then 'Expired'
 when cs.plan_end(p)=p.paid_until then 'Prepaid' when cs.plan_end(p)=p.grant_end then
 case when p.grant_kind='manual' then 'Manual' else 'Complimentary' end else 'Trial' end)
$$;

create or replace function cs.sales_mode(org_id uuid) returns text language sql stable set search_path='' as $$
 select coalesce((select case when archived or suspended or review='rejected' then 'off'
 when cs.plan_end(p)<=now() then 'expired' else sales end
 from cs.cinema_plans p where org=org_id),'demo')
$$;
-- Online holds already respect 'off'. Also stop new counter sales on a platform pause.
-- No changes to show, seat, check-in, ticket or receipt records.
create function cs.platform_sale() returns trigger language plpgsql security definer set search_path='' as $$
declare p cs.cinema_plans;
begin
 select * into p from cs.cinema_plans where org=new.organization_id for share;
 if found and (p.archived or p.suspended or p.review='rejected') then
   raise exception 'New sales are paused for this cinema.';
 end if;
 if found and cs.plan_end(p)<=clock_timestamp() then
   raise exception 'Renew the cinema subscription to resume sales.';
 end if;
 return new;
end $$;
create trigger block_paused_sales before insert on public.bookings for each row execute function cs.platform_sale();

-- Limits apply only to growth. A downgrade never removes staff, halls or tickets.
create function cs.capacity() returns trigger language plpgsql security definer set search_path='' as $$
declare cap cs.packages; used integer;
begin
 if tg_table_name='halls' then
  if not new.active then return new;end if;
  if tg_op='UPDATE' and old.active and old.organization_id=new.organization_id then return new;end if;
 else
  if new.revoked_at is not null then return new;end if;
  if tg_op='UPDATE' and old.revoked_at is null and old.organization_id=new.organization_id then return new;end if;
 end if;
 select k.* into cap from cs.cinema_plans p join cs.packages k on k.name=p.package
 where p.org=new.organization_id for update of p;
 if not found then return new;end if;
 if tg_table_name='halls' then
  -- Layout revisions keep the same family so existing tickets can use their original seats.
  if exists(select from public.halls where organization_id=new.organization_id and active
     and coalesce(family,id)=coalesce(new.family,new.id)) then return new;end if;
  select count(distinct coalesce(family,id)) into used from public.halls where organization_id=new.organization_id and active;
  if used>=cap.halls then raise exception 'Your plan has reached its hall limit.';end if;
 else
  select count(*) into used from public.organization_members where organization_id=new.organization_id and revoked_at is null;
  if used>=cap.staff then raise exception 'Your plan has reached its staff limit.';end if;
 end if;
 return new;
end $$;
create trigger staff_capacity before insert or update on public.organization_members for each row execute function cs.capacity();
create trigger hall_capacity before insert or update on public.halls for each row execute function cs.capacity();

-- Keep the original owner workspace RPC behind its original staff checks.
alter function public.cinema_business(uuid,text,jsonb) set schema cs;
revoke all on function cs.cinema_business from public,anon,authenticated;
create function public.cinema_business(p_org uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; p cs.cinema_plans;
begin
 result:=cs.cinema_business(p_org,op,args);
 select * into p from cs.cinema_plans where org=p_org;
 return result||cs.plan_info(p)||jsonb_build_object('platform',exists(select from cs.platform_admins a join cs.platform_home h on h.org=p_org where a.principal=auth.uid()),
   'limits',(select to_jsonb(k)-'price' from cs.packages k where name=p.package));
end $$;
revoke all on function public.cinema_business from public,anon;
grant execute on function public.cinema_business to authenticated;
create or replace function public.resolve_cinema(p_slug text,p_default uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',o.id,'slug',o.slug,'mode',cs.sales_mode(o.id),'map3d',coalesce(k.map3d,true))
 from public.organizations o left join cs.cinema_plans p on p.org=o.id left join cs.packages k on k.name=p.package
 where o.active and case when p_slug is null then o.id=p_default else o.slug=p_slug end
$$;

-- Schedule once per access period. A restart retires stale reminders. A long outage
-- can only result in the currently relevant message, never a burst of old mail.
create function cs.queue_plan(org_id uuid, deadline_at timestamptz, welcome boolean)
returns void language plpgsql set search_path='' as $$
begin
 update cs.plan_mail set retired=true where org=org_id and sent is null and not retired and deadline<>deadline_at;
 insert into cs.plan_mail(org,kind,due,deadline,expires)
 select org_id,kind,due,deadline_at,until_at from (values
 ('welcome',now(),least(now()+interval '1 day',deadline_at-interval '7 days')),
 ('week',deadline_at-interval '7 days',deadline_at-interval '3 days'),
 ('three',deadline_at-interval '3 days',deadline_at-interval '1 day'),
 ('tomorrow',deadline_at-interval '1 day',deadline_at),
 ('expired',deadline_at,deadline_at+interval '3 days')) as x(kind,due,until_at)
 where (kind<>'welcome' or welcome) and until_at>now() and due<until_at on conflict do nothing;
end $$;
create function cs.schedule_plan_mail() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' or cs.plan_end(new) is distinct from cs.plan_end(old) then
  perform cs.queue_plan(new.org,cs.plan_end(new),tg_op='INSERT');
 end if;
 return new;
end $$;
create trigger plan_reminders after insert or update on cs.cinema_plans for each row execute function cs.schedule_plan_mail();
select cs.queue_plan(p.org,cs.plan_end(p),false) from cs.cinema_plans p;

create function public.plan_delivery(done uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item cs.plan_mail; result jsonb;
begin
 if done is not null then
  update cs.plan_mail set sent=now() where id=done and attempts>0 and sent is null;
  return null;
 end if;
 select m.* into item from cs.plan_mail m join cs.cinema_plans p on p.org=m.org
 join public.organizations o on o.id=p.org and o.active
 where m.due<=now() and m.expires>now() and m.sent is null and not m.retired and m.attempts<8
 and (m.retry is null or m.retry<=now()) and m.deadline=cs.plan_end(p)
 and not (p.suspended or p.archived or p.review='rejected')
 order by m.due limit 1 for update of m skip locked;
 if not found then return null;end if;
 update cs.plan_mail set attempts=attempts+1,retry=now()+interval '5 minutes' * power(2,attempts)
 where id=item.id;
 select jsonb_build_object('id',item.id,'name',o.name,'slug',o.slug,'deadline',item.deadline,'kind',item.kind,'to',u.email)
 into result from public.organizations o join cs.cinema_plans p on p.org=o.id
 join public.organization_members m on m.organization_id=o.id and m.role='owner' and m.revoked_at is null
 join auth.users u on u.id=m.user_id
 where o.id=item.org and nullif(u.email,'') is not null and u.email_confirmed_at is not null
 order by (m.user_id=p.founder) desc,m.created_at limit 1;
 return result;
end $$;
revoke all on function public.plan_delivery from public,anon,authenticated;
grant execute on function public.plan_delivery to service_role;

-- Enforce feature access even when calling the authenticated RPC directly.
alter function public.manage_cinema(uuid,text,jsonb) rename to platform_manage_base;
alter function public.platform_manage_base(uuid,text,jsonb) set schema cs;
revoke all on function cs.platform_manage_base from public,anon,authenticated;
create function public.manage_cinema(p_org uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if op='reports' and exists(select from cs.cinema_plans p join cs.packages k on k.name=p.package
  where p.org=p_org and not k.reports) then raise exception 'Reports are unavailable on this plan.';end if;
 return cs.platform_manage_base(p_org,op,args);
end $$;
revoke all on function public.manage_cinema from public,anon;
grant execute on function public.manage_cinema to authenticated;
create or replace function public.own_cinema(p_org uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if op in ('membership','security_change','export') and cs.staff_step(p_org,'owner',true)<>'ready' then
    raise insufficient_privilege using message='Access denied.';
 end if;
 if op='save_branding' and exists(select from cs.cinema_plans p join cs.packages k on k.name=p.package
  where p.org=p_org and not k.branding) then raise exception 'Brand changes are unavailable on this plan.';end if;
 return cs.own_cinema(p_org,op,args);
end $$;

-- Provide only the signed-in owner's own access notice on their staff dashboard.
alter function public.staff_assurance(uuid) set schema cs;
revoke all on function cs.staff_assurance from public,anon,authenticated;
create function public.staff_assurance(p_org uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; notice jsonb;
begin
 result:=cs.staff_assurance(p_org);
 if result->>'role'='owner' and result->>'step'='ready' then
  select jsonb_build_object('ends',cs.plan_end(p),'paused',p.suspended or p.archived or p.review='rejected',
   'days',ceil(extract(epoch from cs.plan_end(p)-now())/86400)) into notice from cs.cinema_plans p where p.org=p_org;
  result:=result||jsonb_build_object('planNotice',notice,'platform',
    exists(select from cs.platform_admins a join cs.platform_home h on h.org=p_org where a.principal=auth.uid()));
 end if;
 return result;
end $$;
revoke all on function public.staff_assurance from public,anon;
grant execute on function public.staff_assurance to authenticated;

-- No direct grants on any platform table. Direct database callers and the API
-- follow the same allowlist, session, factor freshness and audit checks.
create function public.platform_console(op text,args jsonb) returns jsonb language plpgsql
security definer set search_path='' set timezone='Asia/Colombo' as $$
declare
 home uuid; step text; target_id uuid; p cs.cinema_plans; k cs.packages;
 before_value jsonb; after_value jsonb; why text:=btrim(args->>'reason');
 amount int; until_at timestamptz; rows_json jsonb; entries jsonb; queue jsonb;
begin
 select h.org into home from cs.platform_admins a cross join cs.platform_home h
 join public.organizations o on o.id=h.org and o.active
 join public.organization_members m on m.organization_id=h.org
 join auth.users u on u.id=m.user_id
 where a.principal=auth.uid() and m.user_id=a.principal and m.role='owner' and m.revoked_at is null
 and u.email_confirmed_at is not null for share of a,m;
 if not found then raise insufficient_privilege;end if;
 step:=cs.staff_step(home,'owner',op<>'read');
 if step is distinct from 'ready' then return jsonb_build_object('step',coalesce(step,'signin'));end if;
 insert into cs.staff_activity(session_id,organization_id) values((auth.jwt()->>'session_id')::uuid,home)
 on conflict(session_id,organization_id) do update set last_seen=now();
 if op='read' then
  select jsonb_agg(cs.plan_info(cp)||jsonb_build_object(
   'id',o.id,'name',o.name,'slug',o.slug,'created',o.created_at,'active',o.active,
   'exempt',cp.org is null,'mode',cs.sales_mode(o.id),
   'owners',(select jsonb_agg(jsonb_build_object('email',u.email,'name',pr.name,'phone',pr.mobile) order by m.created_at)
     from public.organization_members m join auth.users u on m.user_id=u.id left join public.profiles pr on pr.id=m.user_id
     where m.organization_id=o.id and m.role='owner' and m.revoked_at is null),
   'lastSeen',(select max(last_seen) from cs.staff_activity where organization_id=o.id),
   'staff',(select count(*) from public.organization_members where organization_id=o.id and revoked_at is null),
   'halls',(select count(distinct coalesce(family,id)) from public.halls where organization_id=o.id and active),
   'films',(select count(*) from public.films where organization_id=o.id and active and not hidden),
   'shows',(select count(*) from public.shows where organization_id=o.id and active and not cancelled),
   'bookings',(select count(*) from public.bookings where organization_id=o.id and not cancelled),
   'salesValue',(select coalesce(sum(total),0) from public.bookings where organization_id=o.id and not cancelled
        and (sold_by is not null or payment_status='paid'))
  ) order by o.created_at desc) into rows_json from public.organizations o left join cs.cinema_plans cp on cp.org=o.id;
  select jsonb_agg(x order by id desc) into entries from (
    select e.id,e.occurred,e.action,e.target,e.package,e.reason,e.previous,e.current_state,u.email as actor
    from cs.platform_events e left join auth.users u on u.id=e.actor order by e.id desc limit 200) x;
  select jsonb_agg(x order by due) into queue from (
    select m.org,m.kind,m.due,m.deadline,m.sent,m.attempts,m.retry,
     (cp.archived or cp.suspended or cp.review='rejected' or not o.active) as paused
    from cs.plan_mail m join cs.cinema_plans cp on cp.org=m.org join public.organizations o on o.id=m.org
    where not m.retired and (m.expires>now() or m.sent>now()-interval '7 days')
    order by m.due limit 500) x;
  return jsonb_build_object('cinemas',coalesce(rows_json,'[]'),'events',coalesce(entries,'[]'),'mail',coalesce(queue,'[]'),
    'packages',(select jsonb_agg(kp order by kp.halls nulls last,kp.name) from cs.packages kp),
    'now',now(),'fresh',cs.staff_step(home,'owner',true)='ready');
 end if;
 if op is null or jsonb_typeof(args) is distinct from 'object' or jsonb_typeof(args->'reason') is distinct from 'string'
  or length(why) not between 4 and 240 or why ~ '[[:cntrl:]]' then raise exception 'Enter a reason (4–240 characters).';end if;
 if op='package' then
  select * into k from cs.packages where name=args->>'package' for update;
  if not found or k.revision is distinct from (args->>'revision')::int then raise exception 'Plan changed. Refresh first.';end if;
  if not (args ?& array['halls','staff','price','map3d','branding','reports']) then raise exception 'Check plan fields.';end if;
  before_value:=to_jsonb(k);
  update cs.packages set halls=(args->>'halls')::int,staff=(args->>'staff')::int,price=(args->>'price')::int,
   map3d=(args->>'map3d')::boolean,branding=(args->>'branding')::boolean,reports=(args->>'reports')::boolean,
   revision=revision+1 where name=k.name returning * into k;
  after_value:=to_jsonb(k);
 else
  target_id:=(args->>'id')::uuid;
  select * into p from cs.cinema_plans where org=target_id for update;
  if not found or target_id=home then raise exception 'Original and exempt cinemas cannot be changed.';end if;
  if p.revision is distinct from (args->>'revision')::int then raise exception 'Cinema changed. Refresh first.';end if;
  before_value:=cs.plan_info(p);
  if p.archived and op<>'restore' then raise exception 'Restore the cinema first.';end if;
  if op='approve' and p.review<>'approved' then p.review:='approved';
  elsif op='reject' and p.review<>'rejected' then p.review:='rejected';p.listed:=false;
  elsif op='pause' and not p.suspended then p.suspended:=true;
  elsif op='resume' and p.suspended then p.suspended:=false;
  elsif op='archive' then p.archived:=true;p.listed:=false;
  elsif op='restore' and p.archived then p.archived:=false;
  elsif op='assign' and exists(select from cs.packages where name=args->>'package') then p.package:=args->>'package';
  elsif op='extend' then
   if greatest(p.grant_end,p.paid_until)>now() then raise exception 'Use manual access for a current subscription.';end if;
   if args->>'until' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    until_at:=(args->>'until')::date+time '23:59:59';
    if until_at<=greatest(now(),p.trial_end) or until_at>now()+interval '2 years' then raise exception 'Choose a later date within two years.';end if;
   elsif (args->>'days')::int in (7,14,30) then
    until_at:=greatest(now(),p.trial_end)+make_interval(days=>(args->>'days')::int);
   else raise exception 'Choose a trial extension.';end if;
   p.trial_end:=until_at;
  elsif op in ('manual','complimentary') and (args->>'months')::int in (1,3,6,12) then
   p.grant_end:=greatest(now(),cs.plan_end(p))+make_interval(months=>(args->>'months')::int);
   p.grant_kind:=op;
  else raise exception 'Choose a valid action.';end if;
  update cs.cinema_plans set trial_end=p.trial_end,grant_end=p.grant_end,grant_kind=p.grant_kind,
   review=p.review,archived=p.archived,suspended=p.suspended,listed=p.listed,package=p.package
   where org=target_id returning * into p;
  after_value:=cs.plan_info(p);
 end if;
 insert into cs.platform_events(actor,target,package,action,reason,previous,current_state)
 values(auth.uid(),target_id,case when op='package' then k.name else p.package end,op,why,before_value,after_value);
 return jsonb_build_object('saved',true);
end $$;
revoke all on function public.platform_console from public,anon;
grant execute on function public.platform_console to authenticated;
revoke all on function cs.plan_guard,cs.plan_end,cs.plan_info,cs.platform_sale,cs.capacity,cs.queue_plan,cs.schedule_plan_mail from public,anon,authenticated;
commit;
