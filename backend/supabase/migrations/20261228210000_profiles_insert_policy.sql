create policy "profiles own insert" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
