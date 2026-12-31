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

## Sign-in setup

Use the same Supabase project for Auth, the database and the API. Review its migration history and active memberships **before** switching staff sign-in. In particular verify every existing owner, since an earlier migration could grant owner access to customers. Try this on a development project first. The staff API requires the new staff authentication migration below.

| Who | Local entry | How to sign in |
| --- | --- | --- |
| Customer | [Account](http://localhost:5173/account) | Choose a Google account or request an email code. Use the same address for previous tickets. |
| Counter | [Staff sign in](http://localhost:5173/admin/login) | Invited email and individual password. Sign out at shift change. |
| Manager | [Staff sign in](http://localhost:5173/admin/login) | Invited email and password, then the authenticator app. |
| Owner | [Staff sign in](http://localhost:5173/admin/login) | Invited email and password or the matching Google account, then the authenticator app. |

### 1. Server settings

In the local ignored `backend/.env` file configure `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `DEFAULT_ORGANIZATION_ID`. Get the server key in Supabase **Project Settings → API Keys**. The service-role key is needed for staff invitations, password recovery and the seed script. Keep it exclusively on the backend. The organization ID is the UUID of the active cinema in `public.organizations`. Set `FRONTEND_ORIGINS=http://localhost:5173` and `COOKIE_SAMESITE=Lax`. Restart the API after editing. Never put Google or Supabase secrets in frontend settings.

### 2. Supabase email and MFA

- Open **Authentication → Sign In / Providers → Email**. Enable email sign-in, allow customer signup and keep email confirmation enabled. Use a six-digit email OTP, a 60-second send interval and a short expiry such as 300 seconds. Set the minimum password length to 12.
- Keep the verified Brevo SMTP sender under **Authentication → Emails**. In **Templates**, save a code-based body for each of **Confirm signup**, **Magic Link** and **Reset password**. The first template covers new customers, the second covers returning customers and the third handles both first-time staff password setup and recovery. Remove the confirmation link from these three bodies. Use subjects such as “Your CineSeat sign-in code” and “Set your CineSeat staff password”. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates)
- Enable enrollment and verification for **Authenticator app (TOTP)** under **Authentication → Multi-Factor**. Leave email-based customer access available. The API and database require the higher assurance level only for privileged staff operations. [Supabase authenticator setup](https://supabase.com/docs/guides/auth/auth-mfa/totp)

Use this HTML for each code email.

```html
<h2>CineSeat verification</h2>
<p>Enter this code in the CineSeat tab where you requested it.</p>
<p style="font-size:28px;letter-spacing:5px">{{ .Token }}</p>
<p>Never share this code. If you didn't request it, ignore this email.</p>
```

### 3. Google account chooser

These settings assume the API runs locally and Auth is hosted by Supabase. The browser first goes to Google via Supabase, then returns to CineSeat. The two callback URLs serve different purposes.

| Where | Local test value |
| --- | --- |
| Google Auth Platform → Clients → Authorized JavaScript origins | `http://localhost:5173` |
| Google Auth Platform → Clients → Authorized redirect URIs | Copy the exact callback URL from Supabase's Google provider, normally `https://<project-ref>.supabase.co/auth/v1/callback` |
| Supabase Authentication → URL Configuration → Site URL | `http://localhost:5173` for a development project. Keep the public URL for an existing live project. |
| Supabase Authentication → URL Configuration → Redirect URLs | `http://localhost:5173/auth/callback` |

1. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview). Configure Branding with the CineSeat app name, support address and developer contact. Use External for public customers. While testing, add the intended Google accounts under Audience → Test users where required. Use only the basic OpenID, email and profile scopes.
2. Create an OAuth client of type **Web application** under Clients. Enter the Google origin and redirect URI from the table.
3. In **Supabase → Authentication → Sign In / Providers → Google**, enable Google, save its client ID and secret and set the URL configuration above. Keep Google as the only social provider for staff. Other linked social providers require a separate policy review for owner access. [Supabase Google setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
4. For production add the HTTPS frontend origin to Google and the exact HTTPS frontend `/auth/callback` URL in Supabase. Use separate development credentials where possible and remove local URLs from production. Update the Google redirect URI when changing Supabase projects. Use the same browser tab throughout the flow. CineSeat keeps the PKCE verifier in a short-lived HttpOnly cookie and exchanges the authorization code on the server. [Supabase PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow)

### 4. First login and verification

- Staff must have a membership in the configured cinema. Use the development seed below or have an owner grant access on **Staff**. Granting access alone does not email a password. Each employee chooses **Set or reset password**, enters their invited email, uses the latest recovery code and sets a personal password. Leave the authenticator field blank on first setup. If already enrolled, also enter the app code. Never send credentials, setup QR images or codes to anyone.
- On first manager or owner sign-in, scan the QR with an authenticator app or open it on the same device. Verify the current code. Later sign-ins use the enrolled authenticator. If the device is lost, arrange an identity-verified recovery with the project administrator. A password reset alone cannot remove MFA.
- Test staff sign-in using a separate browser profile for each role. Check that counter staff can open Sales, a manager cannot open Staff, and an owner can review sign-ins under Audit logs. After five minutes, staff changes, suspensions and exports require fresh authenticator verification. Staff access locks after 30 minutes of inactivity. Customer email codes cannot unlock staff pages.
- Test both a new and a returning customer at Account. Select seats before Google sign-in, then verify checkout restores available seats. If you receive a link, recheck the specific template and request a new code. If staff recovery gives a generic message but no mail, check active membership and the default cinema, then Supabase Auth and Brevo transactional logs. Avoid sharing log entries containing credentials.

Run `npm test` from the repository root. This includes Node tests and a disposable local PostgreSQL cluster with a simulated Auth schema. Run `npm run test:browser` to build and run Chrome checks with intercepted Auth calls. The tests use installed Chrome on macOS or a Playwright Chromium installation elsewhere.

## Deploy
Run the backend on a Node host with `NODE_ENV=production`, a specific `FRONTEND_ORIGINS`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TMDB_KEY`, and `TRUST_PROXY=1`. Publish the frontend `dist/` directory with the same-origin proxy described below.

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
a password. Use the first-login steps above.

## Migration order for the staff console

After the existing booking lifecycle migration, check these migrations in order and apply only missing ones.

1. `20261230010000_counter.sql` adds seat labels, preserves historical allocations, restricts direct writes and installs the booking, ticket, counter and development seed functions.
2. `20261230020000_management.sql` installs programme management, pricing, scoped reports and cancellation.
3. `20261230030000_owner.sql` installs staff access controls, branding, exports and the last-owner check.
4. `20261230040000_customer_test_booking.sql` permits a customer to release their own eligible online test booking. Paid and counter bookings are excluded.
5. [20261231010000_staff_authentication.sql](../backend/supabase/migrations/20261231010000_staff_authentication.sql) enforces staff login methods and MFA, tracks active staff sessions, records sign-ins, and protects ticket and owner operations. Apply it before using this version of the staff API. The migration uses Supabase Auth's session table and signed JWT claims.
6. [20261231020000_homepage_banners.sql](../backend/supabase/migrations/20261231020000_homepage_banners.sql) adds private banner artwork, the public schedule and audited manager and owner edits.

The hosted CineSeat project records steps 1–5 together as `cineseat_counter_management_owner_customer_and_staff_authentication` and step 6 as `homepage_banners`. Treat those entries as applied. Compare migration names and schema before syncing an existing database, since the hosted timestamps differ from the filenames.

Use a development database first. The seed script creates Auth users and inserts database records. Run it only after confirming the project and aliases. The environment guard cannot identify a production database behind a development configuration. Changing server environment variables requires a backend restart.


## Homepage and showtimes

1. Sign in as a manager or owner. Publish films in **Films**, set a hall's layout and prices, and schedule dates in **Shows**. Quick booking uses these screenings. Without upcoming screenings, customers see catalogue search.
2. Open [Banners](http://localhost:5173/admin/banners). Choose a published film, enable it, set its priority and choose 5–20 seconds per slide. Lower numbers appear first. Dates follow Colombo time and include the end date.
3. Optionally upload a wide desktop image and a portrait mobile image. Choose PNG, JPEG or WebP up to 10 MB per file. The browser compresses the artwork before saving. Without a mobile image the desktop artwork is used. Select **Use default artwork** and save to clear an override.
4. Check the homepage on a phone and a desktop. The first ten active banners appear in priority order. Without active banners, the slideshow selects films with screenings, then falls back to the catalogue. A single slide stays still. With multiple slides you can pause, swipe or use the arrows. Reduced motion starts paused.

Saved films, reminders and the notification list are local to the browser tab. Offers are samples. Checkout defaults to test bookings. See [cinema setup and payments](cinema-commerce.md) for onboarding, subscription renewals and PayHere.
