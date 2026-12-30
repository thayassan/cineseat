-- Test events only. No payment credentials, tender or real payment status.
create table cs.simulations (
 reservation uuid primary key, org uuid not null, customer uuid not null,
 ticket uuid, purpose text not null, amount numeric not null check(amount>=0),
 state text not null, attempts integer not null default 1, updated timestamptz not null default now()
);
revoke all on cs.simulations from public,anon,authenticated;
create index on cs.simulations(ticket);
create index on cs.simulations(org,updated desc);

create function cs.sim_record(h cs.checkout_holds,organization uuid,kind text,value numeric,outcome text,booking uuid)
returns void language plpgsql set search_path='' as $$
begin
 if outcome is null or outcome not in ('success','pending','failed','cancelled') then raise exception 'Choose a test payment result.'; end if;
 insert into cs.simulations values(h.id,organization,h.customer,booking,kind,value,outcome)
 on conflict(reservation) do update set state=excluded.state,amount=excluded.amount,
 ticket=excluded.ticket, attempts=cs.simulations.attempts+1,updated=clock_timestamp();
end $$;
revoke all on function cs.sim_record from public,anon,authenticated;

create function cs.sim_refund() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update cs.simulations set state='refunded',updated=clock_timestamp() where ticket=new.id and state='success';
 return new;
end $$;
create trigger simulation_refund after update of cancelled on public.bookings
 for each row when (new.cancelled and not old.cancelled) execute function cs.sim_refund();

