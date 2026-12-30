alter table public.profiles add column preferences jsonb not null default '{}' check(octet_length(preferences::text)<=70000);
create table cs.closure_requests(customer uuid references auth.users on delete cascade,org uuid,requested timestamptz default now(),primary key(customer,org));
revoke all on cs.closure_requests from public,anon,authenticated;

create function public.account_options(p_org uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or p_org is null then raise insufficient_privilege;end if;
 if op='requests' then
   perform cs.staff(p_org,array['owner']);
   return jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object('email',u.email,'requested',r.requested,'active',exists(
      select from public.bookings b join public.shows s on s.id=b.show_id where b.user_id=u.id and b.organization_id=p_org and not b.cancelled and (s.ends_at is null or s.ends_at>now())
    )) order by r.requested) from cs.closure_requests r join auth.users u on u.id=r.customer where r.org=p_org),'[]'));
 elsif op='request' and args->>'confirm'='DELETE' then
   if exists(select from public.bookings b join public.shows s on s.id=b.show_id where b.user_id=uid and not b.cancelled and coalesce(s.ends_at,s.starts_at+interval '1 day',now()+interval '1 day')>now())
   then raise exception 'You still have active tickets. Wait until after your visit.';end if;
   insert into cs.closure_requests(customer,org) values(uid,p_org) on conflict do nothing;
 elsif op='withdraw' then
   delete from cs.closure_requests where customer=uid and org=p_org;
 elsif op<>'read' then raise exception 'Check your confirmation.';end if;
 return jsonb_build_object('requested',(select requested from cs.closure_requests where customer=uid and org=p_org),
 'sessions',coalesce((select jsonb_agg(jsonb_build_object('current',s.id::text=auth.jwt()->>'session_id','created',to_jsonb(s)->>'created_at'))
 from auth.sessions s where s.user_id=uid and coalesce((to_jsonb(s)->>'not_after')::timestamptz,'infinity')>now()),'[]'));
end $$;
revoke all on function public.account_options from public,anon;
grant execute on function public.account_options to authenticated;

create function cs.default_reminder() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.user_id is not null and new.sold_by is null and new.status in ('confirmed','paid') and
 exists(select from public.profiles where id=new.user_id and preferences->>'reminders'='true') then
   insert into cs.ticket_changes(ticket,reminders) values(new.id,true) on conflict(ticket) do nothing;
 end if;
 return new;
end $$;
create trigger default_reminder after insert on public.bookings for each row execute function cs.default_reminder();
