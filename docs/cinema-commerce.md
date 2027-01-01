# Cinema setup and payments

## Release order

1. Apply [the cinema commerce migration](../backend/supabase/migrations/20270102010000_cinema_commerce.sql) after the account preferences migrations on a development database. Then apply [the platform migration](super-admin.md#installation-and-access-control). Back up and test the upgrade before releasing it. Existing cinemas retain their original access and simulated bookings. The migration does not change ticket codes or allocate seats.
2. Deploy the API and frontend together after the database. Keep the original `DEFAULT_ORGANIZATION_ID` for old links. Configure staff authentication and the server service key as described in [setup](setup.md).
3. The Render blueprint opens 14-day trials with `CINEMA_SIGNUP=1`, `PAYHERE_ENABLED=0` and `CINEMA_MONTHLY_LKR=0`. For a manually configured API, set the same values on the web service. Omitted signup settings keep registration closed. Verify the `signup` flag and a null `monthly` price at `/api/cinemas`. Keep the gateway off until the merchant is approved. A price of zero disables renewal checkout.
4. Open `/business` with a verified customer account. Choose a unique short link. One trial cinema is available per founding account. A user can also join multiple other cinemas through staff invitations. The first owner signs in with Google or a staff password, then an authenticator. Use password setup if the account previously used email codes.
5. Open `/admin/subscription?cinema=your-slug`, create a hall, add a film and schedule a screening. Copy the cinema link. Listing is optional and requires super admin approval for new registrations. Unlisted venues remain accessible by direct link and appear in the directory for their staff and customers with bookings. Listing is a discovery setting, not access control.
6. Check `/cinemas` and open two cinemas in separate tabs. Check catalogue, images, seat selections, staff permissions and My bookings. Older links without a cinema parameter continue to use the default cinema. Accounts and profile preferences are shared across cinemas.

## Merchant configuration

This version uses one merchant per deployment for both business subscriptions and ticket sales. It has no split payouts or independent merchant accounts. Confirm the commercial arrangement before processing payments for other businesses. Use a separate test deployment and database. Treat test tickets as test data.

Use a new, private domain-specific merchant secret. Rotate any credential that has been pasted into a message or screenshot. Keep it in the API host's secret settings. Use the [PayHere Checkout API](https://support.payhere.lk/api-&-mobile-sdk/checkout-api) and a registered domain. The server notification endpoint must be reachable over public HTTPS.

- Set the backend [PayHere configuration](deployment.md#payhere-sandbox) and `PAYHERE_ENABLED=1`. Keep `PAYHERE_SANDBOX=1` while testing. A mode mismatch pauses PayHere ticket checkout.
- Set `CINEMA_MONTHLY_LKR` to the approved monthly fee in whole rupees. A new trial runs for 14 days. Each verified live renewal adds one calendar month from the later of current access expiry or the payment date. There is no automatic renewal. Test renewals are recorded without changing the end date.
- A database operator can select a new cinema's ticket payment mode. First confirm the matching venue and current mode. For a test deployment, replace the example slug and run the following in the database editor.

```sql
select o.id, o.name, o.slug, p.sales, p.trial_end, p.paid_until
from public.organizations o join cs.cinema_plans p on p.org = o.id
where o.slug = 'replace-with-verified-slug';

update cs.cinema_plans p set sales = 'sandbox'
from public.organizations o
where p.org = o.id and o.slug = 'replace-with-verified-slug' and p.sales = 'demo'
returning o.slug, p.sales;
```

The supported modes are `demo` for simulations, `sandbox` for PayHere tests, `off` to pause online sales, and `live` for approved merchant processing. Do not switch a live venue to simulation to troubleshoot a gateway outage. Use `off`. Expired plans pause new online and counter sales. Admission and existing tickets remain available. The original cinema has no plan row and the database prevents its enrollment.

## Payment verification

The browser sends the hold reference or a request for one month of access. The API checks identity, owner access for renewals, and server pricing. The provider receives billing details through a hosted checkout form. Only a verified notification can mark the order paid. Redirects query order status. A late payment cannot displace a new seat holder.

Test a successful purchase, cancellation, failed payment, duplicate notification, changed price, expired hold and a plan renewal. Check the actual PayHere dashboard and the latest 100 orders in `/admin/billing`. Verify delivery of both the callback and the email before enabling live charges. Tests in this repository use a disposable database, synthetic payment messages and intercepted browser requests.

For a review or disputed order, compare its reference, amount, provider payment ID and ticket status with the merchant portal. Reconcile and refund manually as appropriate. Staff cancellations of paid tickets flag their orders for review. Refunds and chargeback resolution are not automated. Customer self-service changes remain limited to eligible test bookings. Review the draft customer policies and support details before a live launch.

Live mode requires production configuration, an approved merchant, live credentials, `PAYHERE_SANDBOX=0` and an explicit `live` sales mode for each participating cinema. The gateway switch also controls plan renewals. Keep credentials and modes stable while orders are outstanding.
