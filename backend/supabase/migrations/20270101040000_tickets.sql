-- Preserve issued codes, totals and historical allocations.
create table cs.ticket_rules(org uuid primary key, cancel_min int not null check(cancel_min between 0 and 10080),
 move_min int not null check(move_min between 0 and 10080),seat_min int not null check(seat_min between 0 and 10080));
create table cs.ticket_changes(ticket uuid primary key, moves int not null default 0, reminders boolean default false, rating int check(rating between 1 and 5));
create table cs.ticket_mail(id uuid primary key default gen_random_uuid(),ticket uuid not null,kind text not null,
 created timestamptz default now(),due timestamptz default now(),attempts int default 0,sent timestamptz);
create index ticket_due on cs.ticket_mail(due) where sent is null;
revoke all on cs.ticket_mail,cs.ticket_rules,cs.ticket_changes from public,anon,authenticated;
create function cs.queue_ticket() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.user_id is not null and new.sold_by is null and (tg_op='INSERT' or new.show_id<>old.show_id or new.cancelled<>old.cancelled) then
 insert into cs.ticket_mail(ticket,kind) values(new.id,case when new.cancelled then 'Cancelled' when tg_op='INSERT' then 'Confirmed' else 'Rescheduled' end);
 end if;
 return new;
end $$;
create trigger ticket_notice after insert or update of show_id,cancelled on public.bookings for each row execute function cs.queue_ticket();

