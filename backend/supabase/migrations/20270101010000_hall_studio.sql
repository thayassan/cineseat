-- Each published revision owns immutable seats. Shows retain their original hall FK.
alter table public.halls add column family text, add column revision int not null default 1,
 add column effective date, add column specs jsonb not null default '{}';
create unique index hall_revisions on public.halls(organization_id,coalesce(family,id),revision);
alter table public.shows add column fares jsonb;
alter table public.seats drop constraint seats_seat_type_check;
alter table public.seats add constraint seats_seat_type_check check(seat_type in ('S','P','W','V','R','C','X'));
create table cs.hall_blocks(
 id uuid primary key default gen_random_uuid(), hall text references public.halls(id),
 label text not null, first_day date not null,last_day date not null, reason text not null,
 state text not null default 'blocked',check(first_day<=last_day));
alter table cs.hall_blocks enable row level security;
revoke all on cs.hall_blocks from public,anon,authenticated;

create or replace function cs.populate(h public.halls) returns void language sql as $$
 insert into public.seats(id,hall_id,row_index,col_index,seat_type,label)
 select h.id||':'||label,h.id,r-1,c,kind,label from (
  select r,c,substr(h.rows[r],c,1) kind,
    coalesce(nullif(substr(h.specs->>'letters',r,1),''),chr(64+r))||
    row_number() over(partition by r order by case when h.specs->>'reverse'='true' then -c else c end) label
    from generate_subscripts(h.rows,1) r cross join lateral generate_series(1,length(h.rows[r])) c
    where substr(h.rows[r],c,1) in ('S','P','W','V','R','C','X')
 ) cells on conflict do nothing
$$;

create function cs.blocked(h text,d date,l text) returns boolean language sql stable set search_path='' as $$
 select exists(select from cs.hall_blocks where hall=h and label=l and d between first_day and last_day and state='blocked')
$$;
create or replace function public.seat_availability(p_org uuid,p_show text) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(t.label),'[]') from public.shows s join public.seats t on t.hall_id=s.hall_id
 where s.organization_id=p_org and s.id=p_show and (t.seat_type='X' or cs.blocked(s.hall_id,s.show_date,t.label)
 or exists(select from public.booking_seats bs where bs.show_id=s.id and bs.seat_id=t.id and not bs.released))
$$;

create function cs.check_rates(r jsonb,rows_in text[]) returns void language plpgsql set search_path='' as $$
declare k text; f text;
begin
 if jsonb_typeof(r) is distinct from 'object' then raise exception 'Enter ticket prices.'; end if;
 foreach k in array array['S','P','V','R','C'] loop
  if k in ('S','P') or position(k in array_to_string(rows_in,''))>0 or r?k then
   foreach f in array array['adult','child'] loop
    if jsonb_typeof(r->k->f) is distinct from 'number' or (r->k->>f)!~'^[1-9][0-9]{0,6}$' or (r->k->>f)::int>1000000 then
     raise exception 'Enter whole ticket prices from 1 to 1,000,000.'; end if;
   end loop;
  end if;
 end loop;
end $$;

-- Serialise scheduling across all revisions, including legacy shows with incomplete times.
create function cs.check_slot(room public.halls,day date,clock_time time,mins int,ignore_id text)
returns void language plpgsql set search_path='' as $$
declare stamp timestamptz:=(day+clock_time) at time zone 'Asia/Colombo';
begin
 if exists(select from public.shows s join public.halls h on h.id=s.hall_id
  where h.organization_id=room.organization_id and coalesce(h.family,h.id)=coalesce(room.family,room.id)
   and s.active and not s.cancelled and s.id is distinct from ignore_id
   and tstzrange(coalesce(s.starts_at,(s.show_date+s.time_label::time) at time zone 'Asia/Colombo'),
     coalesce(s.ends_at,((s.show_date+1)::timestamp at time zone 'Asia/Colombo')),'[)')
   && tstzrange(stamp,stamp+mins*interval '1 min','[)'))
 then raise exception 'That hall already has an overlapping screening or an unknown end time.'; end if;
end $$;

create or replace function cs.reserve(org uuid, film text, showing text, adults int, children int,
 labels text[], method text default null, guest text default null, mobile text default null, request uuid default null)
