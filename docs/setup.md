# Setup (Node 18 or newer)
## Run locally (two Terminal windows)
    cd backend && cp .env.example .env && npm start
    cd frontend && cp .env.example .env && npm start
Put TMDB_KEY in backend/.env only. Open http://localhost:5173. Sign-in codes appear in the backend window.
Tests: cd backend && npm test

## Deploy
Backend (a Node host with a persistent disk): root folder backend, start `npm start`, health check /api/health.
Set NODE_ENV=production, FRONTEND_ORIGINS=https://your-site, TMDB_KEY, TRUST_PROXY=1, DATA_DIR=(persistent disk). Run one instance only.
Frontend (a static host): root folder frontend, build `npm run build`, publish dist. Set API_URL=https://your-api.

Cookies: Safari blocks cross-site cookies. Use one domain (www.example.com and api.example.com), or proxy /api through the frontend host and build with API_URL empty.
Email sign-in is switched off in production until an email service is added.
