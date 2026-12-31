-- Existing organizations retain their booking rules. Enrol them explicitly.
begin;
create table cs.cinema_plans (
 org uuid primary key references public.organizations(id),
 founder uuid unique references auth.users(id) on delete set null,
 listed boolean not null default false,
 trial_end timestamptz not null default (now()+interval '14 days'),
 paid_until timestamptz,
 sales text not null default 'demo' check (sales in ('demo','sandbox','live','off'))
);
create table cs.orders (
 id uuid primary key default gen_random_uuid(),
 org uuid not null references public.organizations(id),
 payer uuid not null references auth.users(id),
 purpose text not null check (purpose in ('tickets','subscription')),
 environment text not null check (environment in ('sandbox','live')),
 merchant text not null,
 amount integer not null check (amount>0),
 state text not null default 'pending' check (state in ('pending','paid','failed','cancelled','review','disputed','tested')),
 reservation uuid, screening text, ticket uuid unique references public.bookings(id),
 payment_ref text, extra_ref text, created timestamptz not null default now(), expires timestamptz not null,
 updated timestamptz not null default now(),
 check ((purpose='tickets')=(reservation is not null and screening is not null))
);
create unique index one_checkout_per_hold on cs.orders(reservation) where state in ('pending','paid','tested');
create unique index one_renewal on cs.orders(org) where state='pending' and purpose='subscription';
create index order_history on cs.orders(org,created desc);
create index payer_history on cs.orders(payer,org);
create unique index payment_reference on cs.orders(environment,merchant,payment_ref) where payment_ref is not null;
alter table cs.orders enable row level security;
alter table cs.cinema_plans enable row level security;
revoke all on cs.orders,cs.cinema_plans from public,anon,authenticated;

create function cs.sales_mode(org_id uuid) returns text language sql stable set search_path='' as $$
 select coalesce((select case when greatest(trial_end,paid_until)>now() then sales else 'expired' end
 from cs.cinema_plans where org=org_id),'demo')
$$;

create function public.resolve_cinema(p_slug text, p_default uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',o.id,'slug',o.slug,'mode',cs.sales_mode(o.id))
 from public.organizations o where o.active and
 case when p_slug is null then o.id=p_default else o.slug=p_slug end
$$;
create function public.cinema_directory(p_default uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('name',o.name,'slug',o.slug,'default',o.id=p_default,
 'member',exists(select from public.organization_members m where m.organization_id=o.id and m.user_id=auth.uid() and m.revoked_at is null))
 order by o.name,o.slug),'[]') from public.organizations o left join cs.cinema_plans p on p.org=o.id
 where o.active and (o.id=p_default or p.listed or exists(select from public.bookings b where b.user_id=auth.uid() and b.organization_id=o.id) or exists(select from public.organization_members m
 where m.organization_id=o.id and m.user_id=auth.uid() and m.revoked_at is null))
$$;
revoke all on function public.resolve_cinema,public.cinema_directory from public;
grant execute on function public.resolve_cinema,public.cinema_directory to authenticated,anon;