create function public.ticket_delivery(done uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare job cs.ticket_mail;
begin
 perform pg_advisory_xact_lock(hashtextextended('cs.ticket_delivery',0));
 if done is not null then update cs.ticket_mail set sent=now() where id=done;return null;end if;
 insert into cs.ticket_mail(ticket,kind)
 select b.id,case when s.starts_at>now()+interval '1 hour' then 'Tomorrow' else 'Reminder' end from cs.ticket_changes c join public.bookings b on b.id=c.ticket join public.shows s on s.id=b.show_id
 where c.reminders and not b.cancelled and b.status='confirmed' and (s.starts_at between now() and now()+interval '1 hour' or s.starts_at between now()+interval '23 hours' and now()+interval '24 hours')
 and not exists(select from cs.ticket_mail m where m.ticket=b.id and m.kind=case when s.starts_at>now()+interval '1 hour' then 'Tomorrow' else 'Reminder' end);
 update cs.ticket_mail set attempts=attempts+1,due=now()+interval '2 minutes'*(attempts+1)
 where id=(select id from cs.ticket_mail where sent is null and created>now()-interval '1 day' and attempts<5 and due<=now() order by due limit 1 for update skip locked)
 returning * into job;
 return (select jsonb_build_object('id',job.id,'kind',job.kind,'to',u.email,'ticket',cs.receipt(b))
 from public.bookings b join auth.users u on u.id=b.user_id where b.id=job.ticket and u.email_confirmed_at is not null
 and (job.kind='Cancelled' or (not b.cancelled and b.status in ('confirmed','paid')))
 and (job.kind not in ('Reminder','Tomorrow') or exists(select from cs.ticket_changes c where c.ticket=b.id and c.reminders))
 and not exists(select from cs.ticket_mail m where m.ticket=b.id and m.created>job.created and m.kind not in ('Reminder','Tomorrow')));
end $$;
revoke all on function public.ticket_delivery from public,anon,authenticated;
grant execute on function public.ticket_delivery to service_role;

create function public.ticket_policy(org_id uuid,settings jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform cs.staff(org_id,array['manager','owner']);
 if settings?'cancel' then
 insert into cs.ticket_rules values(org_id,(settings->>'cancel')::int,(settings->>'move')::int,(settings->>'seat')::int)
 on conflict(org) do update set cancel_min=excluded.cancel_min,move_min=excluded.move_min,seat_min=excluded.seat_min;
 end if;
 return coalesce((select to_jsonb(r)-'org' from cs.ticket_rules r where org=org_id),'{"cancel_min":120,"move_min":120,"seat_min":60}');
end $$;
revoke all on function public.ticket_policy from public,anon;
grant execute on function public.ticket_policy to authenticated;
create function cs.customer_transfer(org uuid,src public.shows,a jsonb) returns jsonb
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
 or exists(select seat_type from public.seats where id=any(old_ids) except all select seat_type from public.seats where id=any(new_ids))
 then raise exception 'Match the original number and types of seats. Check maintenance blocks.'; end if;
 if exists(select from public.seats t where t.id=any(new_ids) and t.seat_type='C' and not exists(
 select from public.seats m where m.id=any(new_ids) and m.row_index=t.row_index and m.seat_type='C'
 and m.col_index=t.col_index+case when mod((select count(*) from public.seats z where z.hall_id=t.hall_id and z.row_index=t.row_index and z.seat_type='C' and z.col_index<t.col_index),2)=0 then 1 else -1 end))
 then raise exception 'Keep couple seats together.'; end if;
 if exists(select from public.booking_seats where booking_id<>b.id and show_id=dst.id and seat_id=any(new_ids) and not released)
 then raise exception 'A seat was just taken. Refresh and choose again.'; end if;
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

create function public.my_ticket(ref text,cmd text,params jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.bookings;s public.shows;rules cs.ticket_rules;c cs.ticket_changes; start_time timestamptz;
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
 if cmd='read' then
 return cs.receipt(b)||jsonb_build_object(
 'created',b.created_at,'checked',b.checked_in_at,'cancelledAt',b.cancelled_at,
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
 elsif cmd='move' and eligible and params->>'from'=s.id then
 moving:=dest<>s.id;
 cutoff:=case when moving then coalesce(rules.move_min,120) else coalesce(rules.seat_min,60) end;
 if (moving and coalesce(c.moves,0)>0) or start_time<=now()+make_interval(mins=>cutoff) then raise exception 'Change window closed or reschedule already used.';end if;
 select xmin::text into rev from public.shows where id=dest and organization_id=b.organization_id and
 coalesce(starts_at,(show_date+time_label::time) at time zone 'Asia/Colombo')>now()+make_interval(mins=>cutoff);
 if rev is null then raise exception 'Choose a later screening.';end if;
 perform cs.customer_transfer(b.organization_id,s,jsonb_build_object('booking',b.id,'destination',dest,'destinationVersion',rev,'accepted',params->'accepted','seats',params->'seats'));
 if moving then
 insert into cs.ticket_changes(ticket,moves) values(b.id,1) on conflict(ticket) do update set moves=1;
 else insert into cs.ticket_mail(ticket,kind) values(b.id,'Seats changed'); end if;
 else raise exception 'This ticket cannot be changed.';end if;
 return '{"saved":true}';
end $$;
revoke all on function public.my_ticket from public,anon;
grant execute on function public.my_ticket to authenticated;

create or replace function public.cancel_test_booking(p_code text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b public.bookings;
begin
 update public.bookings bk set cancelled=true,cancelled_at=now(),cancelled_by=auth.uid(),status='cancelled'
 from public.shows s where bk.code=p_code and bk.user_id=auth.uid() and s.id=bk.show_id
  and bk.organization_id=s.organization_id and bk.sold_by is null and bk.tender is null
  and bk.status='confirmed' and bk.payment_status='not_required' and bk.payment_id is null
  and not bk.cancelled and bk.checked_in_at is null and s.show_date>=cs.today()
  and coalesce(s.starts_at,(s.show_date+s.time_label::time) at time zone 'Asia/Colombo')>now()+make_interval(mins=>coalesce((select cancel_min from cs.ticket_rules where org=bk.organization_id),120))
  and not exists(select from public.organization_members m where m.user_id=auth.uid()
    and m.organization_id=bk.organization_id and m.role='counter' and m.revoked_at is null)
 returning bk.* into b;
 if not found then raise exception 'This test booking cannot be cancelled.'; end if;
 update public.booking_seats set released=true where booking_id=b.id;
 perform cs.log(b.organization_id,'cancel_test_booking','bookings',b.id::text);
 return jsonb_build_object('cancelled',true);
end $$;
