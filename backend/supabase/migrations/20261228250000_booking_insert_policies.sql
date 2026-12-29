create policy "bookings own insert" on public.bookings for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "booking seats own insert" on public.booking_seats for insert to authenticated
  with check (exists (select 1 from public.bookings b where b.id = booking_id and b.user_id = (select auth.uid())));
