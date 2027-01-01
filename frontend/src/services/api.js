const C = window.core,
  app = document.getElementById('app');
let S;
const demo = false;
const q = (s) => app.querySelector(s);
const API = window.APP_CONFIG.API_URL.replace(/\/$/, '');
let refreshInFlight,
  refreshVersion = 0,
  lastRefresh = false;
async function loadCatalogue() {
  const r = await api('/api/catalog');
  if (!r.films) throw new Error(r.error || 'Catalogue unavailable');
  C.films.splice(0, C.films.length, ...r.films.map(filmMedia));
  C.map3d = r.map3d !== false;
  if (r.salesMode) C.salesMode = r.salesMode;
  C.bannerMode = r.bannerMode || 'Smart';
  C.banners = r.banners || [];
  C.specs = Object.fromEntries((r.halls || []).map((h) => [h.id, h.specs || {}]));
  C.hallNames = Object.fromEntries((r.halls || []).map((h) => [h.id, h.name]));
  if (r.shows)
    C.shows.splice(
      0,
      C.shows.length,
      ...r.shows
        .filter((s) => !s.show_date || s.show_date >= C.today())
        .map((s) => ({
          id: s.id,
          date: s.show_date || C.today(),
          time: s.time_label,
          starts: s.starts_at,
          deadline: s.deadline,
          audio: s.audio,
          format: s.format,
          version: [s.audio, s.subtitles && s.subtitles + ' subtitles', s.format]
            .filter(Boolean)
            .join(' · '),
          hall: s.hall_id,
          fares: s.fares,
          film: s.film_id,
        }))
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) ||
            calendarTime(a.time).localeCompare(calendarTime(b.time)),
        ),
    );
  for (const h of r.halls || []) C.rates[h.id] = h.prices || C.prices;
  if (r.halls?.length)
    Object.assign(C.halls, Object.fromEntries(r.halls.map((h) => [h.id, h.rows])));
  return r;
}
let catalogReady = loadCatalogue();
catalogReady.catch(() => {}); // Staff pages work independently of the public catalogue.
function applyBrand(o) {
  if (!o) return;
  if (o.name === 'Default Cinema') o = { ...o, name: 'CineSeat' };
  C.cinema = o.name;
  C.salesMode = o.mode;
  document.querySelectorAll('[data-sales-note]').forEach((el) => (el.textContent = salesNote()));
  document.querySelectorAll('[data-cinema]').forEach((el) => (el.textContent = o.name));
  if (o.primary_color) document.documentElement.style.setProperty('--accent', o.primary_color);
  if (o.secondary_color) document.documentElement.style.setProperty('--bg', o.secondary_color);
  document.title = o.name === 'CineSeat' ? o.name : o.name + ' · CineSeat';
  const logo = document.querySelector('.logo span');
  if (logo) {
    logo.textContent = o.name === 'Default Cinema' ? 'CineSeat' : o.name;
    if (/^\/logos\/[a-zA-Z0-9_-]+\.(png|jpg|webp)$/.test(o.logo_url)) {
      const image = document.createElement('img');
      image.alt = '';
      image.src = o.logo_url;
      image.onerror = () => image.remove();
      logo.prepend(image);
    }
  }
}
api('/api/tenant')
  .then((r) => applyBrand(r.organization))
  .catch(() => {});
// Returns the data on success, or {error}. The server sends {success,data,error}.
async function refreshSession() {
  if (!refreshInFlight)
    refreshInFlight = fetch(API + '/api/account/refresh', {
      credentials: 'include',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
      .then((r) => r.ok)
      .catch(() => false)
      .then((success) => {
        refreshVersion++;
        lastRefresh = success;
        return success;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  return refreshInFlight;
}
async function api(url, body, retried = false) {
  const version = refreshVersion;
  try {
    const r = await fetch(API + cinemaPath(url), {
      credentials: 'include',
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (r.status === 401 && !retried && url !== '/api/account/refresh') {
      // A concurrent request may already have finished refreshing this session.
      const renewed = version === refreshVersion ? await refreshSession() : lastRefresh;
      if (renewed) return api(url, body, true);
    }
    const j = await r.json();
    return j.success ? j.data : { taken: [], ...j.data, error: j.error, status: r.status };
  } catch {
    return { error: 'Cannot reach the server. Please try again.', taken: [], films: null };
  }
}
