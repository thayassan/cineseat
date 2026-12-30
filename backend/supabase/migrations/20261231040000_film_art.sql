-- Keep uploaded images out of catalogue JSON. Only the current film references can be read.
create table cs.film_assets (
  film_id text references public.films(id),
  slot text check (slot in ('poster','image')),
  revision uuid not null unique,
  content bytea not null,
  primary key(film_id,slot)
);
alter table cs.film_assets enable row level security;
revoke all on cs.film_assets from public,anon,authenticated;

create function public.save_film_art(p_org uuid,op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  payload jsonb:=args-'poster_upload'-'image_upload';
  result jsonb; kind text; path text; raw bytea; rev uuid; target text;
begin
  perform cs.staff(p_org,array['manager','owner']);
  if op is distinct from 'film' or args->>'action' is distinct from 'save' then
    raise exception 'Expected a film save.';
  end if;
  foreach kind in array array['poster','image'] loop
    if args->>kind like '/api/film-art/%' then
      payload:=payload||jsonb_build_object(kind,'');
    end if;
  end loop;
  result:=public.manage_cinema(p_org,op,payload);
  target:=result->>'id';
  foreach kind in array array['poster','image'] loop
    path:=args->>kind;
    if nullif(args->>(kind||'_upload'),'') is not null then
      raw:=decode(args->>(kind||'_upload'),'base64');
      if length(raw) not between 20 and (case when kind='poster' then 195000 else 330000 end)
        or substring(raw from 1 for 4)<>'RIFF'::bytea or substring(raw from 9 for 4)<>'WEBP'::bytea
      then raise exception 'Invalid WebP artwork.'; end if;
      rev:=gen_random_uuid();
      insert into cs.film_assets values(target,kind,rev,raw)
        on conflict(film_id,slot) do update set revision=excluded.revision,content=excluded.content;
      path:='/api/film-art/'||rev;
    elsif path like '/api/film-art/%' then
      if not exists(select from cs.film_assets where film_id=target and slot=kind
        and '/api/film-art/'||revision=path) then raise exception 'Reload this film before editing artwork.'; end if;
    else
      continue;
    end if;
    update public.films set poster=case when kind='poster' then path else poster end,
      image=case when kind='image' then path else image end where id=target and organization_id=p_org;
  end loop;
  return result;
end $$;
revoke all on function public.save_film_art from public,anon;
grant execute on function public.save_film_art to authenticated;

create function public.film_art(p_org uuid,asset uuid) returns text
language plpgsql security definer set search_path='' as $$
declare visible boolean; bytes bytea;
begin
  select f.active and not f.hidden and not f.draft,a.content into visible,bytes
    from cs.film_assets a join public.films f on f.id=a.film_id
    where a.revision=asset and f.organization_id=p_org
      and '/api/film-art/'||asset in (f.poster,f.image);
  if not found then return null; end if;
  if visible is not true then
    if auth.uid() is null then return null; end if;
    perform cs.staff(p_org,array['manager','owner']);
  end if;
  return encode(bytes,'base64');
end $$;
revoke all on function public.film_art from public;
grant execute on function public.film_art to anon,authenticated;
