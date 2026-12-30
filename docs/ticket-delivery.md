# Ticket delivery

Set these on the backend service only. Redeploy after updating settings.

- RESEND_API_KEY — a Resend sending key
- TICKET_FROM — sender address on your verified domain
- TICKET_SITE — optional public origin, defaults to https://cineseat-lk.vercel.app
- CINEMA_ADDRESS — optional location for directions and PDF tickets
- CINEMA_SUPPORT — optional customer support email

The worker requires the existing Supabase service role configuration. Without mail settings, customers can still access tickets in Account → My Bookings. The worker checks every 15 seconds while the server is running. Use an always-on instance for timely reminders. It tries each job up to five times within a day. Sent means accepted by the provider. Verify delivery and bounces in Resend. Older queued messages are skipped.

After setup, use a verified test customer to confirm a booking. Compare the PDF reference with My Bookings, then change seats, verify the updated message and cancel the test ticket. Cancellation messages have no attachment. Existing bookings are not automatically emailed by the migration.

Managers can adjust customer change deadlines under Shows → Booking rules. Only eligible, unchecked online test bookings can be changed. Rescheduling keeps the original reference and price and is limited to one change of screening. Tickets downloaded before a change still refer to the same booking. Refresh the PDF for current details. Staff should validate against the live record.
