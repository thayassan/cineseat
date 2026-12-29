-- All staff RPCs use the end user's JWT. Private helpers are inaccessible to API roles.
create schema if not exists cs;
revoke all on schema cs from public, anon, authenticated;
alter table public.organization_members add column revoked_at timestamptz;
alter table public.audit_log add column organization_id uuid references public.organizations;
create index audit_org_time on public.audit_log(organization_id,created_at);
alter table public.bookings
  add column sold_by uuid references auth.users,
  add column tender text check (tender in ('cash','card')),
  add column guest_name text,
  add column phone text,
  add column request_id uuid unique;
update public.bookings b set organization_id=s.organization_id
from public.shows s where b.show_id=s.id and b.organization_id is null;

-- Replace global profile-based permissions with scoped, audited operations.
drop policy if exists "staff read all bookings" on public.bookings;
drop policy if exists "staff read booking seats" on public.booking_seats;
drop policy if exists "staff read audit" on public.audit_log;
drop policy if exists "staff manage films" on public.films;
drop policy if exists "staff manage halls" on public.halls;
drop policy if exists "staff manage seats" on public.seats;
drop policy if exists "staff manage shows" on public.shows;
drop policy if exists "owners update organizations" on public.organizations;
drop policy if exists "owners manage memberships" on public.organization_members;
drop policy if exists "bookings own insert" on public.bookings;
drop policy if exists "booking seats own insert" on public.booking_seats;
revoke insert, update, delete on public.bookings, public.booking_seats, public.organization_members,
 public.organizations, public.audit_log, public.seats, public.halls, public.shows, public.films from anon, authenticated;
revoke insert, update on public.profiles from anon, authenticated;
grant insert(id,name,mobile), update(id,name,mobile) on public.profiles to authenticated;
alter policy "members read own memberships" on public.organization_members
 using (user_id=(select auth.uid()) and revoked_at is null);
alter policy "catalogue public read" on public.films using (active and not hidden);
alter policy "halls public read" on public.halls using (active);
alter policy "shows public read" on public.shows using (active and not cancelled);

create function cs.today() returns date language sql stable as $$
 select (now() at time zone 'Asia/Colombo')::date
$$;
create function cs.staff(org uuid, allowed text[]) returns text language plpgsql as $$
declare member_role text;
begin
 select m.role into member_role from public.organization_members m
 join public.organizations o on o.id=m.organization_id and o.active
 where m.organization_id=org and m.user_id=auth.uid() and m.revoked_at is null
 and m.role=any(allowed) for share of m;
 if not found then raise insufficient_privilege using message='Access denied.'; end if;
 return member_role;
end $$;
create function cs.log(org uuid, operation text, kind text, target text, info jsonb default '{}')
returns void language sql as $$
 insert into public.audit_log(organization_id,actor_id,action,entity,entity_id,details)
 values(org,auth.uid(),operation,kind,target,info)
$$;

-- A1 is a display label. The original global seat PK caused later halls to lose seats.
alter table public.seats add column label text;
update public.seats set label=regexp_replace(id,'^.*:','');
create unique index seats_hall_label on public.seats(hall_id,label);
create function cs.populate(h public.halls) returns void language sql as $$
 insert into public.seats(id,hall_id,row_index,col_index,seat_type,label)
 select h.id||':'||x.label,h.id,x.r-1,x.c,x.kind,x.label from (
  select r,c,substr(h.rows[r],c,1) kind,
         chr(64+r)||row_number() over(partition by r order by c) label
  from generate_subscripts(h.rows,1) r
  cross join lateral generate_series(1,length(h.rows[r])) c
  where substr(h.rows[r],c,1) in ('S','P','W')
 ) x on conflict do nothing
