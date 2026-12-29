# Architecture
Browser -> static frontend -> Node HTTPS API -> Supabase Auth/Postgres.

The browser never calls Supabase directly for application data. The backend owns TMDB calls, service-role access, booking RPC calls, session cookies, organization scoping, and role checks. Every reply is `{success, data, error}`.

Public endpoints include `GET /api/catalog`, `GET /api/taken?key=`, and `POST /api/book`. Account endpoints use the HttpOnly `sid` cookie. Admin endpoints are under `/api/admin/*` and enforce owner, manager, or counter permissions on every request.

`/api/taken` selects only `booking_seats.seat_id`; RLS controls which booking rows are visible. Bookings are created by the Supabase `create_booking()` transaction and the unique `(show_id, seat_id)` rule blocks double booking.

The API uses a request-scoped Supabase Auth client for the Google PKCE exchange, OTP verification, password login, recovery and authenticator challenges. Session cookies are HttpOnly. The database function `staff_assurance` checks the current cinema membership, active session, login method and MFA state. Staff RPCs independently check those claims. The browser never chooses a role. See [sign-in setup](setup.md#sign-in-setup).

The frontend is a static multi-page shell with one startup router for `/`, `/account`, `/admin`, and `/admin/login`. Scripts share a global scope and load in the order in `public/index.html`; all local asset URLs are root-relative so nested routes work.
