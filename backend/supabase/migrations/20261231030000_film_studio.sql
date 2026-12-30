-- Changes to the programme and audit entries share one transaction.
alter table public.films
 add column tmdb_id text,
 add column original_title text,
 add column director text,
 add column certificate text,
 add column draft boolean not null default false;
create unique index film_source_per_cinema on public.films(organization_id,tmdb_id);
alter table public.shows add column audio text, add column subtitles text, add column format text;

create or replace function public.manage_cinema(p_org uuid, op text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 target text:=nullif(args->>'id',''); action text:=args->>'action'; items jsonb;
 name_in text:=trim(args->>'name'); layout text[]; hall public.halls;
 booking public.bookings; stamp timestamptz; duration int; day date; until_day date;
 kind text; fare text; amount int; rates jsonb; old_title text;
begin
 perform cs.staff(p_org,array['manager','owner']);
 if op='films' then
  select jsonb_agg(to_jsonb(f) order by active desc,title) into items from public.films f where organization_id=p_org;
 elsif op in ('halls','pricing') then
  select jsonb_agg(to_jsonb(h) order by active desc,name) into items from public.halls h where organization_id=p_org;
 elsif op='shows' then
  return jsonb_build_object('today',cs.today(),
    'films',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title) order by title)
      from public.films where organization_id=p_org and active and not hidden),'[]'),
    'halls',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name)
      from public.halls where organization_id=p_org and active),'[]'),
    'items',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('film',f.title,'hall',h.name)
      order by s.show_date,s.starts_at,s.time_label)
      from public.shows s join public.films f on f.id=s.film_id and f.organization_id=p_org
      join public.halls h on h.id=s.hall_id and h.organization_id=p_org
      where s.organization_id=p_org and s.show_date>=cs.today()),'[]'));
 elsif op='customers' then
  select jsonb_agg(to_jsonb(x) order by x.last_visit desc) into items from (
    select coalesce(nullif(p.name,''),b.guest_name) as name,b.email,coalesce(p.mobile,b.phone) phone,
      count(*) bookings,max(s.show_date) last_visit,
      coalesce(sum(b.total) filter(where not b.cancelled and b.status in ('confirmed','paid','checked_in')),0) total
    from public.bookings b left join public.profiles p on b.user_id=p.id
    join public.shows s on s.id=b.show_id and s.organization_id=p_org
    where b.organization_id=p_org and (b.user_id is not null or nullif(b.phone,'') is not null or nullif(b.guest_name,'') is not null)
    group by b.user_id,b.email,p.name,p.mobile,b.phone,b.guest_name,
      case when b.user_id is null and nullif(b.phone,'') is null then b.id end
  ) x;
 elsif op='reports' then
  day:=coalesce((args->>'from')::date,cs.today()-6);
  until_day:=coalesce((args->>'to')::date,cs.today());
  if day>until_day then raise exception 'Start date must be on or before end date.'; end if;
  select jsonb_agg(to_jsonb(x) order by x.day desc,x.channel) into items from (
   select (created_at at time zone 'Asia/Colombo')::date as day,coalesce(tender,'online') channel,
    count(*) bookings,sum(adult_count+child_count) seats,sum(total) total,count(checked_in_at) checkins
   from public.bookings where organization_id=p_org and not cancelled and status in ('confirmed','checked_in','paid')
    and (created_at at time zone 'Asia/Colombo')::date between day and until_day
   group by 1,2
  ) x;
  return jsonb_build_object('from',day,'to',until_day,'items',coalesce(items,'[]'));
 elsif op='audit-logs' then
  select jsonb_agg(to_jsonb(x)) into items from (
   select a.id,a.action,a.entity,a.entity_id,a.created_at,coalesce(nullif(p.name,''),u.email) actor,a.details
   from public.audit_log a join auth.users u on u.id=a.actor_id left join public.profiles p on p.id=a.actor_id
   where a.organization_id=p_org order by a.created_at desc,a.id desc limit 200
  ) x;
 elsif op='cancel' then
  update public.bookings set cancelled=true,cancelled_at=now(),cancelled_by=auth.uid(),status='cancelled'
   where id=target::uuid and organization_id=p_org and not cancelled and checked_in_at is null
   and status in ('confirmed','paid') returning * into booking;
  if not found then raise exception 'This booking cannot be cancelled.'; end if;
  update public.booking_seats set released=true where booking_id=booking.id;
  perform cs.log(p_org,'cancel','bookings',target);
  return jsonb_build_object('saved',true);
 elsif op in ('film','hall','show','price') then
  if op='film' and action='save' then
   name_in:=trim(args->>'title');
   if args->>'publication'='draft' then
    args:=args||jsonb_build_object('runtime',coalesce(args->>'runtime',''),
      'genre',coalesce(args->>'genre',''),'language',coalesce(args->>'language',''));
   end if;
   if coalesce(length(name_in),0) not between 1 and 120 or length(args->>'about')>1200
    or args::text ~ '[<>]' or length(args->>'original_title')>180 or length(args->>'director')>180
    or length(args->>'cast')>500 or length(args->>'certificate')>30
    or coalesce(args->>'publication','') not in ('','draft','published','archived')
    or (target is null and args->>'publication'='archived')
    or (not (coalesce(args->>'publication','')='draft' and args->>'runtime'='') and coalesce(args->>'runtime','') !~ '^[1-9][0-9]{0,2}$')
    or (not (coalesce(args->>'publication','')='draft' and args->>'language'='') and coalesce(args->>'language','') !~ '^[[:alpha:] -]{1,40}$')
    or (not (coalesce(args->>'publication','')='draft' and args->>'genre'='') and coalesce(args->>'genre','') !~ '^[[:alpha:] ,&-]{1,120}$')
    or coalesce(args->>'released','') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$'
    or coalesce(args->>'tmdb_id','') !~ '^([1-9][0-9]{0,9})?$'
    or coalesce(args->>'trailer','') !~ '^([a-zA-Z0-9_-]{11})?$'
    or coalesce(args->>'image','') !~ '^(https://image\.tmdb\.org/[a-zA-Z0-9_./-]{1,250})?$'
    or coalesce(args->>'poster','') !~ '^(https://image\.tmdb\.org/[a-zA-Z0-9_./-]{1,250})?$'
   then raise exception 'Check the film details, trailer ID and TMDB artwork URLs.'; end if;
   if target is null then
    target:=gen_random_uuid()::text;
    insert into public.films(id,title,organization_id) values(target,name_in,p_org);
   end if;
   update public.films set title=name_in,about=coalesce(args->>'about',''),runtime=nullif(args->>'runtime','')||' min',
    meta=concat_ws(' • ',coalesce(extract(year from nullif(args->>'released','')::date)::text,
       nullif(split_part(meta,' • ',1),''),extract(year from cs.today())::text),
       args->>'language',args->>'genre',nullif(args->>'runtime','')||' min'),
    poster=nullif(args->>'poster',''),image=nullif(coalesce(args->>'image',image),''),
    director=coalesce(args->>'director',director),"cast"=coalesce(args->>'cast',"cast"),
    released=coalesce(args->>'released',released),certificate=coalesce(args->>'certificate',certificate),
    original_title=coalesce(args->>'original_title',original_title),trailer=coalesce(args->>'trailer',trailer),
    tmdb_id=nullif(coalesce(args->>'tmdb_id',tmdb_id),''),
    active=coalesce(args->>'publication'='published',active),
    hidden=coalesce(args->>'publication'<>'published',hidden),
    draft=coalesce(args->>'publication'='draft',draft)
    where id=target and organization_id=p_org;
   if not found then raise exception 'Film not found.'; end if;
   if args->>'publication' in ('draft','archived') and exists(select from public.shows
     where organization_id=p_org and film_id=target and active and not cancelled and show_date>=cs.today())
   then raise exception 'Cancel scheduled screenings before hiding this film.'; end if;
  elsif op='hall' and action='save' then
   if coalesce(length(name_in),0) not between 1 and 80 or name_in ~ '[<>]' then raise exception 'Enter a hall name.'; end if;
   if target is null then
    layout:=array(select jsonb_array_elements_text(args->'rows'));
    if cardinality(layout) not between 1 and 26 or exists(select from unnest(layout) r
      where r is null or r !~ '^[SPW.]{1,40}$' or r !~ '[SPW]' or length(r)<>length(layout[1]))
     then raise exception 'Use 1–26 equal rows of up to 40 spaces with seats on each row.'; end if;
    target:=gen_random_uuid()::text;
    insert into public.halls(id,name,rows,prices,organization_id)
    values(target,name_in,layout,'{"S":{"adult":1400,"child":1100},"P":{"adult":1800,"child":1500}}',p_org)
    returning * into hall;
    perform cs.populate(hall);
   else
    update public.halls set name=name_in where id=target and organization_id=p_org;
    if not found then raise exception 'Hall not found.'; end if;
   end if;
  elsif op in ('film','hall') and action in ('archive','restore') then
   if op='film' then
    if action='restore' and exists(select from public.films where id=target and organization_id=p_org
      and (draft or runtime is null or split_part(meta,' • ',2)='' or split_part(meta,' • ',3)=''))
    then raise exception 'Complete the film details before publishing.'; end if;
    update public.films set draft=false,active=(action='restore'),hidden=(action='archive') where id=target and organization_id=p_org;
   else
    update public.halls set active=(action='restore') where id=target and organization_id=p_org;
   end if;
   if not found then raise exception 'Item not found.'; end if;
   if action='archive' and exists(select from public.shows where organization_id=p_org and active and not cancelled
     and show_date>=cs.today() and (case when op='film' then film_id else hall_id end)=target)
    then raise exception 'Cancel scheduled screenings before archiving.'; end if;
  elsif op='price' then
   rates:='{"S":{},"P":{}}';
   foreach kind in array array['S','P'] loop
    foreach fare in array array['adult','child'] loop
     amount:=(args->>(kind||fare))::int;
     if amount is null or amount not between 1 and 1000000 then raise exception 'Check all four fares.'; end if;
     rates:=jsonb_set(rates,array[kind,fare],to_jsonb(amount));
    end loop;
   end loop;
   update public.halls set prices=rates where organization_id=p_org and id=target;
   if not found then raise exception 'Hall not found.'; end if;
   action:='reprice';
  elsif op='show' and action='save' and target is null then
   if length(args->>'audio')>40 or length(args->>'subtitles')>40 or args::text ~ '[<>]'
    or coalesce(args->>'format','2D') not in ('2D','3D','IMAX','4DX') then raise exception 'Check screening options.'; end if;
   day:=(args->>'date')::date;
   duration:=(args->>'duration')::int;
   if day is null or day<cs.today() or coalesce(args->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or duration is null or duration not between 1 and 720 then raise exception 'Check date, time and duration.'; end if;
   stamp:=(day+(args->>'time')::time) at time zone 'Asia/Colombo';
   perform 1 from public.films where organization_id=p_org and id=args->>'film' and active and not hidden for share;
   if not found then raise exception 'Film unavailable.'; end if;
   select * into hall from public.halls where organization_id=p_org and id=args->>'hall' and active for update;
   if not found then raise exception 'Hall unavailable.'; end if;
   if exists(select 1 from public.shows where hall_id=hall.id and not cancelled and active
      and show_date=day and time_label=args->>'time') then raise exception 'Showtime already booked.'; end if;
   target:=gen_random_uuid()::text;
   insert into public.shows(id,organization_id,film_id,hall_id,show_date,time_label,starts_at,ends_at,audio,subtitles,format)
    values(target,p_org,args->>'film',hall.id,day,args->>'time',stamp,stamp+duration*interval '1 minute',args->>'audio',args->>'subtitles',args->>'format');
  elsif op='show' and action='cancel' then
   update public.shows set active=false,cancelled=true where organization_id=p_org and id=target and not cancelled;
   if not found then raise exception 'Show not found.'; end if;
   if exists(select 1 from public.bookings where show_id=target and organization_id=p_org and not cancelled)
    then raise exception 'This show still has bookings. Resolve them first.'; end if;
  else raise exception 'Invalid action.'; end if;
  perform cs.log(p_org,action,op,target);
  return jsonb_build_object('id',target);
 else raise insufficient_privilege using message='Access denied.'; end if;
 return jsonb_build_object('items',coalesce(items,'[]'));
end $$;
revoke all on function public.manage_cinema from public,anon;
grant execute on function public.manage_cinema to authenticated;
