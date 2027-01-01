# Super admin operations

Open `/super-admin` from the original cinema’s staff dashboard or use the direct URL. Sign in with an approved account using a password or Google and the account’s authenticator. The dashboard locks after 30 minutes without a successful platform request. A change requires a code verified within the past five minutes.

## Daily workflow

- **Cinemas** shows registration status, access deadlines in Colombo time, setup progress, owner contacts and booking totals. Use the summary cards or search by cinema, slug or owner. Refresh before acting on an old page.
- **Needs review** lists new registrations. The 14-day trial starts at signup. Owners can test through their own link while awaiting approval. Approval lets the owner choose public listing. Existing registrations keep their original visibility and deadlines.
- **Extend trial** adds 7, 14 or 30 days from the later of the trial end and now. You can choose a later end date within two years. Use a manual renewal or complimentary grant to add 1, 3, 6 or 12 calendar months to the remaining access period. These actions create no orders or charges.
- **Pause sales** stops new online and counter sales. The clock keeps running. Rejection and archiving also remove the public listing. Restore, approve and resume are separate steps. Existing ticket access and admission continue. The original cinema is exempt and cannot be changed here.
- **Plans** sets hall and staff limits, availability of 3D views, branding edits and reports. A hall and its layout versions count as one hall. Lowering limits leaves existing staff and halls in place. Plan edits affect every assigned cinema. Starter defaults to one hall and three staff, Professional to five halls and 15 staff, and Enterprise has no count limits. Unassigned cinemas keep full features. Monthly amounts are private drafts. Keep `PAYHERE_ENABLED=0` and `CINEMA_MONTHLY_LKR=0` for this release.
- **Activity** shows the latest 200 changes. A reason is required. Keep it free of passwords, payment data and customer information. Each change records the operator, time, reason and previous and new values in the same transaction. Concurrent edits to the same record require a refresh.

## Installation and access control

Apply [the platform migration](../backend/supabase/migrations/20270103010000_platform.sql) after cinema commerce and before deploying the API and frontend. Confirm that the original cinema has slug `default-cinema`, matches `DEFAULT_ORGANIZATION_ID` and has no row in `cs.cinema_plans`. The migration records its ID and creates an empty platform access list.

An authorized database operator can grant access to a specifically approved account using the verified authentication user ID as the bound parameter `$1`. Check the identity and confirm exactly one returned row. Keep account IDs out of source control.

```sql
insert into cs.platform_admins (principal)
select u.id
from auth.users u
join public.organization_members m on m.user_id = u.id
join cs.platform_home h on h.org = m.organization_id
join public.organizations o on o.id = h.org and o.active
where u.id = $1::uuid and u.email_confirmed_at is not null
  and m.role = 'owner' and m.revoked_at is null
  and exists (select from auth.mfa_factors f where f.user_id = u.id
              and f.status = 'verified' and f.factor_type = 'totp')
on conflict do nothing returning principal;
```

Revoke access with `delete from cs.platform_admins where principal = $1::uuid returning principal`. Record the approval or revocation separately. Platform requests also check current original cinema ownership, the verified account, the sign-in session and authenticator. Staff roles at other cinemas do not grant platform privileges.

## Owner notifications

Owners see an in-app notice during the last seven days, after expiry or during a sales pause. **Reminders** displays up to 500 scheduled and recently sent messages. New registrations receive a welcome entry. Further notices are scheduled for seven, three and one day before access ends and at expiry. When a deadline changes, obsolete unsent reminders retire. Existing trials skip welcome mail.

To enable outbound owner mail, set `RESEND_API_KEY` and `PLAN_FROM` privately on the API service using a verified sender. The API uses its existing service key and the first `FRONTEND_ORIGINS` address for links. Restart after configuration. Ticket email has a separate `TICKET_FROM` setting.

While the API is running it checks the queue at startup and every five minutes. Sleeping or stopped instances delay delivery. Each item has a time window and up to eight attempts with increasing delays. Only one verified current owner receives it, preferring the founding owner. Paused, rejected, archived and inactive cinemas are skipped. Sent means the mail provider accepted the request. Verify actual delivery with a controlled address before enabling customer-facing mail.

## Verification

Use `npm test` and `npm run test:browser` with disposable data. After release, check that signed-out requests to `/api/super-admin` return 401, trial registration remains enabled, the public monthly price is null and existing tickets still resolve. Compare the original plan exemption, booking references, seats and access deadlines against the pre-release snapshot.
