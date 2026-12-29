create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  mobile text not null default '',
  created_at timestamptz not null default now()
);
create table public.films (
  id text primary key, title text not null, meta text not null default '', runtime text,
  "cast" text, released text, about text not null default '', hue integer not null default 0,
  image text, poster text, score integer, trailer text, active boolean not null default true
);
create table public.halls (
  id text primary key, name text not null, rows text[] not null, prices jsonb not null
);
create table public.seats (
  id text primary key, hall_id text not null references public.halls(id) on delete cascade,
  row_index integer not null, col_index integer not null, seat_type text not null check (seat_type in ('S','P')),
  unique (hall_id, row_index, col_index)
);
create table public.shows (
  id text primary key, film_id text not null references public.films(id) on delete cascade,
  hall_id text not null references public.halls(id), show_date date not null default current_date,
  time_label text not null, active boolean not null default true
);
create table public.bookings (
  id uuid primary key default gen_random_uuid(), code text not null unique,
  user_id uuid references auth.users(id) on delete set null, email text not null,
  show_id text not null references public.shows(id), total integer not null,
  adult_count integer not null, child_count integer not null,
  created_at timestamptz not null default now()
);
create table public.booking_seats (
  booking_id uuid not null references public.bookings(id) on delete cascade,
  show_id text not null references public.shows(id) on delete cascade,
  seat_id text not null references public.seats(id),
  primary key (booking_id, seat_id), unique (show_id, seat_id)
);

alter table public.profiles enable row level security;
alter table public.films enable row level security;
alter table public.halls enable row level security;
alter table public.seats enable row level security;
alter table public.shows enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_seats enable row level security;

create policy "profiles own read" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "profiles own insert" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "profiles own update" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "catalogue public read" on public.films for select to anon, authenticated using (active);
create policy "halls public read" on public.halls for select to anon, authenticated using (true);
create policy "seats public read" on public.seats for select to anon, authenticated using (true);
create policy "shows public read" on public.shows for select to anon, authenticated using (active);
create policy "bookings own read" on public.bookings for select to authenticated using ((select auth.uid()) = user_id);
create policy "booking seats own read" on public.booking_seats for select to authenticated using (exists (select 1 from public.bookings b where b.id = booking_id and b.user_id = (select auth.uid())));

create or replace function public.create_booking(
  p_film_id text, p_show_id text, p_adult integer, p_child integer, p_seat_ids text[], p_email text
) returns jsonb language plpgsql set search_path = public as $$
declare v_show public.shows; v_booking public.bookings; v_total integer := 0; v_i integer := 0; v_seat public.seats;
begin
  if p_adult < 0 or p_child < 0 or cardinality(p_seat_ids) < 1 or cardinality(p_seat_ids) > 8 or cardinality(p_seat_ids) <> p_adult + p_child then raise exception using errcode='22023', message='Check your tickets and seats.'; end if;
  select * into v_show from public.shows where id=p_show_id and film_id=p_film_id and active;
  if not found then raise exception using errcode='22023', message='Check your tickets and seats.'; end if;
  for v_i in 1..cardinality(p_seat_ids) loop
    select * into v_seat from public.seats where id=p_seat_ids[v_i] and hall_id=v_show.hall_id;
    if not found then raise exception using errcode='22023', message='Unknown seat.'; end if;
    v_total := v_total + case when v_seat.seat_type='P' then case when v_i <= p_adult then 1800 else 1500 end else case when v_i <= p_adult then 1400 else 1100 end end;
  end loop;
  insert into public.bookings(code,user_id,email,show_id,total,adult_count,child_count)
    values ('CS-'||upper(substr(encode(gen_random_bytes(5),'hex'),1,10)), auth.uid(), lower(trim(p_email)), p_show_id, v_total, p_adult, p_child) returning * into v_booking;
  insert into public.booking_seats(booking_id,show_id,seat_id) select v_booking.id,p_show_id,unnest(p_seat_ids);
  return jsonb_build_object('code',v_booking.code,'film',(select title from films where id=p_film_id),'time',v_show.time_label,'date',v_show.show_date,'seats',p_seat_ids,'total',v_total);
exception when unique_violation then raise exception using errcode='23505', message='A seat was just taken. Choose another.';
end; $$;
revoke all on function public.create_booking(text,text,integer,integer,text[],text) from public;
grant execute on function public.create_booking(text,text,integer,integer,text[],text) to authenticated;

insert into public.halls(id,name,rows,prices) values
('small','Small Hall',array['SSS..SSS','SSSSSSSS','SSSSSSSS','PPP..PPP'],'{"S":{"adult":1400,"child":1100},"P":{"adult":1800,"child":1500}}'),
('large','Large Hall',array['SSSSSS..SSSSSS','SSSSSS..SSSSSS','SSSSSS..SSSSSS','SSSSSS..SSSSSS','PPPPPP..PPPPPP','PPPPPP..PPPPPP'],'{"S":{"adult":1400,"child":1100},"P":{"adult":1800,"child":1500}}') on conflict do nothing;
insert into public.seats(id,hall_id,row_index,col_index,seat_type)
select chr(65+r.i)||s.n,'small',r.i,s.col,s.c from (select 0 i, 'SSS..SSS' row union all select 1,'SSSSSSSS' union all select 2,'SSSSSSSS' union all select 3,'PPP..PPP') r cross join lateral (select col,substr(r.row,col,1)c,row_number() over() n from generate_series(1,length(r.row)) col where substr(r.row,col,1)<>'.') s on conflict do nothing;
insert into public.seats(id,hall_id,row_index,col_index,seat_type)
select chr(65+r.i)||s.n,'large',r.i,s.col,s.c from (select 0 i, 'SSSSSS..SSSSSS' row union all select 1,'SSSSSS..SSSSSS' union all select 2,'SSSSSS..SSSSSS' union all select 3,'SSSSSS..SSSSSS' union all select 4,'PPPPPP..PPPPPP' union all select 5,'PPPPPP..PPPPPP') r cross join lateral (select col,substr(r.row,col,1)c,row_number() over() n from generate_series(1,length(r.row)) col where substr(r.row,col,1)<>'.') s on conflict do nothing;
