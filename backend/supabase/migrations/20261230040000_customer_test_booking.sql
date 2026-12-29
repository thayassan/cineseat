-- A test booking has no payment or tender. Never cancel a paid sale here.
create function public.cancel_test_booking(p_code text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b public.bookings;
begin
 update public.bookings bk set cancelled=true,cancelled_at=now(),cancelled_by=auth.uid(),status='cancelled'
 from public.shows s where bk.code=p_code and bk.user_id=auth.uid() and s.id=bk.show_id
  and bk.organization_id=s.organization_id and bk.sold_by is null and bk.tender is null
  and bk.status='confirmed' and bk.payment_status='not_required' and bk.payment_id is null
  and not bk.cancelled and bk.checked_in_at is null and s.show_date>=cs.today()
  and (s.starts_at is null or s.starts_at>now())
  and not exists(select from public.organization_members m where m.user_id=auth.uid()
    and m.organization_id=bk.organization_id and m.role='counter' and m.revoked_at is null)
 returning bk.* into b;
 if not found then raise exception 'This test booking cannot be cancelled.'; end if;
 update public.booking_seats set released=true where booking_id=b.id;
 perform cs.log(b.organization_id,'cancel_test_booking','bookings',b.id::text);
 return jsonb_build_object('cancelled',true);
end $$;
revoke all on function public.cancel_test_booking from public,anon;
grant execute on function public.cancel_test_booking to authenticated;
