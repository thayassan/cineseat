-- Both suspension and removal revoke access. Only suspension can be resumed.
alter table public.organization_members add column suspended boolean not null default false,
 add constraint suspension_revokes_access check (not suspended or revoked_at is not null);

create function cs.keep_owner() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.role='owner' and old.revoked_at is null and
   (tg_op='DELETE' or new.role<>'owner' or new.revoked_at is not null or new.organization_id<>old.organization_id) then
  perform 1 from public.organizations where id=old.organization_id for update;
  if not exists(select 1 from public.organization_members where organization_id=old.organization_id
     and user_id<>old.user_id and role='owner' and revoked_at is null) then
   raise exception 'Keep at least one active owner.';
  end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger retain_active_owner before update or delete on public.organization_members
 for each row execute function cs.keep_owner();

-- Expose only the fields needed on the public site.
create function public.cinema_identity(p_org uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('name',name,'logo_url',logo_url,'primary_color',primary_color,
   'secondary_color',secondary_color,'default_language',default_language,'currency',currency)
 from public.organizations where active and id=p_org
$$;
revoke all on function public.cinema_identity from public;
grant execute on function public.cinema_identity to authenticated,anon;

create function public.own_cinema(p_org uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 member uuid; new_role text:=args->>'role'; action text:=args->>'action'; items jsonb;
 label text:=trim(args->>'name'); logo text:=nullif(trim(args->>'logo_url'),'');
 dataset text:=args->>'dataset'; original_role text;
begin
 -- Serialize all access changes before rechecking the caller's role.
 if op in ('membership','security_change') then
  perform 1 from public.organizations where id=p_org for update;
 end if;
 perform cs.staff(p_org,array['owner']);
 if op in ('settings','branding') then return public.cinema_identity(p_org);
 elsif op in ('staff','security') then
  select jsonb_agg(jsonb_build_object('id',m.user_id,'email',u.email,'role',m.role,
    'created',m.created_at,'suspended',m.suspended) order by m.role,u.email) into items
  from public.organization_members m join auth.users u on u.id=m.user_id
  where m.organization_id=p_org and (m.revoked_at is null or m.suspended);
  return jsonb_build_object('items',coalesce(items,'[]'));
 elsif op='membership' then
  if action in ('invite','change') and coalesce(new_role,'') not in ('owner','manager','counter')
   then raise exception 'Unknown staff role.'; end if;
  if action='invite' then
   select id into member from auth.users where lower(email)=lower(trim(args->>'email'));
   if not found then raise exception 'Unable to find this email account.'; end if;
   insert into public.organization_members(organization_id,user_id,role) values(p_org,member,new_role)
    on conflict (organization_id,user_id) do update set role=excluded.role,revoked_at=null,created_at=now()
    where organization_members.revoked_at is not null and not organization_members.suspended;
   if not found then raise exception 'Already on staff. Use the existing entry.'; end if;
  elsif action in ('change','remove') then
   member:=(args->>'id')::uuid;
   select role into original_role from public.organization_members where organization_id=p_org
     and user_id=member and revoked_at is null for update;
   if not found then raise exception 'Active staff member not found.'; end if;
   if action='remove' then
    update public.organization_members set revoked_at=now() where user_id=member and organization_id=p_org;
   else
    update public.organization_members set role=new_role where user_id=member and organization_id=p_org;
   end if;
  else raise exception 'Unknown staff operation.'; end if;
  perform cs.log(p_org,action,'staff',member::text,jsonb_strip_nulls(jsonb_build_object('previous',original_role,'role',new_role)));
 elsif op='security_change' then
  member:=(args->>'id')::uuid;
  if action='suspend' then
   update public.organization_members set revoked_at=now(),suspended=true
    where user_id=member and organization_id=p_org and role<>'owner' and revoked_at is null;
  elsif action='resume' then
   update public.organization_members set revoked_at=null,suspended=false
    where user_id=member and organization_id=p_org and role<>'owner' and suspended;
  else raise exception 'Unknown access operation.'; end if;
  if not found then raise exception 'Staff access cannot be changed.'; end if;
  perform cs.log(p_org,action,'staff',member::text);
 elsif op='save_settings' then
  if coalesce(length(label),0) not between 1 and 80 or label ~ '[<>]' or
    coalesce(args->>'default_language','') not in ('en','si','ta')
    then raise exception 'Check the cinema name and language.'; end if;
  update public.organizations set name=label,default_language=args->>'default_language' where id=p_org;
  perform cs.log(p_org,'update','settings',p_org::text);
 elsif op='save_branding' then
  if coalesce(args->>'primary_color','') !~ '^#[a-fA-F0-9]{6}$'
    or coalesce(args->>'secondary_color','') !~ '^#[a-fA-F0-9]{6}$'
    or (logo is not null and (length(logo)>400 or logo !~ '^/logos/[A-Za-z0-9_-]+\.(jpg|png|webp)$'))
    then raise exception 'Check the colours and public logo path.'; end if;
  update public.organizations set primary_color=args->>'primary_color',
    secondary_color=args->>'secondary_color',logo_url=logo where id=p_org;
  perform cs.log(p_org,'update','branding',p_org::text);
 elsif op='data-export' then
  return jsonb_build_object('bookings',(select count(*) from public.bookings where organization_id=p_org),
   'shows',(select count(*) from public.shows where organization_id=p_org),
   'events',(select count(*) from public.audit_log where organization_id=p_org));
 elsif op='export' then
  if dataset='bookings' then
   select jsonb_agg(to_jsonb(x)) into items from (
    select id,show_id,created_at,total,adult_count,child_count,status,tender,payment_status,checked_in_at
    from public.bookings where organization_id=p_org order by created_at
   ) x;
  elsif dataset='shows' then
   select jsonb_agg(to_jsonb(x)) into items from (
    select s.id,f.title,h.name,s.show_date,s.time_label,s.cancelled,s.active
    from public.shows s join public.films f on f.id=s.film_id and f.organization_id=p_org
    join public.halls h on h.id=s.hall_id and h.organization_id=p_org
    where s.organization_id=p_org order by s.show_date
   ) x;
  elsif dataset='events' then
   select jsonb_agg(to_jsonb(x)) into items from (
    select id,actor_id,a.action,entity,entity_id,created_at from public.audit_log a
    where a.organization_id=p_org order by created_at
   ) x;
  else raise exception 'Choose a dataset.'; end if;
  perform cs.log(p_org,'export',dataset,p_org::text);
  return jsonb_build_object('items',coalesce(items,'[]'));
 else raise insufficient_privilege using message='Access denied.'; end if;
 return jsonb_build_object('saved',true);
end $$;
revoke all on function public.own_cinema from public,anon;
grant execute on function public.own_cinema to authenticated;