create function public.simulate(p_org uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare h cs.checkout_holds; rid uuid; result jsonb; value numeric; outcome text:=args->>'outcome'; room text;
begin
 if auth.uid() is null then raise insufficient_privilege;end if;
 if op='dashboard' then
  perform cs.staff(p_org,array['manager','owner']);
  return jsonb_build_object('rows',coalesce((select jsonb_agg(x order by updated desc) from (
    select left(m.reservation::text,8) as reference,m.updated,m.purpose,m.amount,m.attempts,
    case when m.state='pending' and (r.expires is null or r.expires<=now()) then 'expired' else m.state end as state
    from cs.simulations m left join cs.checkout_holds r on r.id=m.reservation
    where m.org=p_org order by m.updated desc limit 50) x),'[]'));
 end if;
 rid:=(args->>'hold')::uuid;
 select hall_id into room from public.shows where id=args->>'show' and organization_id=p_org for update;
 select jsonb_build_object('code',b.code,'id',b.id,'total',b.total) into result
 from cs.simulations m join public.bookings b on b.id=m.ticket
 where m.reservation=rid and m.org=p_org and m.customer=auth.uid() and m.purpose='booking' and m.state='success';
 if found then return result;end if;
 select * into h from cs.checkout_holds where id=rid and customer=auth.uid() and screening=args->>'show'
 and revision not like 'move:%' and expires>clock_timestamp() for update;
 if not found or room is null then raise exception 'Reservation expired. Select seats again.'; end if;
 select sum((h.prices->(case when t.seat_type='W' then 'S' else t.seat_type::text end)
 ->>(case when i<=h.adults then 'adult' else 'child' end))::numeric) into value
 from unnest(h.labels) with ordinality a(label,i) join public.seats t on t.label=a.label and t.hall_id=room;
 if outcome='success' then
  result:=public.checkout(p_org,'confirm',args);
  select total into strict value from public.bookings where id=(result->>'id')::uuid;
 elsif outcome='cancelled' then
  perform public.checkout(p_org,'release',args);
 end if;
 perform cs.sim_record(h,p_org,'booking',value,outcome,(result->>'id')::uuid);
 return coalesce(result,jsonb_build_object('simulation',outcome));
end $$;
revoke all on function public.simulate from public,anon;
grant execute on function public.simulate to authenticated;
create or replace function cs.customer_transfer(org uuid,src public.shows,a jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare dst public.shows; b public.bookings; labels text[]; old_ids text[]; new_ids text[];
begin
 select * into dst from public.shows where organization_id=org and id=a->>'destination' and xmin::text=a->>'destinationVersion' for update;
 if not found or dst.film_id<>src.film_id or not cs.sales_open(dst)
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
 or (not coalesce((a->>'upgrade')::boolean,false) and exists(select seat_type from public.seats where id=any(old_ids) except all select seat_type from public.seats where id=any(new_ids)))
 then raise exception 'Match the original number and types of seats. Check maintenance blocks.'; end if;
 if exists(select from public.seats t where t.id=any(new_ids) and t.seat_type='C' and not exists(
 select from public.seats m where m.id=any(new_ids) and m.row_index=t.row_index and m.seat_type='C'
 and m.col_index=t.col_index+case when mod((select count(*) from public.seats z where z.hall_id=t.hall_id and z.row_index=t.row_index and z.seat_type='C' and z.col_index<t.col_index),2)=0 then 1 else -1 end))
 then raise exception 'Keep couple seats together.'; end if;
 if exists(select from public.booking_seats where booking_id<>b.id and show_id=dst.id and seat_id=any(new_ids) and not released)
 then raise exception 'A seat was just taken. Refresh and choose again.'; end if;
 if a?'checkOnly' then return '{"valid":true}'; end if;
 -- Keep common seat IDs unchanged to avoid transient primary-key collisions.
 update public.booking_seats set show_id=dst.id where dst.id<>src.id and booking_id=b.id and not released and seat_id=any(new_ids);
 update public.booking_seats bs set show_id=dst.id,seat_id=pair.new_id from
 unnest(array(select unnest(old_ids) except select unnest(new_ids)),array(select unnest(new_ids) except select unnest(old_ids))) pair(old_id,new_id)
 where bs.booking_id=b.id and bs.seat_id=pair.old_id and not bs.released;
 update public.bookings set show_id=dst.id where id=b.id;
 perform cs.log(org,'transfer','bookings',b.id::text,jsonb_build_object('from',src.id,'to',dst.id,'before',old_ids,'after',new_ids,'accepted',true));
 return jsonb_build_object('saved',true);
end $$;
revoke all on function cs.customer_transfer from public,anon,authenticated;

create or replace function public.my_ticket(ref text,cmd text,params jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare delta numeric:=0; outcome text:=params->>'outcome'; h cs.checkout_holds;dst public.shows;wanted text[];b public.bookings;s public.shows;rules cs.ticket_rules;c cs.ticket_changes; start_time timestamptz;
 eligible boolean; moving boolean; dest text:=params->>'destination'; rev text;info jsonb; cutoff int;
begin
 select * into b from public.bookings where code=ref and user_id=auth.uid() for update;
 if not found then raise exception 'This booking cannot be cancelled or changed.';end if;
 select * into s from public.shows where id=b.show_id and organization_id=b.organization_id for share;
 select * into rules from cs.ticket_rules where org=b.organization_id;
 select * into c from cs.ticket_changes where ticket=b.id;
 start_time:=coalesce(s.starts_at,(s.show_date+s.time_label::time) at time zone 'Asia/Colombo');
 eligible:=b.status='confirmed' and b.payment_status='not_required' and b.payment_id is null and b.sold_by is null and b.tender is null
 and not b.cancelled and b.checked_in_at is null and s.active and not s.cancelled;
 if cmd='release' then
 delete from cs.checkout_holds where customer=auth.uid() and id=(params->>'hold')::uuid and revision like 'move:'||b.id::text||':%';
 return '{"released":true}';
 elsif cmd='read' then
 return cs.receipt(b)||jsonb_build_object(
 'simulation',(select state from cs.simulations where ticket=b.id and purpose='booking'),'created',b.created_at,'checked',b.checked_in_at,'cancelledAt',b.cancelled_at,
 'changes',(select jsonb_agg(jsonb_build_object('kind',kind,'at',created) order by created) from cs.ticket_mail where ticket=b.id and kind in ('Seats changed','Rescheduled')),
 'seatTypes',(select string_agg(t.seat_type::text,', ' order by t.label) from public.booking_seats bs join public.seats t on t.id=bs.seat_id where bs.booking_id=b.id),'show',s.id,'filmId',s.film_id,'starts',start_time,'ends',s.ends_at,'format',s.format,'audio',s.audio,
 'payment',b.payment_status,'reminders',coalesce(c.reminders,false),'rating',c.rating,
 'mail',(select case when sent is not null then 'Sent' when attempts>=5 then 'Failed' else 'Queued' end from cs.ticket_mail where ticket=b.id order by created desc limit 1),
 'cancelBy',case when eligible then start_time-make_interval(mins=>coalesce(rules.cancel_min,120)) end,
 'moveBy',case when eligible and coalesce(c.moves,0)=0 then start_time-make_interval(mins=>coalesce(rules.move_min,120)) end,
 'seatBy',case when eligible then start_time-make_interval(mins=>coalesce(rules.seat_min,60)) end);
 elsif cmd='rate' and not b.cancelled and coalesce(s.ends_at,start_time+interval '3 hours')<now() then
 insert into cs.ticket_changes(ticket,rating) values(b.id,(params->>'rating')::int) on conflict(ticket) do update set rating=excluded.rating;
 elsif cmd='remind' and not b.cancelled and start_time>now() then
 insert into cs.ticket_changes(ticket,reminders) values(b.id,(params->>'enabled')::boolean) on conflict(ticket) do update set reminders=excluded.reminders;
 elsif cmd='email' and b.status in ('confirmed','paid') and not b.cancelled then
 if exists(select from cs.ticket_mail where ticket=b.id and created>now()-interval '60 seconds') then raise exception 'Wait one minute before requesting another email.';end if;
 insert into cs.ticket_mail(ticket,kind) values(b.id,'Ticket');
 elsif cmd in ('move','hold') and eligible and params->>'from'=s.id then
 if params?'original' and array(select jsonb_array_elements_text(params->'original') order by 1) is distinct from
 array(select t.label::text from public.booking_seats bs join public.seats t on t.id=bs.seat_id where bs.booking_id=b.id and not bs.released order by 1)
 then raise exception 'This ticket changed. Refresh to see the latest seats.';end if;
 moving:=dest<>s.id;
 cutoff:=case when moving then coalesce(rules.move_min,120) else coalesce(rules.seat_min,60) end;
 if (moving and coalesce(c.moves,0)>0) or start_time<=now()+make_interval(mins=>cutoff) then raise exception 'Change window closed or reschedule already used.';end if;
 select xmin::text into rev from public.shows where id=dest and organization_id=b.organization_id and
 coalesce(starts_at,(show_date+time_label::time) at time zone 'Asia/Colombo')>now()+make_interval(mins=>cutoff) for update;
 if rev is null then raise exception 'Choose a later screening.';end if;
 select * into dst from public.shows where id=dest;
 wanted:=array(select jsonb_array_elements_text(params->'seats'));
 select * into h from cs.checkout_holds where customer=auth.uid() and screening=dest for update;
 if not moving and cardinality(wanted)=1 and b.adult_count+b.child_count=1
 and exists(select from cs.simulations where ticket=b.id and purpose='booking' and state='success')
 and exists(select from public.booking_seats bs join public.seats t on t.id=bs.seat_id where bs.booking_id=b.id and not bs.released and t.seat_type='S')
 and exists(select from public.seats where hall_id=s.hall_id and label=wanted[1] and seat_type='P') then
   select (coalesce(dst.fares,r.prices)->'P'->>(case when b.adult_count=1 then 'adult' else 'child' end))::numeric-b.total
   into delta from public.halls r where r.id=s.hall_id for share;
   if delta is null or delta<=0 then raise exception 'Premium upgrade unavailable.';end if;
 end if;
 if cmd='hold' then
  if h.expires>clock_timestamp() and h.revision not like 'move:'||b.id::text||':%' then
    raise exception 'Finish your other reservation for this show first.';
  end if;
  perform cs.customer_transfer(b.organization_id,s,jsonb_build_object('upgrade',delta>0,'booking',b.id,'destination',dest,'destinationVersion',rev,'accepted',true,'seats',wanted,'checkOnly',true));
  if exists(select from cs.checkout_holds x where x.screening=dest and x.customer<>auth.uid() and x.expires>clock_timestamp() and x.labels && wanted)
  then raise exception 'Another customer is holding these seats. Choose again.';end if;
  if not moving and not exists(select from public.seats t where t.hall_id=s.hall_id and t.label=any(wanted) and not exists(select from public.booking_seats bs where bs.booking_id=b.id and bs.seat_id=t.id and not bs.released)) then raise exception 'Select a different seat.';end if;
  delete from cs.checkout_holds where customer=auth.uid() and (revision like 'move:'||b.id::text||':%' or expires<=now());
  insert into cs.checkout_holds(customer,screening,labels,adults,children,expires,revision,prices)
   values(auth.uid(),dest,wanted,b.adult_count,b.child_count,
   least(clock_timestamp()+interval '5 minutes',cs.cutoff(dst),start_time-make_interval(mins=>cutoff),
    coalesce(dst.starts_at,(dst.show_date+dst.time_label::time) at time zone 'Asia/Colombo')-make_interval(mins=>cutoff),
    case when h.expires>now() then h.expires end),
   'move:'||b.id::text||':'||rev,'{}') returning * into h;
  return jsonb_build_object('upgrade',delta,'hold',h.id,'expires',h.expires,'now',clock_timestamp());
 end if;
 if h.id is null or h.id is distinct from (params->>'hold')::uuid or h.labels<>wanted or h.revision<>('move:'||b.id::text||':'||rev) or h.expires<=clock_timestamp()
 then raise exception 'Reservation expired or changed. Select seats again.'; end if;
 if delta>0 then
   if (params->>'upgrade')::numeric is distinct from delta or params->>'accepted' is distinct from 'true'
   then raise exception 'Review the upgrade price again.';end if;
   perform cs.sim_record(h,b.organization_id,'upgrade',delta,outcome,b.id);
   if outcome<>'success' then
     if outcome='cancelled' then delete from cs.checkout_holds where id=h.id;end if;
     return jsonb_build_object('simulation',outcome);
   end if;
   update public.bookings set total=total+delta where id=b.id;
 end if;
 delete from cs.checkout_holds where id=h.id;
 perform cs.customer_transfer(b.organization_id,s,jsonb_build_object('upgrade',delta>0,'booking',b.id,'destination',dest,'destinationVersion',rev,'accepted',params->'accepted','seats',params->'seats'));
 if moving then
 insert into cs.ticket_changes(ticket,moves) values(b.id,1) on conflict(ticket) do update set moves=1;
 else insert into cs.ticket_mail(ticket,kind) values(b.id,'Seats changed'); end if;
 else raise exception 'This ticket cannot be changed.';end if;
 return '{"saved":true}';
end $$;
revoke all on function public.my_ticket from public,anon;
grant execute on function public.my_ticket to authenticated;