returns jsonb language plpgsql as $$
declare
 hall public.halls; seat public.seats; b public.bookings; amount int:=0; cost int;
 day date; rates jsonb; seat_ids text[]:='{}'; contact text; i int;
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
 select show_date,coalesce(fares,hall.prices) into day,rates from public.shows where id=showing;
 for i in 1..cardinality(labels) loop
  select * into seat from public.seats where hall_id=hall.id and label=labels[i];
  if not found then raise exception 'Unknown seat.'; end if;
  if seat.seat_type='X' or cs.blocked(hall.id,day,seat.label) then raise exception 'This seat is unavailable.'; end if;
  if seat.seat_type='C' and not exists(select from public.seats mate where mate.hall_id=hall.id
    and mate.row_index=seat.row_index and mate.seat_type='C' and mate.label=any(labels)
    and mate.col_index=seat.col_index+case when mod((select count(*) from public.seats z where z.hall_id=hall.id and z.row_index=seat.row_index and z.seat_type='C' and z.col_index<seat.col_index),2)=0 then 1 else -1 end)
  then raise exception 'Select both seats in the couple pair.'; end if;
  cost := (rates->(case when seat.seat_type='W' then 'S' else seat.seat_type end)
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

alter function public.manage_cinema(uuid,text,jsonb) set schema cs;
revoke all on function cs.manage_cinema from public,anon,authenticated;

create function public.manage_cinema(p_org uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 role_in text; room public.halls; prev public.halls; showing public.shows;
 target text:=nullif(args->>'id',''); act text:=args->>'action'; family_id text;
 rates jsonb:=args->'prices'; cfg jsonb:=coalesce(args->'specs','{}'); layout text[];
 result jsonb; entries jsonb; entry jsonb; day date; mins int; day_end date;
 stamp timestamptz; letters text; vid text; lock_id text; ticket uuid; oldseat public.seats; newseat public.seats;
begin
 if op='hall' and act='request' then role_in:=cs.staff(p_org,array['counter','manager','owner']);
 else role_in:=cs.staff(p_org,array['manager','owner']); end if;
 if op not in ('halls','hall','shows','show','pricing','price') then return cs.manage_cinema(p_org,op,args); end if;
 if op in ('halls','pricing','shows') then
  select coalesce(jsonb_agg(to_jsonb(h) order by h.name,h.revision desc),'[]') into entries
  from public.halls h where h.organization_id=p_org and (op='halls' or (op='pricing' or h.active)
   and not exists(select from public.halls newer where newer.organization_id=p_org and newer.family=coalesce(h.family,h.id) and newer.revision>h.revision));
  if op='pricing' then return jsonb_build_object('items',entries); end if;
  result:=cs.manage_cinema(p_org,'shows','{}');
  if op='shows' then return result||jsonb_build_object('halls',entries); end if;
  return jsonb_build_object('items',entries,'today',cs.today(),'shows',result->'items',
    'films',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'runtime',runtime,'meta',meta) order by title),'[]') from public.films where organization_id=p_org and active and not hidden),
    'blocks',(select coalesce(jsonb_agg(to_jsonb(b)),'[]') from cs.hall_blocks b join public.halls h on h.id=b.hall where h.organization_id=p_org and b.state<>'released'),
    'sales',(select coalesce(jsonb_object_agg(x.show_id,to_jsonb(x)),'{}') from (
     select b.show_id,sum(b.total) revenue,sum(b.adult_count+b.child_count) sold from public.bookings b where b.organization_id=p_org and not b.cancelled group by b.show_id)x));
 end if;
 perform pg_advisory_xact_lock(hashtextextended('hall:'||p_org::text,0));
 if op='show' and act='cancel' then return cs.manage_cinema(p_org,op,args); end if;
 if op='show' then lock_id:=args->>'hall'; else lock_id:=target; end if;
 if lock_id is not null then
  select * into prev from public.halls where id=lock_id and organization_id=p_org for update;
  if not found then raise exception 'Hall not found.'; end if;
  family_id:=coalesce(prev.family,prev.id);
 end if;
 if op='price' then
  result:=cs.manage_cinema(p_org,op,args);
  update public.halls set prices=prev.prices||prices where id=target;
  return result;
 elsif op='show' and act in ('save','bulk','move') then
  entries:=case when act='bulk' then args->'slots' else jsonb_build_array(args-'id'-'action') end;
  if coalesce(jsonb_array_length(entries),0) not between 1 and 120 then raise exception 'Choose 1–120 showtimes.'; end if;
  for entry in select * from jsonb_array_elements(entries) loop
   day:=(entry->>'date')::date; mins:=(entry->>'duration')::int;
   if day is null or day<cs.today() or mins is null or mins not between 1 and 720 or coalesce(entry->>'time','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$'
   then raise exception 'Check the date, time and duration.'; end if;
   select * into room from public.halls h where organization_id=p_org and coalesce(h.family,h.id)=family_id
     and active and (effective is null or effective<=day) order by revision desc limit 1 for update;
   if not found then raise exception 'No active layout for this date.'; end if;
   if room.specs?'formats' and not (room.specs->'formats'?coalesce(entry->>'format','2D')) then raise exception 'Unsupported screen format.'; end if;
   perform cs.check_slot(room,day,(entry->>'time')::time,mins,case when act='move' then target end);
   if act='move' then
    select * into showing from public.shows where id=target and organization_id=p_org and active and not cancelled for update;
    if not found or showing.starts_at is null or showing.starts_at<=now() or exists(select from public.bookings where show_id=target)
      then raise exception 'Only upcoming screenings without booking history can move.'; end if;
    if showing.ends_at is null or showing.ends_at-showing.starts_at<>mins*interval '1 minute' then raise exception 'Keep the original duration.'; end if;
    if showing.hall_id<>room.id or showing.show_date<>day then raise exception 'Move within the same hall and day.'; end if;
    stamp:=(day+(entry->>'time')::time) at time zone 'Asia/Colombo';
    if stamp<=now() then raise exception 'Choose a future time.'; end if;
    update public.shows set starts_at=stamp,ends_at=stamp+(showing.ends_at-showing.starts_at),time_label=entry->>'time' where id=target;
    perform cs.log(p_org,'move','show',target);
    return jsonb_build_object('id',target);
   end if;
   result:=cs.manage_cinema(p_org,'show',(entry-'id')||jsonb_build_object('hall',room.id,'action','save'));
   if entry?'fares' then
     perform cs.check_rates(entry->'fares',room.rows);
     update public.shows set fares=entry->'fares' where id=result->>'id';
   end if;
  end loop;
  return result||jsonb_build_object('count',jsonb_array_length(entries));
 elsif op='hall' and act='save' then
  if target is not null and not args?'rows' then return cs.manage_cinema(p_org,op,args); end if;
  if target is not null and (not prev.active or exists(select from public.halls where family=family_id and revision>prev.revision)) then raise exception 'Open the latest active layout.'; end if;
  layout:=array(select jsonb_array_elements_text(args->'rows'));
  if coalesce(length(trim(args->>'name')),0) not between 1 and 80 or args::text~'[<>]' or cardinality(layout) not between 1 and 26
    or exists(select from unnest(layout) r where r is null or r!~'^[SPWVRCX.]{1,40}$' or length(r)<>length(layout[1])
      or r!~'[SPWVRC]' or replace(r,'CC','') like '%C%') then raise exception 'Check hall name, equal row widths, sellable seats and adjacent couples.'; end if;
  if cfg?'reverse' and jsonb_typeof(cfg->'reverse')<>'boolean' then raise exception 'Invalid numbering.'; end if;
  letters:=cfg->>'letters';
  if letters is not null and (letters!~'^[A-Z]+$' or length(letters)<>cardinality(layout) or
    (select count(distinct c) from unnest(string_to_array(letters,null)) c)<>length(letters)) then raise exception 'Use one unique letter per row.'; end if;
  if jsonb_typeof(cfg)<>'object' or (cfg?'formats' and (jsonb_array_length(cfg->'formats')=0 or not cfg->'formats'<@'["2D","3D","IMAX","4DX"]'::jsonb)) then raise exception 'Check supported formats.'; end if;
  rates:=coalesce(rates,'{"S":{"adult":1400,"child":1100},"P":{"adult":1800,"child":1500}}');
  perform cs.check_rates(rates,layout);
  day:=coalesce((args->>'effective')::date,cs.today());
  if day<cs.today() or day<prev.effective then raise exception 'Choose today or a later revision date.'; end if;
  vid:=gen_random_uuid()::text;
  insert into public.halls(id,name,rows,prices,organization_id,family,revision,effective,specs)
    values(vid,trim(args->>'name'),layout,rates,p_org,coalesce(family_id,vid),coalesce(prev.revision,0)+1,day,cfg) returning * into room;
  perform cs.populate(room);
  perform cs.log(p_org,'layout','hall',vid,jsonb_build_object('revision',room.revision));
  return jsonb_build_object('id',vid);
 elsif op='hall' and target is not null then
  if act in ('archive','restore','delete') then
   if exists(select from public.shows s join public.halls h on h.id=s.hall_id where coalesce(h.family,h.id)=family_id
    and (act='delete' or (act='archive' and s.active and not s.cancelled and s.show_date>=cs.today())))
   then raise exception 'This hall has scheduled shows or screening history.'; end if;
   if act='delete' then
    if role_in<>'owner' then raise insufficient_privilege; end if;
    delete from public.halls h where organization_id=p_org and coalesce(h.family,h.id)=family_id;
   else
    update public.halls h set active=act='restore' where organization_id=p_org and coalesce(h.family,h.id)=family_id;
   end if;
  elsif act in ('block','request') then
   day:=(args->>'from')::date;day_end:=(args->>'until')::date;
   if day is null or day_end is null or day<cs.today() or day_end<day or coalesce(length(trim(args->>'reason')),0) not between 1 and 160
    or not exists(select from public.seats where hall_id=target and label=args->>'seat' and seat_type<>'X')
    then raise exception 'Check seat, maintenance dates and reason.'; end if;
   if exists(select from cs.hall_blocks where hall=target and label=args->>'seat' and first_day<=day_end and last_day>=day
      and (state='blocked' or (act='request' and state='requested')))
   then raise exception 'An overlapping maintenance entry already exists.'; end if;
   if act='block' and exists(select from public.shows s join public.booking_seats b on b.show_id=s.id join public.seats t on t.id=b.seat_id
     where s.hall_id=target and t.label=args->>'seat' and not b.released and s.show_date between day and day_end)
   then raise exception 'Seat booked. Relocate the ticket first.'; end if;
   if act='block' then
    update cs.hall_blocks set state='released' where hall=target and label=args->>'seat' and state='requested' and first_day>=day and last_day<=day_end;
   end if;
   insert into cs.hall_blocks(hall,label,first_day,last_day,reason,state) values(target,args->>'seat',day,day_end,args->>'reason',case when act='request' then 'requested' else 'blocked' end);
  elsif act='release' then
   update cs.hall_blocks set state='released' where hall=target and id=(args->>'block')::uuid;
   if not found then raise exception 'Block not found.'; end if;
  elsif act='relocate' then
   select * into oldseat from public.seats where hall_id=target and label=args->>'seat';
   select * into newseat from public.seats where hall_id=target and label=args->>'replacement';
   select * into showing from public.shows where id=args->>'show' and hall_id=target and active and not cancelled and starts_at>now() for update;
   if not found or oldseat.id is null or newseat.id is null or oldseat.seat_type<>newseat.seat_type or oldseat.seat_type in ('C','X')
    or cs.blocked(target,showing.show_date,newseat.label) then raise exception 'Choose a future show and available seat of the same type.'; end if;
   select b.id into ticket from public.bookings b join public.booking_seats bs on bs.booking_id=b.id
     where b.show_id=showing.id and b.code=args->>'code' and bs.seat_id=oldseat.id and not bs.released and not b.cancelled and b.checked_in_at is null for update of b;
   if not found then raise exception 'Check the ticket and original seat.'; end if;
   update public.booking_seats set seat_id=newseat.id where booking_id=ticket and seat_id=oldseat.id and not released;
  else raise exception 'Unknown hall action.'; end if;
  perform cs.log(p_org,act,'hall',target,args-'code');
  return jsonb_build_object('saved',true);
 end if;
 raise exception 'Unknown operation.';
end $$;
revoke all on function public.manage_cinema from public,anon;
grant execute on function public.manage_cinema to authenticated;
