create or replace function public.create_booking(
  p_film_id text, p_show_id text, p_adult integer, p_child integer, p_seat_ids text[], p_email text
) returns jsonb language plpgsql set search_path = public as $$
declare v_show public.shows; v_booking public.bookings; v_total integer := 0; v_i integer := 0; v_seat public.seats; v_title text;
begin
  if p_adult < 0 or p_child < 0 or cardinality(p_seat_ids) < 1 or cardinality(p_seat_ids) > 8 or cardinality(p_seat_ids) <> p_adult + p_child then raise exception using errcode='22023', message='Check your tickets and seats.'; end if;
  select * into v_show from public.shows where id=p_show_id and active;
  if not found then raise exception using errcode='22023', message='Check your tickets and seats.'; end if;
  select title into v_title from public.films where id=p_film_id;
  for v_i in 1..cardinality(p_seat_ids) loop
    select * into v_seat from public.seats where id=p_seat_ids[v_i] and hall_id=v_show.hall_id;
    if not found then raise exception using errcode='22023', message='Unknown seat.'; end if;
    v_total := v_total + case when v_seat.seat_type='P' then case when v_i <= p_adult then 1800 else 1500 end else case when v_i <= p_adult then 1400 else 1100 end end;
  end loop;
  insert into public.bookings(code,user_id,email,show_id,total,adult_count,child_count)
    values ('CS-'||upper(substr(md5(random()::text||clock_timestamp()::text),1,10)), auth.uid(), lower(trim(p_email)), p_show_id, v_total, p_adult, p_child) returning * into v_booking;
  insert into public.booking_seats(booking_id,show_id,seat_id) select v_booking.id,p_show_id,unnest(p_seat_ids);
  return jsonb_build_object('code',v_booking.code,'film',coalesce(v_title,p_film_id),'time',v_show.time_label,'date',v_show.show_date,'seats',p_seat_ids,'total',v_total);
exception when unique_violation then raise exception using errcode='23505', message='A seat was just taken. Choose another.';
end; $$;
