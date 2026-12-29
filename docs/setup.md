# Setup (Node 18 or newer)

## Supabase
Create a Supabase project and apply every SQL file in `backend/supabase/migrations` in filename order. Put the project URL, anon/publishable key, service-role key, TMDB key, and organization ID in `backend/.env` only. Never commit `.env` or expose the service-role key to the frontend.

## Run locally
```sh
cd backend && cp .env.example .env && npm start
cd frontend && cp .env.example .env && npm start
```
Open `http://localhost:5173`. Customers use `/account`; staff use `/admin/login`. Supabase Auth sends the email codes/invitations.

## Supabase Auth email
In Supabase, open **Authentication → SMTP Settings** and configure a verified sender through Brevo, Resend, or another SMTP provider. In **Authentication → Email Templates**, update both the **Confirm signup** and **Magic Link** templates so the email visibly includes the six-digit token placeholder `{{ .Token }}`. Do not replace it with a client-side token or log it. Set the Auth OTP length to **6 digits** and keep the expiry short (the application expects a five-minute code lifetime).

Customer `/account` requests may create a Supabase user. Staff `/admin/login` requests use `shouldCreateUser: false` and are accepted only for an invited member of the organization; ineligible staff requests return the same generic response without sending a code or revealing staff status.

Tests: `cd backend && npm test`; build: `cd frontend && npm run build`.

## Deploy
Run the backend on a Node host with `NODE_ENV=production`, a specific `FRONTEND_ORIGINS`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TMDB_KEY`, and `TRUST_PROXY=1`. Publish the frontend `dist/` directory with `API_URL=https://your-api`.

For Vercel + Render, set the frontend build variable `API_URL` to an empty value so browser calls remain same-origin. `vercel.json` proxies `/api/*` to `https://cineseat-api.onrender.com/api/*`; replace that hostname with the actual Render service URL before deploying. Set the Render `FRONTEND_ORIGINS` to the exact Vercel origin, set `TRUST_PROXY=1`, and use HTTPS. Keep `COOKIE_SAMESITE=Lax` when using the Vercel proxy. Verify `/api/health`, login, logout, and an admin permission denial after deployment.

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