-- Called only after the API verifies the founder's signed-in email.
create function public.open_cinema(founder_id uuid, label text, handle text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare new_id uuid;
begin
 if founder_id is null or coalesce(length(trim(label)),0) not between 2 and 60 or label ~ '[<>[:cntrl:]]'
 or coalesce(length(handle),0) not between 3 and 48 or handle !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
 or handle in ('admin','default','cineseat','support','api','www','help','account','cinemas','business')
 then raise exception 'Check the cinema name and short link.';end if;
 insert into public.organizations(name,slug) values(trim(label),handle) returning id into new_id;
 insert into public.organization_members(organization_id,user_id,role) values(new_id,founder_id,'owner');
 insert into cs.cinema_plans(org,founder) values(new_id,founder_id);
 return jsonb_build_object('slug',handle);
end $$;
revoke all on function public.open_cinema from public,anon,authenticated;
grant execute on function public.open_cinema to service_role;

create function public.cinema_business(p_org uuid, op text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare plan cs.cinema_plans; items jsonb;
begin
 perform cs.staff(p_org,array['owner']);
 if op='listing' then
   if jsonb_typeof(args->'listed') is distinct from 'boolean' then raise exception 'Choose a visibility.';end if;
   update cs.cinema_plans set listed=(args->>'listed')::boolean where org=p_org;
   if not found then raise exception 'This cinema uses the original plan.';end if;
   perform cs.log(p_org,'listing','cinema',p_org::text,args);
 elsif op not in ('subscription','billing') then raise insufficient_privilege;
 end if;
 select * into plan from cs.cinema_plans where org=p_org;
 if op='billing' then
   select jsonb_agg(x order by created desc) into items from (
     select id,purpose,amount,environment,created,case when state='pending' and expires<=now()
     then 'expired' when extra_ref is not null then 'review' else state end state,payment_ref,extra_ref from cs.orders where org=p_org
     order by created desc limit 100) x;
 end if;
 return jsonb_build_object('orders',coalesce(items,'[]'),'slug',(select slug from public.organizations where id=p_org),
  'mode',cs.sales_mode(p_org),'listed',plan.listed,'trial',plan.trial_end,'paidUntil',plan.paid_until,
  'hasHall',exists(select from public.halls where organization_id=p_org and active),
  'hasFilm',exists(select from public.films where organization_id=p_org and active and not hidden),
  'hasShow',exists(select from public.shows where organization_id=p_org and cs.sales_open(shows)));
end $$;
revoke all on function public.cinema_business from public,anon;
grant execute on function public.cinema_business to authenticated;

-- Enforce this even on older booking RPCs. Changes to previously issued tickets
-- and check-in remain available after a subscription ends.
create function cs.check_entitlement() returns trigger language plpgsql security definer set search_path='' as $$
declare mode text:=cs.sales_mode(new.organization_id);
begin
 if mode='expired' then raise exception 'Renew the cinema subscription to resume sales.'; end if;
 if new.sold_by is null and mode<>'demo' and not exists(
   select from cs.orders o where o.id=nullif(current_setting('cs.authorized_order',true),'')::uuid
   and o.purpose='tickets' and o.org=new.organization_id and o.payer=new.user_id and o.amount=new.total
   and o.screening=new.show_id and o.environment=mode and o.state='pending'
 ) then raise exception 'A verified online payment is required.'; end if;
 return new;
end $$;
create function cs.check_new_hold() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.revision not like 'move:%' and exists(select from public.shows s where s.id=new.screening
    and cs.sales_mode(s.organization_id) in ('off','expired')) then
  raise exception 'Online sales are paused.';
 end if;
 return new;
end $$;
create trigger check_new_hold before insert on cs.checkout_holds for each row execute function cs.check_new_hold();

-- A cancellation by staff needs manual reconciliation with the merchant.
create function cs.flag_refund() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update cs.orders set state='review',updated=now() where ticket=new.id and state='paid';
 return new;
end $$;
create trigger flag_refund after update of cancelled on public.bookings
 for each row when (new.cancelled and not old.cancelled) execute function cs.flag_refund();

create trigger check_entitlement before insert on public.bookings for each row execute function cs.check_entitlement();

-- The API supplies the verified session user and server plan price. Ticket prices
-- come exclusively from the locked hold and seat records, in ticket order.
create function public.start_order(p_org uuid,p_user uuid,kind text,hold_id uuid,
 gateway text,merchant_id text,monthly_price integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare h cs.checkout_holds; s public.shows; bill cs.orders; price integer; deadline timestamptz; rev text;
begin
 if kind='tickets' then
  if cs.sales_mode(p_org)<>gateway then raise exception 'Payments unavailable for this cinema.'; end if;
  select sh.* into s from public.shows sh join cs.checkout_holds r on r.screening=sh.id
    where sh.organization_id=p_org and r.id=hold_id and r.customer=p_user for update of sh;
  select xmin::text into rev from public.shows where id=s.id;
  select * into h from cs.checkout_holds where id=hold_id and customer=p_user and screening=s.id
   and revision=rev and expires>clock_timestamp() for update;
  if not found or not cs.sales_open(s) or not exists(select from public.halls where id=s.hall_id
   and organization_id=p_org and active and coalesce(s.fares,prices)=h.prices)
   then raise exception 'Reservation expired or changed. Choose seats again.'; end if;
  if not exists(select from public.films where id=s.film_id and organization_id=p_org and active and not hidden)
    or exists(select from public.seats t where t.hall_id=s.hall_id and t.label=any(h.labels)
     and (cs.blocked(s.hall_id,s.show_date,t.label) or t.seat_type='X' or
      (t.seat_type='C' and not exists(select from public.seats mate where mate.hall_id=s.hall_id
       and mate.row_index=t.row_index and mate.seat_type='C' and mate.label=any(h.labels)
       and mate.col_index=t.col_index+case when mod((select count(*) from public.seats z
       where z.hall_id=s.hall_id and z.row_index=t.row_index and z.seat_type='C' and z.col_index<t.col_index),2)=0 then 1 else -1 end))))
    then raise exception 'Check seat availability and select both seats in each couple pair.';end if;
  select sum((h.prices->(case when t.seat_type='W' then 'S' else t.seat_type::text end)
   ->>(case when i<=h.adults then 'adult' else 'child' end))::int) into price
   from unnest(h.labels) with ordinality a(label,i) join public.seats t on t.label=a.label and t.hall_id=s.hall_id
   having count(*)=cardinality(h.labels);
  deadline:=h.expires;
 elsif kind='subscription' and hold_id is null then
  perform 1 from cs.cinema_plans p join public.organization_members m on p.org=m.organization_id
   where p.org=p_org and m.user_id=p_user and m.role='owner' and m.revoked_at is null for update of p;
  if not found then raise insufficient_privilege; end if;
  update cs.orders set state='cancelled',updated=now() where org=p_org and purpose=kind and state='pending' and expires<=now();
  deadline:=now()+interval '30 minutes';
  price:=monthly_price;
 else raise insufficient_privilege; end if;
 if price is null or price<=0 then raise exception 'Pricing unavailable.'; end if;
 select * into bill from cs.orders where org=p_org and state='pending' and purpose=kind
    and reservation is not distinct from hold_id;
 if found then
  if bill.payer<>p_user or bill.amount<>price or bill.environment<>gateway or bill.merchant<>merchant_id
   then raise exception 'Another payment is in progress.';end if;
 else
  insert into cs.orders(org,payer,purpose,environment,merchant,amount,reservation,screening,expires)
   values(p_org,p_user,kind,gateway,merchant_id,price,hold_id,s.id,deadline) returning * into bill;
 end if;
 return jsonb_build_object('order',bill.id,'amount',price,'expires',deadline);
end $$;
revoke all on function public.start_order from public,anon,authenticated;
grant execute on function public.start_order to service_role;

-- Only the backend can settle an order. A browser redirect has no authority.
create function public.settle_order(order_key uuid, gateway text, merchant_id text,
 received numeric, code integer, reference text) returns text
language plpgsql security definer set search_path='' as $$
declare bill cs.orders; h cs.checkout_holds; s public.shows; result jsonb; booking_id uuid;
 outcome text; prior_sub text:=current_setting('request.jwt.claim.sub',true);
begin
 select * into bill from cs.orders where id=order_key and environment=gateway and merchant=merchant_id for update;
 if not found or received is distinct from bill.amount::numeric or code is null or code not in (2,0,-1,-2,-3)
 or (code=2 and coalesce(length(reference),0) not between 1 and 100)
 then raise exception 'Payment does not match order.';end if;
 if code=-3 then
   -- A reversal requires staff review. Never automatically release a customer's seats.
   update cs.orders set state='disputed',updated=now() where id=bill.id;
   return 'disputed';
 end if;
 if code=2 and bill.state in ('paid','tested') and bill.payment_ref is distinct from reference then
   -- Record a second provider reference for investigation. Never fulfil twice.
   update cs.orders set extra_ref=reference,updated=now() where id=bill.id;
   return 'review';
 end if;
 if bill.state in ('paid','tested','review','disputed') or code=0 then return bill.state;end if;
 if code in (-1,-2) then
   if bill.state<>'pending' then return bill.state;end if;
   outcome:=case when code=-1 then 'cancelled' else 'failed' end;
 elsif bill.state<>'pending' or bill.expires<=clock_timestamp() then
   outcome:='review';
 else
   outcome:=case when gateway='live' then 'paid' else 'tested' end;
   if bill.purpose='subscription' then
    if gateway='live' then
     update cs.cinema_plans set paid_until=greatest(now(),trial_end,paid_until)+interval '1 month' where org=bill.org;
     if not found then outcome:='review'; end if;
    end if;
   else
    begin
     select * into strict s from public.shows where id=bill.screening and organization_id=bill.org for update;
     select * into strict h from cs.checkout_holds where id=bill.reservation
       and customer=bill.payer and screening=s.id and expires>clock_timestamp() for update;
     if cs.sales_mode(bill.org)<>gateway then raise exception 'Sales changed.'; end if;
     perform set_config('request.jwt.claim.sub',bill.payer::text,true);
     perform set_config('cs.authorized_order',bill.id::text,true);
     result:=public.checkout(bill.org,'confirm',jsonb_build_object('hold',h.id,'show',s.id,'film',s.film_id,
       'hall',s.hall_id,'adult',h.adults,'child',h.children,'seats',h.labels));
     perform set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
     perform set_config('cs.authorized_order','',true);
     booking_id:=(result->>'id')::uuid;
     if booking_id is null or (result->>'total')::int is distinct from bill.amount then raise exception 'Price changed.';end if;
     if gateway='live' then
       update public.bookings set payment_status='paid',payment_id=reference,paid_at=now(),status='paid' where id=booking_id;
     else
       perform cs.sim_record(h,bill.org,'booking',bill.amount,'success',booking_id);
     end if;
    exception when raise_exception or no_data_found or unique_violation or check_violation then
     -- The payment arrived after seats or terms changed. Do not create a partial ticket.
     booking_id:=null;
     outcome:='review';
    end;
   end if;
 end if;
 update cs.orders set state=outcome,updated=now(),ticket=booking_id,
   payment_ref=case when code=2 then reference end where id=bill.id;
 return outcome;
end $$;
revoke all on function public.settle_order from public,anon,authenticated;
grant execute on function public.settle_order to service_role;

create function public.order_status(p_org uuid,order_key uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare bill cs.orders;
begin
 select * into bill from cs.orders where id=order_key and org=p_org and payer=auth.uid();
 if not found then raise insufficient_privilege; end if;
 if bill.purpose='subscription' then perform cs.staff(p_org,array['owner']); end if;
 return jsonb_build_object('state',case when bill.state='pending' and bill.expires<=now() then 'expired' else bill.state end,
  'purpose',bill.purpose,'amount',bill.amount,'environment',bill.environment,'code',
  (select b.code from public.bookings b where b.id=bill.ticket and b.user_id=bill.payer and b.organization_id=p_org));
end $$;
revoke all on function public.order_status from public,anon;
grant execute on function public.order_status to authenticated;
create or replace function cs.receipt(b public.bookings) returns jsonb language sql stable as $$
 select jsonb_build_object('id',b.id,'code',b.code,'film',f.title,'time',s.time_label,'date',s.show_date,
  'cinema',o.name,'cinemaSlug',o.slug,'hall',h.name,'total',b.total,'status',b.status,'tender',b.tender,'adult',b.adult_count,'child',b.child_count,
  'seats',(select jsonb_agg(t.label order by t.row_index,t.col_index) from public.booking_seats bs
    join public.seats t on t.id=bs.seat_id where bs.booking_id=b.id))
 from public.shows s join public.organizations o on o.id=b.organization_id join public.films f on f.id=s.film_id and f.organization_id=b.organization_id
 join public.halls h on h.id=s.hall_id and h.organization_id=b.organization_id
 where s.id=b.show_id and s.organization_id=b.organization_id
$$;
-- Bind direct links and mutations to the selected cinema as well as the
-- ticket holder. Staff reads still require the original session and MFA checks.
create function public.cinema_ticket(p_org uuid,ref text,cmd text,params jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare holder uuid; receipt jsonb;
begin
 select b.user_id into holder from public.bookings b where b.organization_id=p_org and b.code=ref;
 if found and auth.uid() is not null then
  if holder=auth.uid() then
   if cmd='cancel' then return public.cancel_test_booking(ref); end if;
   return public.my_ticket(ref,cmd,params);
  elsif cmd='read' then
   receipt:=public.customer_ticket(ref);
   if receipt is not null then return receipt;end if;
  end if;
 end if;
 raise exception 'Ticket unavailable for this cinema and account.';
end $$;
revoke all on function public.cinema_ticket from public,anon;
grant execute on function public.cinema_ticket to authenticated;
commit;
