# Setup (Node 18 or newer)

## Supabase
Create a Supabase project and apply every SQL file in `backend/supabase/migrations` in filename order. Put the project URL, anon/publishable key, service-role key, TMDB key, and organization ID in `backend/.env` only. Never commit `.env` or expose the service-role key to the frontend.

## Run locally
```sh
cd backend && cp .env.example .env && npm start
cd frontend && cp .env.example .env && npm start
```
Open `http://localhost:5173`. Customers use `/account`; staff use `/admin/login`. Supabase Auth sends the email codes/invitations.

Tests: `cd backend && npm test`; build: `cd frontend && npm run build`.

## Deploy
Run the backend on a Node host with `NODE_ENV=production`, a specific `FRONTEND_ORIGINS`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TMDB_KEY`, and `TRUST_PROXY=1`. Publish the frontend `dist/` directory with `API_URL=https://your-api`.

Use one site/proxy domain where possible. Cross-site cookies require correct HTTPS, SameSite and CORS settings.
