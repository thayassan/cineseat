create table cs.homepage(org uuid primary key, mode text not null check(mode in ('Smart','Automatic','Manual')));
revoke all on cs.homepage from public,anon,authenticated;
create function public.banner_mode(p_org uuid,op text default 'read',args jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if op='set_mode' then
   perform cs.staff(p_org,array['manager','owner']);
   insert into cs.homepage values(p_org,args->>'mode') on conflict(org) do update set mode=excluded.mode;
   perform cs.log(p_org,'set_mode','homepage',p_org::text,jsonb_build_object('mode',args->>'mode'));
 end if;
 return jsonb_build_object('mode',coalesce((select mode from cs.homepage where org=p_org),'Smart'));
end $$;
revoke all on function public.banner_mode from public;
grant execute on function public.banner_mode to anon,authenticated,service_role;
