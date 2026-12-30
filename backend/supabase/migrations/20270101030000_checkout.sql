-- Preserve explicit closing dates on existing shows. New schedules use channel offsets.
alter table public.shows
 add column online_minutes integer not null default 10 check (online_minutes between -120 and 120),
 add column counter_minutes integer not null default 15 check (counter_minutes between -120 and 120);

create function cs.cutoff(s public.shows,desk boolean default false) returns timestamptz
language sql stable set search_path='' as $$
 select least(s.sale_close,s.ends_at,
   coalesce(s.starts_at,(s.show_date+s.time_label::time) at time zone 'Asia/Colombo')
   +make_interval(mins=>case when desk then s.counter_minutes else s.online_minutes end),
   (s.show_date+1)::timestamp at time zone 'Asia/Colombo')
$$;
create function cs.channel_open(s public.shows,desk boolean) returns boolean
language sql stable set search_path='' as $$
 select s.active and not s.cancelled and not s.paused and (s.sale_open is null or s.sale_open<=now())
 and cs.cutoff(s,desk)>now()
$$;
create or replace function cs.sales_open(s public.shows) returns boolean language sql stable set search_path='' as $$
 select cs.channel_open(s,false)
$$;
create or replace function cs.guard_sales() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.shows s where s.id=new.show_id and cs.channel_open(s,new.sold_by is not null)
 and cs.cutoff(s,new.sold_by is not null)>clock_timestamp() for share;
 if not found then raise exception 'Sales are closed for this screening.'; end if;
 return new;
end $$;

create table cs.checkout_holds(
 id uuid primary key default gen_random_uuid(), customer uuid not null references auth.users(id) on delete cascade,
 screening text not null references public.shows(id) on delete cascade,
 labels text[] not null, adults int not null, children int not null,
 expires timestamptz not null, revision text not null, prices jsonb not null,
 unique(customer,screening)
);
create index checkout_live on cs.checkout_holds(screening,expires);
alter table cs.checkout_holds enable row level security;
revoke all on cs.checkout_holds from public,anon,authenticated;

-- Every allocator, including counter sales, transfers and maintenance relocations,
-- shares the show lock with the checkout transaction.
create function cs.protect_hold() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.released then return new; end if;
 perform 1 from public.shows where id=new.show_id for share;
 if exists(select from cs.checkout_holds h join public.seats t on t.id=new.seat_id
    where h.screening=new.show_id and h.expires>clock_timestamp() and t.label=any(h.labels))
 then raise exception 'A selected seat is reserved by another checkout.'; end if;
 return new;
end $$;
create trigger protect_checkout before insert or update of seat_id,show_id,released on public.booking_seats
for each row execute function cs.protect_hold();

create or replace function public.seat_availability(p_org uuid,p_show text) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(t.label),'[]') from public.shows s join public.seats t on t.hall_id=s.hall_id
 where s.organization_id=p_org and s.id=p_show and (t.seat_type='X' or cs.blocked(s.hall_id,s.show_date,t.label)
 or exists(select from cs.checkout_holds h where h.screening=s.id and h.expires>now() and t.label=any(h.labels))
 or exists(select from public.booking_seats bs where bs.show_id=s.id and bs.seat_id=t.id and not bs.released))
$$;
create function public.online_shows(p_org uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'film_id',s.film_id,'hall_id',s.hall_id,
 'show_date',s.show_date,'time_label',s.time_label,'audio',s.audio,'subtitles',s.subtitles,'format',s.format,
 'fares',s.fares,'deadline',cs.cutoff(s),'starts_at',s.starts_at) order by s.show_date,s.starts_at),'[]')
 from public.shows s where s.organization_id=p_org and cs.sales_open(s)
$$;
create function public.checkout_status(p_org uuid,p_show text) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('taken',public.seat_availability(p_org,p_show),'now',now(),
 'deadline',cs.cutoff(s),'open',cs.sales_open(s)) from public.shows s
 where s.id=p_show and s.organization_id=p_org
