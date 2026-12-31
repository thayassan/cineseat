# Production deployment

Recommended setup:

- Frontend: Vercel, from `frontend/`
- Backend: Render, from `backend/`
- Database and Auth: Supabase
- Payments: PayHere Sandbox first, then PayHere Live

## Frontend

Create a Vercel project with the repository root set to `frontend/`.

Required environment variable:

```text
API_URL=
```

Keep `API_URL` empty and configure the Render destination in `frontend/vercel.json`. Configure Google and Supabase as described in [sign-in setup](setup.md#sign-in-setup). The deployment must serve the `dist/` directory and rewrite application routes to `index.html`.

## Backend

Create a Render Web Service using `render.yaml` or configure:

```text
Root directory: backend
Build command: npm ci
Start command: npm start
Health check: /api/health
```

Required secrets:

```text
NODE_ENV=production
FRONTEND_ORIGINS=https://your-cineseat-domain.com
SUPABASE_URL=...
SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
TMDB_KEY=...
DEFAULT_ORGANIZATION_ID=...
```

Never commit these values or place service-role keys in the frontend.

## PayHere Sandbox

After the frontend and backend have public HTTPS URLs, configure:

```text
PAYHERE_ENABLED=1
PAYHERE_SANDBOX=1
PAYHERE_MERCHANT_ID=...
PAYHERE_MERCHANT_SECRET=...
PAYHERE_RETURN_URL=https://your-cineseat-domain.com/payment/return
PAYHERE_CANCEL_URL=https://your-cineseat-domain.com/payment/cancel
PAYHERE_NOTIFY_URL=https://your-api.onrender.com/api/payhere/notify
```

Follow the [cinema setup and payment checks](cinema-commerce.md) for registration, plan pricing, ticket modes, callback verification and manual refunds.

## Release checklist

- Apply all Supabase migrations in filename order.
- Set `FRONTEND_ORIGINS` to the exact deployed origin.
- Confirm `/api/health` returns success.
- Confirm customer OTP, Google sign-in and return to checkout.
- Confirm staff password setup, MFA enrollment, role limits and logout.
- Confirm booking and seat locking.
- Confirm PayHere Sandbox notification delivery.
- Confirm no secrets appear in browser source or logs.
- Enable monitoring and database backups.
