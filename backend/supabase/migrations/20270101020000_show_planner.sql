-- Sales can be stopped without invalidating tickets, check-in or conflict detection.
alter table public.shows add column paused boolean not null default false,
 add column sale_open timestamptz, add column sale_close timestamptz,
 add column series uuid;
-- Staff-only follow-up records. A record of a repayment is never a payment instruction.
create table cs.show_followup(
 id uuid primary key default gen_random_uuid(),show_id text not null references public.shows(id),
 kind text not null check(kind in ('waitlist','refund')),contact text not null,
 booking_id uuid unique references public.bookings(id),amount integer,closed_at timestamptz);
alter table cs.show_followup enable row level security;
revoke all on cs.show_followup from public,anon,authenticated;
create function cs.sales_open(s public.shows) returns boolean language sql stable set search_path='' as $$
 select s.active and not s.cancelled and not s.paused and (s.sale_open is null or s.sale_open<=now())
 and (s.sale_close is null or s.sale_close>now())
$$;
create function cs.guard_sales() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.shows s where s.id=new.show_id and cs.sales_open(s) for share;
 if not found then raise exception 'Sales are closed for this screening.'; end if;
 return new;
end $$;
create trigger check_sales before insert on public.bookings for each row execute function cs.guard_sales();

alter function public.manage_cinema(uuid,text,jsonb) rename to hall_manager;
alter function public.hall_manager(uuid,text,jsonb) set schema cs;
revoke all on function cs.hall_manager from public,anon,authenticated;

-- Map each seat by category and retain the ticket identity, payment and owner.
create function cs.transfer_ticket(org uuid,src public.shows,a jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare dst public.shows; b public.bookings; labels text[]; old_ids text[]; new_ids text[];
begin
 select * into dst from public.shows where organization_id=org and id=a->>'destination' and xmin::text=a->>'destinationVersion' for update;
 if not found or dst.id=src.id or dst.film_id<>src.film_id or not cs.sales_open(dst)
   or coalesce(dst.starts_at,(dst.show_date+dst.time_label::time) at time zone 'Asia/Colombo')<=now()
   or not exists(select from public.halls h where h.id=dst.hall_id and h.organization_id=org and h.active)
 then raise exception 'Select another open future screening of the same film.'; end if;
 select * into b from public.bookings where id=(a->>'booking')::uuid and organization_id=org
  and show_id=src.id and not cancelled and checked_in_at is null and status in ('confirmed','paid') for update;
 if not found or a->>'accepted' is distinct from 'true' then raise exception 'Check ticket eligibility and customer agreement.'; end if;
 labels:=array(select jsonb_array_elements_text(a->'seats'));
 select array_agg(t.id order by t.id) into old_ids from public.booking_seats bs join public.seats t on t.id=bs.seat_id
 where bs.booking_id=b.id and bs.show_id=src.id and not bs.released;
 select array_agg(t.id order by t.id) into new_ids from public.seats t where t.hall_id=dst.hall_id and t.label=any(labels)
 and t.seat_type<>'X' and not cs.blocked(dst.hall_id,dst.show_date,t.label);
 if cardinality(labels)<>b.adult_count+b.child_count or cardinality(new_ids) is distinct from cardinality(labels)
 or cardinality(old_ids) is distinct from cardinality(labels) or cardinality(labels)=0
 or exists(select seat_type from public.seats where id=any(old_ids) except all select seat_type from public.seats where id=any(new_ids))
 then raise exception 'Match the original number and types of seats. Check maintenance blocks.'; end if;
 if exists(select from public.seats t where t.id=any(new_ids) and t.seat_type='C' and not exists(
 select from public.seats m where m.id=any(new_ids) and m.row_index=t.row_index and m.seat_type='C'
 and m.col_index=t.col_index+case when mod((select count(*) from public.seats z where z.hall_id=t.hall_id and z.row_index=t.row_index and z.seat_type='C' and z.col_index<t.col_index),2)=0 then 1 else -1 end))
 then raise exception 'Keep couple seats together.'; end if;
 if exists(select from public.booking_seats where show_id=dst.id and seat_id=any(new_ids) and not released)
 then raise exception 'A seat was just taken. Refresh and choose again.'; end if;
 -- Keep common seat IDs unchanged to avoid transient primary-key collisions.
 update public.booking_seats set show_id=dst.id where booking_id=b.id and not released;
 update public.booking_seats bs set seat_id=pair.new_id from
 unnest(array(select unnest(old_ids) except select unnest(new_ids)),array(select unnest(new_ids) except select unnest(old_ids))) pair(old_id,new_id)
 where bs.booking_id=b.id and bs.seat_id=pair.old_id and not bs.released;
 update public.bookings set show_id=dst.id where id=b.id;
 perform cs.log(org,'transfer','bookings',b.id::text,jsonb_build_object('from',src.id,'to',dst.id,'before',old_ids,'after',new_ids,'accepted',true));
 return jsonb_build_object('saved',true);
end $$;
revoke all on function cs.transfer_ticket from public,anon,authenticated;

create function public.manage_cinema(p_org uuid,op text,args jsonb) returns jsonb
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
  if exists(select from public.shows where id=target and (sale_open>=starts_at or sale_close>starts_at)) then raise exception 'Review sales hours in Shows.'; end if;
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
    sale_open=(entry->>'open')::timestamptz,sale_close=least(starts_at,(entry->>'close')::timestamptz)
    where id=r->>'id' returning * into s;
   if s.sale_open>=s.sale_close or s.sale_close<=now() then raise exception 'Check the sales window.'; end if;
  end loop;
  return jsonb_build_object('id',first_id,'count',jsonb_array_length(args->'slots'));
 end if;
 if act not in ('edit','pause','resume','transfer','cancel','resolve','waitlist','rates') then return cs.hall_manager(p_org,op,args); end if;
 select sh.* into s from public.shows sh where sh.id=target and sh.organization_id=p_org and sh.active and not sh.cancelled
 and ((act='cancel' and not args?'version') or sh.xmin::text=args->>'version') for update;
 if not found then raise exception 'Screening changed. Refresh and try again.'; end if;
 if act='cancel' then
  r:=cs.hall_manager(p_org,op,args);
  if args?'reason' then perform cs.log(p_org,'reason','show',target,jsonb_build_object('reason',left(args->>'reason',300))); end if;
  return r;
 end if;
 if coalesce(s.starts_at,(s.show_date+s.time_label::time) at time zone 'Asia/Colombo')<=now() then raise exception 'Choose an upcoming show.'; end if;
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
   format=args->>'format',fares=args->'fares',sale_open=(args->>'open')::timestamptz,sale_close=least(stamp,(args->>'close')::timestamptz)
   where id=target returning * into s;
  if s.sale_open>=s.sale_close or s.sale_close<=now() then raise exception 'Check sales hours.'; end if;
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
      else cs.sales_open(sh) and sh.show_date>=cs.today() and h.active and f.active and not f.hidden end)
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