$$;
select cs.populate(h) from public.halls h;
alter table public.booking_seats add column released boolean not null default false;
update public.booking_seats bs set released=true from public.bookings b
where b.id=bs.booking_id and b.cancelled;
-- Keep historical allocations. Both channels contend on the same unique index.
create unique index allocated_seat on public.booking_seats(show_id,seat_id) where not released;
alter table public.booking_seats drop constraint booking_seats_show_id_seat_id_key;

create function public.seed_cinema(p_org uuid,p_users uuid[]) returns void
language plpgsql security definer set search_path='' as $$
declare
 prefix text := 'demo-'||p_org||'-';
 hall public.halls;
 stamp timestamptz;
 i int;
begin
 perform 1 from public.organizations where id=p_org and active for update;
 if not found or cardinality(p_users)<>4 or (select count(distinct u) from unnest(p_users) u)<>4 then
  raise exception 'Check test setup.';
 end if;
 if exists(select 1 from public.organization_members m where m.organization_id=p_org and
   m.user_id=any(p_users) and (m.revoked_at is not null or m.role is distinct from
   (array['owner','manager','counter'])[array_position(p_users,m.user_id)])) then
  raise exception 'Use dedicated accounts.';
 end if;
 insert into public.profiles(id) select unnest(p_users) on conflict do nothing;
 insert into public.organization_members(organization_id,user_id,role)
 select p_org,p_users[n],(array['owner','manager','counter'])[n] from generate_series(1,3) n
 on conflict do nothing;
 insert into public.films(id,organization_id,title,meta,runtime,about,hue) values
 (prefix||'1',p_org,'The Last Ferry','2026 • English • Drama','105 min','Two sisters meet on the final crossing of the evening.',184),
 (prefix||'2',p_org,'Midnight Radio','2026 • Tamil • Mystery','110 min','A radio host follows a caller’s clues across Colombo.',328)
 on conflict do nothing;
 insert into public.halls(id,organization_id,name,rows,prices)
 values(prefix||'hall',p_org,'Studio 1',array['SSS..SSS','SSSSSSSS','SSSSSSSS','PPP..PPP'],
 '{"S":{"adult":1400,"child":1100},"P":{"adult":1800,"child":1500}}') on conflict do nothing;
 select * into strict hall from public.halls where id=prefix||'hall' and organization_id=p_org;
 perform cs.populate(hall);
 for i in 1..2 loop
  stamp := (cs.today() + (array[time '15:00',time '20:00'])[i]) at time zone 'Asia/Colombo';
  if not exists (select from public.shows where id=prefix||cs.today()||'-'||i) then
   insert into public.shows(id,organization_id,film_id,hall_id,show_date,time_label,starts_at,ends_at)
   values(prefix||cs.today()||'-'||i,p_org,prefix||i,hall.id,cs.today(),(array['15:00','20:00'])[i],stamp,stamp+interval '2 hours');
  end if;
 end loop;
end $$;
revoke all on function public.seed_cinema from public, anon, authenticated;
grant execute on function public.seed_cinema to service_role;

create function public.seat_availability(p_org uuid,p_show text) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(t.label),'[]') from public.booking_seats bs
 join public.shows s on s.id=bs.show_id and s.organization_id=p_org
 join public.seats t on t.id=bs.seat_id and t.hall_id=s.hall_id
 where bs.show_id=p_show and not bs.released
$$;
revoke all on function public.seat_availability from public;
grant execute on function public.seat_availability to anon,authenticated;

create function cs.receipt(b public.bookings) returns jsonb language sql stable as $$
 select jsonb_build_object('id',b.id,'code',b.code,'film',f.title,'time',s.time_label,'date',s.show_date,
  'hall',h.name,'total',b.total,'status',b.status,'tender',b.tender,'adult',b.adult_count,'child',b.child_count,
  'seats',(select jsonb_agg(t.label order by t.row_index,t.col_index) from public.booking_seats bs
    join public.seats t on t.id=bs.seat_id where bs.booking_id=b.id))
 from public.shows s join public.films f on f.id=s.film_id and f.organization_id=b.organization_id
 join public.halls h on h.id=s.hall_id and h.organization_id=b.organization_id
 where s.id=b.show_id and s.organization_id=b.organization_id
