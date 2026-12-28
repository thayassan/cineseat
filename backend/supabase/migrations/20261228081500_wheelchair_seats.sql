alter table public.seats drop constraint if exists seats_seat_type_check;
alter table public.seats add constraint seats_seat_type_check check (seat_type in ('S','P','W'));
