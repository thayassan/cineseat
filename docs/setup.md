# Setup (Node 18 or newer)

## Supabase
For an existing project check the migration history before applying changes.
On a fresh development database apply the SQL files in `backend/supabase/migrations`
in filename order. The original `20261228070000` file creates the same
`profiles own insert` policy as `20261228210000`. If that exact policy is already present,
the latter file has no additional SQL to apply. The isolated database tests handle
this one duplicate. Review existing organization memberships before inviting staff.
The original `20261228090000` migration could assign owner to pre-existing customer profiles.
 Put the project URL, anon/publishable key, service-role key, TMDB key, and organization ID in `backend/.env` only. Never commit `.env` or expose the service-role key to the frontend.

## Run locally
```sh
npm ci
npm --prefix backend ci
npm --prefix frontend ci
# Configure backend/.env, then run the servers in separate terminals.
npm --prefix backend start
npm --prefix frontend start
```
Open `http://localhost:5173`. Customers use `/account`; staff use `/admin/login`. Granting access adds a member. Each member requests their own email code at sign-in.

## Supabase Auth email
In Supabase, open **Authentication → SMTP Settings** and configure a verified sender through Brevo, Resend, or another SMTP provider. In **Authentication → Email Templates**, update both the **Confirm signup** and **Magic Link** templates so the email visibly includes the six-digit token placeholder `{{ .Token }}`. Do not replace it with a client-side token or log it. Set the Auth OTP length to **6 digits** and keep the expiry short (the application expects a five-minute code lifetime).

Customer `/account` requests may create a Supabase user. Staff `/admin/login` requests use `shouldCreateUser: false` and are accepted only for an invited member of the organization; ineligible staff requests return the same generic response without sending a code or revealing staff status.

Run `npm test` from the repository root. This includes Node tests and a disposable local PostgreSQL cluster with a simulated Auth schema. Run `npm run test:browser` to build and run Chrome checks with intercepted Auth calls. The tests use installed Chrome on macOS or a Playwright Chromium installation elsewhere.

## Deploy
Run the backend on a Node host with `NODE_ENV=production`, a specific `FRONTEND_ORIGINS`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TMDB_KEY`, and `TRUST_PROXY=1`. Publish the frontend `dist/` directory with `API_URL=https://your-api`.

For Vercel + Render, set Root Directory to `frontend` in the Vercel project settings. Set the frontend build variable `API_URL` to an empty value so browser calls remain same-origin. `vercel.json` proxies `/api/*` to `https://cineseat-api.onrender.com/api/*`; replace that hostname with the actual Render service URL before deploying. Set the Render `FRONTEND_ORIGINS` to the exact Vercel origin, set `TRUST_PROXY=1`, and use HTTPS. Keep `COOKIE_SAMESITE=Lax` when using the Vercel proxy. Verify `/api/health`, login, logout, and an admin permission denial after deployment.

## Role workspaces

Use a development Supabase project. Review and apply the new timestamped migrations
in order before opening staff pages. Keep all real values in the ignored
`backend/.env`. Set `NODE_ENV=development`, `DEFAULT_ORGANIZATION_ID`,
`SUPABASE_URL`, `SUPABASE_ANON_KEY` and the server-only
`SUPABASE_SERVICE_ROLE_KEY`. Never put the service key in the frontend.

Set `OWNER_TEST_EMAIL`, `MANAGER_TEST_EMAIL`, `COUNTER_TEST_EMAIL` and
`CUSTOMER_TEST_EMAIL` to distinct addresses you control. Run `npm --prefix backend ci`
then `npm run seed:test-users` from the repository root. This writes to the configured
project. It reuses users, preserves existing profiles, refuses conflicting memberships,
and adds a sample hall, films and two shows per Colombo calendar day. It never sets
a password. Use separate browser profiles and request a fresh email code at
`/admin/login` for staff or `/account` for the customer.

## Migration order for the staff console

After the existing booking lifecycle migration, review these four new files.

1. `20261230010000_counter.sql` adds seat labels, preserves historical allocations, restricts direct writes and installs the booking, ticket, counter and development seed functions.
2. `20261230020000_management.sql` installs programme management, pricing, scoped reports and cancellation.
3. `20261230030000_owner.sql` installs staff access controls, branding, exports and the last-owner check.
4. `20261230040000_customer_test_booking.sql` permits a customer to release their own eligible online test booking. Paid and counter bookings are excluded.

Use a development database first. The seed script creates Auth users and inserts database records. Run it only after confirming the project and aliases. The environment guard cannot identify a production database behind a development configuration. Changing server environment variables requires a backend restart.
