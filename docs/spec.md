# CineSeat Role-Based Pages Specification

## Scope

CineSeat supports cinema-specific links, business registration, prepaid subscriptions
and optional PayHere checkout. See [cinema setup](cinema-commerce.md).
The [super admin dashboard](super-admin.md) at `/super-admin` manages registrations, trials, plans and owner reminders.
Organization deletion and other integrations remain deferred.

Customer profiles are shared. Bookings and staff permissions belong to the selected
cinema. Links without a cinema parameter use the original default cinema.

## Roles and routes

### Customer

`/`, `/movies`, `/movies/:id`, `/my-list`, `/account`, `/checkout`,
`/booking/result`, `/ticket/:code`, `/help`, `/terms`, `/privacy`, and
`/refund-policy`.

Customers can browse, select shows and seats, book, view tickets, update their
profile, manage their list, and cancel eligible bookings. They cannot access
staff or organization data.

### Counter

`/admin`, `/admin/sales`, `/admin/bookings`, and `/admin/check-in`.

Counter staff can view the operational dashboard, create counter bookings,
search bookings, and check in tickets. Refunds are disabled by default.

### Manager

`/admin`, `/admin/bookings`, `/admin/check-in`, `/admin/films`,
`/admin/halls`, `/admin/shows`, `/admin/pricing`, `/admin/banners`, `/admin/customers`,
`/admin/reports`, and `/admin/audit-logs`.

Managers can operate cinema content and bookings but cannot manage owners,
subscriptions, billing, or organization deletion.

### Owner

All manager routes plus `/admin/staff`, `/admin/settings`,
`/admin/branding`, `/admin/security`, and `/admin/data-export`.

Owners can manage directory visibility and check access at `/admin/subscription`.
They can review PayHere orders at `/admin/billing`. Integrations and organization
deletion remain deferred.

## Access rules

- Use one router with real URLs that work on refresh and browser Back/Forward.
- Enforce role and organization membership in the backend for every request.
- Frontend link hiding is not authorization.
- Signed-out users go to the relevant sign-in page.
- Wrong roles see an Access denied state.
- Every page needs loading, empty, error, phone, and desktop states.
- Preserve the navy/teal theme, Figtree typography, glass cards, pill buttons,
  current animations, and the 2D/3D seat map.

## Test users

The local seed script must read aliases from backend `.env`, refuse to run in
production, create or find the users, assign roles in the default cinema, and
insert sample data. The seed never sets passwords or fixed codes. Customers use Google or
email OTP. Invited counter staff and managers use individual passwords.
Owners may also use Google. Managers and owners require an authenticator.
See [sign-in setup](setup.md#sign-in-setup) for enrollment and recovery.

```text
OWNER_TEST_EMAIL=s.thayassan@gmail.com
MANAGER_TEST_EMAIL=thayassan19@gmail.com
COUNTER_TEST_EMAIL=thayassan3@gmail.com
CUSTOMER_TEST_EMAIL=intamil7@gmail.com
```

## Phases

1. Router and layouts
2. Customer pages
3. Counter pages
4. Manager pages
5. Owner pages

After each phase: run tests and frontend build, commit the changes, list URLs
to check for each role, and stop for review. Never print or commit secrets,
weaken RLS, or call placeholder pages complete.
