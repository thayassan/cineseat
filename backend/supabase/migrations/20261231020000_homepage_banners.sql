-- Private artwork, exposed only via a time-filtered read and the staff operations below.
create schema cinema_media;
revoke all on schema cinema_media from public,anon,authenticated;
grant usage on schema cinema_media to anon,authenticated;

create table cinema_media.banners (
  organization_id uuid not null references public.organizations,
  film_id text not null references public.films,
  enabled boolean not null,
  priority smallint not null check (priority between 1 and 999),
  seconds smallint not null check (seconds between 5 and 20),
  starts date not null,
  ends date check (ends >= starts),
  desktop text check (length(desktop) <= 440000 and desktop ~ '^UklGR[A-Za-z0-9+/]+={0,2}$'),
  mobile text check (length(mobile) <= 260000 and mobile ~ '^UklGR[A-Za-z0-9+/]+={0,2}$'),
  revision uuid not null default gen_random_uuid(),
  primary key (organization_id,film_id)
);
alter table cinema_media.banners enable row level security;
revoke all on cinema_media.banners from public,anon,authenticated;

create function cinema_media.active_banners(p_org uuid, asset uuid, portrait boolean)
returns jsonb language sql stable security definer set search_path='' as $$
  select case when asset is null then
    coalesce(jsonb_agg(jsonb_build_object('film',b.film_id,'seconds',b.seconds,'revision',b.revision,
      'desktop',b.desktop is not null,'mobile',b.mobile is not null,'ends',b.ends)
      order by b.priority,b.film_id),'[]'::jsonb)
    else to_jsonb(max(case when portrait then b.mobile else b.desktop end)) end
  from cinema_media.banners b
  join public.films f on f.id=b.film_id and f.organization_id=b.organization_id
  join public.organizations o on o.id=b.organization_id and o.active
  where b.organization_id=p_org and b.enabled and f.active and not f.hidden
    and cs.today()>=b.starts and (b.ends is null or cs.today()<=b.ends)
    and (asset is null or b.revision=asset)
$$;

create function cinema_media.edit_banners(p_org uuid, op text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  target text := args->>'id';
  result jsonb;
begin
  perform cs.staff(p_org,array['manager','owner']);
  if op='banners' and target is null then
    select jsonb_agg(jsonb_build_object('id',f.id,'title',f.title,'enabled',b.enabled,
      'priority',b.priority,'seconds',b.seconds,'starts',b.starts,'ends',b.ends)
      order by b.priority,f.title) into result
    from public.films f left join cinema_media.banners b
      on b.film_id=f.id and b.organization_id=f.organization_id
    where f.organization_id=p_org and f.active and not f.hidden;
    return jsonb_build_object('items',coalesce(result,'[]'),'today',cs.today());
  end if;
  perform 1 from public.films where id=target and organization_id=p_org and active and not hidden for share;
  if not found then raise exception 'Choose a published film.'; end if;
  if op='banners' then
    select jsonb_build_object('desktop',desktop,'mobile',mobile) into result
      from cinema_media.banners where organization_id=p_org and film_id=target;
    return coalesce(result,'{}');
  end if;
  if op<>'save_banner' or op is null then raise insufficient_privilege; end if;
  insert into cinema_media.banners as old
    (organization_id,film_id,enabled,priority,seconds,starts,ends,desktop,mobile)
  values (p_org,target,(args->>'enabled')::boolean,(args->>'priority')::smallint,
    (args->>'seconds')::smallint,(args->>'starts')::date,nullif(args->>'ends','')::date,
    nullif(args->>'desktop',''),nullif(args->>'mobile',''))
  on conflict (organization_id,film_id) do update set
    enabled=excluded.enabled, priority=excluded.priority,seconds=excluded.seconds,
    starts=excluded.starts, ends=excluded.ends, revision=gen_random_uuid(),
    desktop=case when args ? 'desktop' then excluded.desktop else old.desktop end,
    mobile=case when args ? 'mobile' then excluded.mobile else old.mobile end;
  perform cs.log(p_org,'save_banner','films',target,jsonb_build_object('enabled',args->>'enabled'));
  return jsonb_build_object('saved',true);
end $$;

create function public.active_banners(p_org uuid, asset uuid default null, portrait boolean default false)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cinema_media.active_banners(p_org,asset,portrait)
$$;
create function public.edit_banners(p_org uuid, op text, args jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cinema_media.edit_banners(p_org,op,args)
$$;
revoke all on function cinema_media.edit_banners, public.edit_banners,
  cinema_media.active_banners, public.active_banners from public,anon,authenticated;
grant execute on function cinema_media.edit_banners, public.edit_banners to authenticated;
grant execute on function cinema_media.active_banners, public.active_banners to anon,authenticated;