$$;
create function public.customer_ticket(p_code text) returns jsonb
language sql stable security definer set search_path='' as $$
 select cs.receipt(b) from public.bookings b where b.code=p_code and
 (b.user_id=auth.uid() or exists(select 1 from public.organization_members m
 join public.organizations o on o.id=m.organization_id and o.active
 where m.user_id=auth.uid() and m.organization_id=b.organization_id and m.revoked_at is null))
$$;
revoke all on function public.customer_ticket from public,anon;
grant execute on function public.customer_ticket to authenticated;

create function cs.reserve(org uuid, film text, showing text, adults int, children int,
 labels text[], method text default null, guest text default null, mobile text default null, request uuid default null)
returns jsonb language plpgsql as $$
declare
 hall public.halls; seat public.seats; b public.bookings; amount int:=0; cost int;
 seat_ids text[]:='{}'; contact text; i int;
begin
 if auth.uid() is null or adults is null or children is null or adults<0 or children<0 or
   coalesce(cardinality(labels),0) not between 1 and 8 or cardinality(labels)<>adults+children then
   raise exception 'Choose one to eight seats and matching tickets.';
 end if;
 if method is not null then
  perform cs.staff(org,array['counter']);
  if method not in ('cash','card') or request is null or length(guest)>80 or length(mobile)>24 then
   raise exception 'Check the payment record and guest details.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(request::text,0));
  select * into b from public.bookings where request_id=request and organization_id=org and sold_by=auth.uid();
  if found then return cs.receipt(b); end if;
 else
  select email into strict contact from auth.users where id=auth.uid();
 end if;
 select h.* into hall from public.shows s join public.halls h on h.id=s.hall_id
 join public.films f on f.id=s.film_id join public.organizations o on o.id=s.organization_id and o.active
 where s.id=showing and s.organization_id=org and f.organization_id=org and h.organization_id=org
 and (method is not null or s.film_id=film) and s.show_date>=cs.today() and s.active and not s.cancelled
 and h.active and f.active and not f.hidden for share of s,h,f;
 if not found then raise exception 'This screening is unavailable.'; end if;
 for i in 1..cardinality(labels) loop
  select * into seat from public.seats where hall_id=hall.id and label=labels[i];
  if not found then raise exception 'Unknown seat.'; end if;
  cost := (hall.prices->(case when seat.seat_type='P' then 'P' else 'S' end)
    ->>(case when i<=adults then 'adult' else 'child' end))::int;
  if cost is null or cost<=0 then raise exception 'Check hall pricing.'; end if;
  amount := amount+cost;
  seat_ids:=array_append(seat_ids,seat.id);
 end loop;
 insert into public.bookings(organization_id,user_id,email,code,show_id,total,adult_count,child_count,
   sold_by,guest_name,phone,tender,request_id,payment_status,paid_at)
 values(org,case when method is null then auth.uid() end,coalesce(contact,''),
   'CS-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),showing,amount,adults,children,
   case when method is not null then auth.uid() end,guest,mobile,method,request,
   case when method is null then 'not_required' else 'paid' end,
   case when method is not null then now() end) returning * into b;
 insert into public.booking_seats(booking_id,show_id,seat_id)
 select b.id,showing,id from unnest(seat_ids) id order by 3;
 if method is not null then
  perform cs.log(org,'sale','bookings',b.id::text,jsonb_build_object('total',amount,'method',method));
 end if;
 return cs.receipt(b);
exception when unique_violation then raise unique_violation using message='A seat was just taken. Choose another.';
end $$;

