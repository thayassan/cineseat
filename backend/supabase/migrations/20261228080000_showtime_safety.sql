create extension if not exists btree_gist;
alter table public.shows add column if not exists starts_at timestamptz;
alter table public.shows add column if not exists ends_at timestamptz;
create index if not exists shows_hall_date_idx on public.shows(hall_id,show_date);
create or replace function public.prevent_show_overlap() returns trigger language plpgsql set search_path=public as $$
begin
 if new.starts_at is not null and new.ends_at is not null and exists(select 1 from shows s where s.hall_id=new.hall_id and s.id<>new.id and s.cancelled=false and s.starts_at is not null and tstzrange(s.starts_at,s.ends_at,'[)') && tstzrange(new.starts_at,new.ends_at,'[)')) then raise exception using errcode='23P01',message='That hall already has an overlapping show.'; end if;
 return new;
end; $$;
drop trigger if exists shows_no_overlap on public.shows;
create trigger shows_no_overlap before insert or update on public.shows for each row execute function public.prevent_show_overlap();
