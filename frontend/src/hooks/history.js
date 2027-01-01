// The URL decides the page. Keep the unfinished selection in this tab only.
let view = { v: 'home' },
  restoring = false;
let kept;
try {
  kept = JSON.parse(sessionStorage.getItem(cinemaKey('cs2')));
  for (const id of kept?.list || []) list.add(id);
  for (const title of kept?.reminders || []) reminders.add(title);
  S = kept?.st?.S || null;
} catch {}
function save() {
  if (location.pathname.startsWith('/admin') || location.pathname.startsWith('/super-admin')) return;
  try {
    sessionStorage.setItem(
      cinemaKey('cs2'),
      JSON.stringify({ st: { ...view, S }, list: [...list], reminders: [...reminders] }),
    );
    history.replaceState({ v: view.v }, '');
  } catch {}
}
const raw = { account, lastTicket, draw, details };
// Route changes push one entry. Editing the current selection replaces it.
const paths = {
  account: '/account',
  home: '/',
  movies: '/movies',
  myList: '/my-list',
  details: '/checkout',
  lastTicket: '/booking/result',
};
for (const name of [...Object.keys(paths), 'film', 'draw']) {
  window[name] = (...args) => {
    const path = paths[name] || '/movies/' + encodeURIComponent(name === 'film' ? args[0] : S.film);
    if (!restoring && (location.pathname !== path || (name === 'draw' && view.v === 'film')))
      history.pushState({ v: name }, '', cinemaPath(path));
    view = { v: name };
    save();
    const result = raw[name](...args);
    if (name === 'draw' && S?.deadline && q('.bar')) watchSales(q('.bar'), S.deadline, true);
    return result;
  };
}
app.addEventListener('input', save);
app.addEventListener('click', () => setTimeout(save));
function catalogueLoading() {
  app.innerHTML =
    '<section class="catalogue-loading" aria-live="polite"><div class="loading-hero"></div><div class="loading-row"><i></i><i></i><i></i></div><p>Loading films…</p></section>';
}