create or replace function public.create_booking(p_film_id text,p_show_id text,p_adult int,p_child int,p_seat_ids text[],p_email text)
returns jsonb language sql security definer set search_path='' as $$
 select cs.reserve((select organization_id from public.shows where id=p_show_id),
   p_film_id,p_show_id,p_adult,p_child,p_seat_ids)
$$;
revoke all on function public.create_booking from public,anon;
grant execute on function public.create_booking to authenticated;

create function public.desk(p_org uuid, op text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 staff_role text; b public.bookings; s public.shows; reason text; items jsonb;
 term text:=lower(trim(coalesce(args->>'q','')));
begin
 staff_role:=cs.staff(p_org,array['counter','manager','owner']);
 if op='dashboard' or (op='sales' and staff_role='counter') then
  select jsonb_agg(row_to_json(x) order by x.show_date,x.starts_at,x.time_label) into items from (
    select sh.id,sh.show_date,sh.starts_at,sh.time_label,f.title,h.name,h.rows,h.prices,
      (select count(*) from public.seats t where t.hall_id=h.id) capacity,
      public.seat_availability(p_org,sh.id) taken,
      (select count(*) from public.bookings bk where bk.show_id=sh.id and bk.organization_id=p_org
       and bk.checked_in_at is not null) checkins
    from public.shows sh join public.films f on f.id=sh.film_id and f.organization_id=p_org
    join public.halls h on h.id=sh.hall_id and h.organization_id=p_org
    where sh.organization_id=p_org and sh.active and not sh.cancelled
    and (case when op='dashboard' then sh.show_date=cs.today()
      else sh.show_date>=cs.today() and h.active and f.active and not f.hidden end)
  ) x;
  return jsonb_build_object('items',coalesce(items,'[]'),'today',cs.today());
 elsif op='sell' and staff_role='counter' then
  if args->>'method' is null then raise exception 'Select cash or card.'; end if;
  return cs.reserve(p_org,null,args->>'show',(args->>'adult')::int,(args->>'child')::int,
    array(select jsonb_array_elements_text(args->'seats')),args->>'method',args->>'name',
    args->>'phone',(args->>'request')::uuid);
 elsif op='bookings' then
  select jsonb_agg(x.item) into items from (
    select cs.receipt(bk)||jsonb_build_object('email',bk.email,'name',coalesce(bk.guest_name,p.name),
      'phone',coalesce(bk.phone,p.mobile)) item
    from public.bookings bk left join public.profiles p on p.id=bk.user_id
    where bk.organization_id=p_org and (term='' or strpos(lower(bk.code),term)>0 or
     strpos(lower(bk.email),term)>0 or strpos(coalesce(bk.phone,p.mobile),term)>0)
    order by bk.created_at desc limit 100
  ) x;
  return jsonb_build_object('items',coalesce(items,'[]'));
 elsif op in ('validate','checkin') then
  select * into b from public.bookings where organization_id=p_org and code=upper(trim(args->>'code')) for update;
  if not found then raise exception 'Ticket not found in this cinema.'; end if;
  select * into s from public.shows where id=b.show_id and organization_id=p_org for share;
  reason:=case when s.id is null or s.cancelled or not s.active or b.cancelled then 'This screening or booking was cancelled.'
    when b.checked_in_at is not null then 'This ticket has already been checked in.'
    when b.status not in ('confirmed','paid') or b.payment_status not in ('not_required','paid') then 'Ticket is not confirmed.'
    when s.show_date<>cs.today() then 'This ticket is for another date.' end;
  if reason is not null then raise exception '%',reason; end if;
  if op='checkin' then
   update public.bookings set checked_in_at=now(),checked_in_by=auth.uid(),status='checked_in'
    where id=b.id and organization_id=p_org returning * into b;
   perform cs.log(p_org,'check_in','bookings',b.id::text);
  end if;
  return cs.receipt(b);
 end if;
 raise insufficient_privilege using message='Access denied.';
end $$;
revoke all on function public.desk from public,anon;
grant execute on function public.desk to authenticated;