$$;
grant execute on function public.online_shows,public.checkout_status to anon,authenticated,service_role;

create function public.checkout(p_org uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid(); s public.shows; h cs.checkout_holds; room public.halls;
 requested text[]; rev text; result jsonb; stamp timestamptz; rates jsonb; availability jsonb;
 a integer:=(args->>'adult')::integer; c integer:=(args->>'child')::integer;
begin
 if uid is null then raise insufficient_privilege; end if;
 select sh.* into s from public.shows sh where sh.id=args->>'show' and sh.organization_id=p_org for update;
 if not found then raise exception 'Screening unavailable.'; end if;
 select xmin::text into rev from public.shows where id=s.id;
 if op='release' then
   delete from cs.checkout_holds where customer=uid and screening=s.id and id=(args->>'hold')::uuid;
   return jsonb_build_object('released',true);
 end if;
 stamp:=clock_timestamp();
 if not cs.sales_open(s) or cs.cutoff(s)<=stamp then raise exception 'Sales are closed for this screening.'; end if;
 select * into room from public.halls where id=s.hall_id and active and organization_id=p_org for share;
 if not found or s.film_id is distinct from args->>'film' or s.hall_id is distinct from args->>'hall'
 or not exists(select from public.films f where f.id=s.film_id and f.active and not f.hidden)
 then raise exception 'Screening changed. Choose another showtime.'; end if;
 rates:=coalesce(s.fares,room.prices);
 requested:=array(select jsonb_array_elements_text(args->'seats'));
 if a is null or c is null or a<0 or c<0 or a+c not between 1 and 8 or cardinality(requested)<>a+c
 or (select count(*) from public.seats where hall_id=s.hall_id and label=any(requested) and seat_type<>'X'
 and not cs.blocked(s.hall_id,s.show_date,label))<>a+c
 then raise exception 'Select available seats for every ticket.'; end if;
 delete from cs.checkout_holds where (screening=s.id or customer=uid) and expires<=stamp;
 select * into h from cs.checkout_holds where screening=s.id and customer=uid;
 if op='reserve' then
   if h.id is null or h.labels<>requested or h.adults<>a or h.children<>c or h.revision<>rev or h.prices<>rates then
     delete from cs.checkout_holds where id=h.id;
     availability:=public.seat_availability(p_org,s.id);
     if availability ?| requested then raise exception 'Some seats are no longer available.'; end if;
     insert into cs.checkout_holds(customer,screening,labels,adults,children,expires,revision,prices)
       values(uid,s.id,requested,a,c,least(stamp+interval '5 minutes',cs.cutoff(s)),rev,rates) returning * into h;
   end if;
   return jsonb_build_object('hold',h.id,'expires',h.expires,'now',clock_timestamp(),'prices',rates,
    'deadline',cs.cutoff(s),'email',(select email from auth.users where id=uid),
    'name',(select name from public.profiles where id=uid),'mobile',(select mobile from public.profiles where id=uid));
 elsif op='confirm' then
   if h.id is null or h.id is distinct from (args->>'hold')::uuid or h.labels<>requested
    or h.adults<>a or h.children<>c or h.expires<=clock_timestamp() or h.revision<>rev or h.prices<>rates
   then raise exception 'Reservation expired or screening changed. Review seats again.'; end if;
   delete from cs.checkout_holds where id=h.id;
   result:=cs.reserve(p_org,s.film_id,s.id,a,c,requested);
   update public.bookings set guest_name=nullif(left(trim(args->>'name'),60),''),
    phone=nullif(left(trim(args->>'mobile'),24),'') where id=(result->>'id')::uuid;
   return result;
 end if;
 raise exception 'Unknown checkout operation.';
end $$;
revoke all on function public.checkout from public,anon;
grant execute on function public.checkout to authenticated;

-- Existing staff operations with per-channel closing times.
create or replace function public.manage_cinema(p_org uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s public.shows; room public.halls; act text:=args->>'action'; target text:=args->>'id';
 r jsonb; entry jsonb; day date; stamp timestamptz; mins int; batch uuid:=gen_random_uuid(); first_id text;
begin
 if op not in ('shows','show') then return cs.hall_manager(p_org,op,args); end if;
 perform cs.staff(p_org,array['manager','owner']);
 if op='shows' then
  if target is not null then
   select * into s from public.shows where id=target and organization_id=p_org;
   if not found then raise exception 'Unknown screening.'; end if;
   return jsonb_build_object('version',(select xmin::text from public.shows where id=s.id),
    'followup',(select coalesce(jsonb_agg(to_jsonb(w)),'[]') from cs.show_followup w where w.show_id=s.id and closed_at is null),
    'taken',public.seat_availability(p_org,s.id),'bookings',(
    select coalesce(jsonb_agg(cs.receipt(b)||jsonb_build_object('checked',b.checked_in_at is not null,'payment',b.payment_status,'contact',coalesce(nullif(b.email,''),b.phone)) order by b.created_at),'[]')
    from public.bookings b where b.organization_id=p_org and b.show_id=s.id and not b.cancelled));
  end if;
  return jsonb_build_object('today',cs.today(),
   'films',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'runtime',runtime,'poster',poster) order by title),'[]') from public.films where organization_id=p_org and active and not hidden),
   'halls',(select coalesce(jsonb_agg(to_jsonb(h) order by h.revision desc,h.name),'[]') from public.halls h where h.organization_id=p_org),
   'items',(select coalesce(jsonb_agg(to_jsonb(sh)||jsonb_build_object('film',f.title,'hall',h.name,'version',sh.xmin::text,'selling',cs.sales_open(sh),
      'history',stats.n>0,'sold',stats.sold,'value',stats.val,'capacity',(select count(*) from public.seats t where t.hall_id=h.id and t.seat_type<>'X' and not cs.blocked(h.id,sh.show_date,t.label)))
      order by sh.show_date,sh.starts_at),'[]')
    from public.shows sh join public.films f on f.id=sh.film_id join public.halls h on h.id=sh.hall_id
    cross join lateral (select count(*) n,coalesce(sum(adult_count+child_count) filter(where not cancelled),0) sold,
      coalesce(sum(total) filter(where not cancelled),0) val from public.bookings b where b.show_id=sh.id and b.organization_id=p_org) stats
    where sh.organization_id=p_org and sh.show_date>=cs.today()-31 and f.organization_id=p_org and h.organization_id=p_org));
 end if;
 perform pg_advisory_xact_lock(hashtextextended('hall:'||p_org::text,0));
 if act='move' then
  select * into s from public.shows where organization_id=p_org and id=target for update;
  r:=cs.hall_manager(p_org,op,args);
  if s.sale_close=s.starts_at then update public.shows set sale_close=starts_at where id=target; end if;
  if exists(select from public.shows where id=target and (sale_open>=starts_at or least(cs.cutoff(shows),cs.cutoff(shows,true))<=greatest(sale_open,now()))) then raise exception 'Review sales hours in Shows.'; end if;
  return r;
 end if;
 if act='finish' then
  update cs.show_followup w set closed_at=now() from public.shows sh
  where w.show_id=sh.id and sh.organization_id=p_org and sh.id=target and w.id=(args->>'task')::uuid and w.closed_at is null
   and (w.kind='waitlist' or cs.staff(p_org,array['owner'])='owner');
  if not found then raise exception 'Follow-up unavailable.'; end if;
  perform cs.log(p_org,'finish','show',target,jsonb_build_object('task',args->>'task'));
  return jsonb_build_object('saved',true);
 end if;
 if act='series' then
  if coalesce(jsonb_array_length(args->'slots'),0) not between 1 and 120 then raise exception 'Check series size.'; end if;
  for entry in select * from jsonb_array_elements(args->'slots') loop
   if not entry?'version' then raise exception 'Refresh before editing.'; end if;
   r:=public.manage_cinema(p_org,'show',entry||jsonb_build_object('action','edit'));
  end loop;
  return r;
 end if;
 if act='plan' then
  if coalesce(jsonb_array_length(args->'slots'),0) not between 1 and 120 then raise exception 'Choose 1–120 showtimes.'; end if;
  for entry in select * from jsonb_array_elements(args->'slots') loop
   if ((entry->>'date')::date+(entry->>'time')::time) at time zone 'Asia/Colombo'<=now() then raise exception 'Choose future showtimes.'; end if;
   r:=cs.hall_manager(p_org,'show',entry||jsonb_build_object('id',null,'action','save'));
   first_id:=coalesce(first_id,r->>'id');
   update public.shows set series=batch,paused=coalesce((entry->>'paused')::boolean,false),
    sale_open=(entry->>'open')::timestamptz,sale_close=(entry->>'close')::timestamptz,
    online_minutes=coalesce((entry->>'onlineMinutes')::int,10),counter_minutes=coalesce((entry->>'counterMinutes')::int,15)
    where id=r->>'id' returning * into s;
   if least(cs.cutoff(s),cs.cutoff(s,true))<=greatest(s.sale_open,now()) then raise exception 'Check the sales window.'; end if;
  end loop;
  return jsonb_build_object('id',first_id,'count',jsonb_array_length(args->'slots'));
 end if;
 if act not in ('edit','pause','resume','transfer','cancel','resolve','waitlist','rates','window') then return cs.hall_manager(p_org,op,args); end if;
 select sh.* into s from public.shows sh where sh.id=target and sh.organization_id=p_org and sh.active and not sh.cancelled
 and ((act='cancel' and not args?'version') or sh.xmin::text=args->>'version') for update;
 if not found then raise exception 'Screening changed. Refresh and try again.'; end if;
 if act='cancel' then
  r:=cs.hall_manager(p_org,op,args);
  if args?'reason' then perform cs.log(p_org,'reason','show',target,jsonb_build_object('reason',left(args->>'reason',300))); end if;
  return r;
 end if;
 if coalesce(s.starts_at,(s.show_date+s.time_label::time) at time zone 'Asia/Colombo')<=now() then raise exception 'Choose an upcoming show.'; end if;
 if act='window' then
  update public.shows set online_minutes=(args->>'onlineMinutes')::int,counter_minutes=(args->>'counterMinutes')::int,
   sale_close=(args->>'close')::timestamptz where id=target returning * into s;
  if least(cs.cutoff(s),cs.cutoff(s,true))<=greatest(s.sale_open,now()) then raise exception 'Choose a future sales cutoff after opening.'; end if;
  perform cs.log(p_org,'window','show',target,args);
  return jsonb_build_object('saved',true);
 end if;
 if act='waitlist' then
  if coalesce(length(trim(args->>'contact')),0) not between 3 and 120 then raise exception 'Check customer contact.'; end if;
  insert into cs.show_followup(show_id,kind,contact) values(target,'waitlist',trim(args->>'contact'));
  perform cs.log(p_org,'waitlist','show',target);
  return jsonb_build_object('saved',true);
 end if;
 if act='rates' then
  if args?'fares' then
   select * into room from public.halls where id=s.hall_id;
   perform cs.check_rates(args->'fares',room.rows);
  end if;
  update public.shows set fares=args->'fares' where id=target;
  perform cs.log(p_org,'rates','show',target,args);
  return jsonb_build_object('saved',true);
 end if;
 if act='transfer' then return cs.transfer_ticket(p_org,s,args); end if;
 if act='resolve' then
  perform 1 from public.bookings where organization_id=p_org and show_id=s.id and id=(args->>'booking')::uuid for update;
  if not found or not s.paused or args->>'accepted' is distinct from 'true' then raise exception 'Pause sales and confirm customer agreement first.'; end if;
  r:=cs.hall_manager(p_org,'cancel',jsonb_build_object('id',args->>'booking'));
  insert into cs.show_followup(show_id,kind,contact,booking_id,amount)
   select target,'refund',coalesce(nullif(email,''),nullif(phone,''),code),id,total from public.bookings
    where id=(args->>'booking')::uuid and payment_status='paid';
  return r;
 elsif act in ('pause','resume') then
  update public.shows set paused=act='pause' where id=target;
 elsif act='edit' then
  if exists(select from public.bookings where show_id=target) then raise exception 'Booking history protected. Transfer active tickets instead.'; end if;
  day:=(args->>'date')::date; mins:=(args->>'duration')::int;
  if day is null or mins is null or mins not between 1 and 720 or coalesce(args->>'time','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or coalesce(args->>'format','') not in ('2D','3D','IMAX','4DX') or length(args->>'audio')>40 or length(args->>'subtitles')>40 or args::text~'[<>]'
  then raise exception 'Check screening details.'; end if;
  stamp:=(day+(args->>'time')::time) at time zone 'Asia/Colombo';
  if stamp<=now() then raise exception 'Choose a future time.'; end if;
  perform 1 from public.films where id=args->>'film' and organization_id=p_org and active and not hidden for share;
  if not found then raise exception 'Film unavailable.'; end if;
  select h.* into room from public.halls h join public.halls base on base.id=args->>'hall' and base.organization_id=p_org
   where h.organization_id=p_org and coalesce(h.family,h.id)=coalesce(base.family,base.id) and h.active
   and (h.effective is null or h.effective<=day) order by h.revision desc limit 1 for update of h;
  if not found or (room.specs?'formats' and not (room.specs->'formats'?(args->>'format'))) then raise exception 'Check hall and format.'; end if;
  perform cs.check_slot(room,day,(args->>'time')::time,mins,target);
  if args?'fares' then perform cs.check_rates(args->'fares',room.rows); end if;
  update public.shows set film_id=args->>'film',hall_id=room.id,show_date=day,time_label=args->>'time',
   starts_at=stamp,ends_at=stamp+mins*interval '1 minute',audio=args->>'audio',subtitles=args->>'subtitles',
   format=args->>'format',fares=args->'fares',sale_open=(args->>'open')::timestamptz,sale_close=(args->>'close')::timestamptz,
    online_minutes=coalesce((args->>'onlineMinutes')::int,10),counter_minutes=coalesce((args->>'counterMinutes')::int,15)
   where id=target returning * into s;
  if least(cs.cutoff(s),cs.cutoff(s,true))<=greatest(s.sale_open,now()) then raise exception 'Check sales hours.'; end if;
 else raise exception 'Unknown action.'; end if;
 perform cs.log(p_org,act,'show',target,args);
 return jsonb_build_object('id',target);
end $$;
revoke all on function public.manage_cinema from public,anon;
grant execute on function public.manage_cinema to authenticated;

create or replace function public.desk(p_org uuid, op text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 staff_role text; b public.bookings; s public.shows; reason text; items jsonb;
 term text:=lower(trim(coalesce(args->>'q','')));
begin
 staff_role:=cs.staff(p_org,array['counter','manager','owner']);
 if op='dashboard' or (op='sales' and staff_role='counter') then
  select jsonb_agg(row_to_json(x) order by x.show_date,x.starts_at,x.time_label) into items from (
    select sh.id,sh.show_date,sh.starts_at,sh.time_label,f.title,sh.hall_id,h.name,h.rows,h.specs,coalesce(sh.fares,h.prices) prices,
      (select count(*) from public.booking_seats bs where bs.show_id=sh.id and not bs.released) sold,
      (select count(*) from public.seats t where t.hall_id=h.id) capacity,
      public.seat_availability(p_org,sh.id) taken,
      (select count(*) from public.bookings bk where bk.show_id=sh.id and bk.organization_id=p_org
       and bk.checked_in_at is not null) checkins
    from public.shows sh join public.films f on f.id=sh.film_id and f.organization_id=p_org
    join public.halls h on h.id=sh.hall_id and h.organization_id=p_org
    where sh.organization_id=p_org and sh.active and not sh.cancelled
    and (case when op='dashboard' then sh.show_date=cs.today()
      else cs.channel_open(sh,true) and sh.show_date>=cs.today() and h.active and f.active and not f.hidden end)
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
