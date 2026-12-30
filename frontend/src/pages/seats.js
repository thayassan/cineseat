// Seat step: 3D hall or 2D map
const auto3d = innerWidth < 700 ? '2d' : '3d';
let mode = auto3d;
try {
  mode = localStorage.getItem('seatmode') || auto3d;
} catch {}
const draw2d = raw.draw;
const state = () => ({ selected: S.seats, taken: S.taken });
function setMode(m) {
  mode = m;
  try {
    localStorage.setItem('seatmode', m);
  } catch {}
  draw();
}
raw.draw = () => {
  const key = S.film + S.show,
    old = q('#hall3d');
  const show = C.shows.find((x) => x.id == S.show),
    map = C.seats(show.hall),
    need = S.adult + S.child,
    total = S.seats.reduce(
      (t, id, i) =>
        t + ratesFor(S.show)[map.find((x) => x.id == id).type][i < S.adult ? 'adult' : 'child'],
      0,
    );
  if (mode == '3d' && old && old.dataset.key == key) {
    const n = app.querySelectorAll('.counts b');
    n[0].textContent = S.adult;
    n[1].textContent = S.child;
    q('.bar').outerHTML = bar(total, need, 'details()', 'Continue', S.seats.length == need);
    old.contentWindow.postMessage(state(), '*');
    return;
  }
  draw2d();
  q('.counts').insertAdjacentHTML(
    'beforebegin',
    `<div class="pills" role="group" aria-label="Seat view">${['3d', '2d'].map((m) => `<button class="${mode == m ? 'on' : ''}" aria-pressed="${mode == m}" onclick="setMode('${m}')">${m.toUpperCase()} view</button>`).join('')}</div>`,
  );
  if (mode != '3d' || !window.SEAT3D) return;
  const f = document.createElement('iframe');
  f.id = 'hall3d';
  f.title = '3D seat map. Use 2D view for keyboard booking.';
  f.dataset.key = key;
  const cfg = {
    prices: ratesFor(S.show),
    title: C.films.find((x) => x.id == S.film).title,
    cols: C.halls[show.hall][0].length,
    seats: map,
    ...state(),
  };
  f.srcdoc = SEAT3D.replace('__CFG__', () => JSON.stringify(cfg).replace(/</g, '\\u003c'));
  const tools = q('#app .counts').nextElementSibling,
    legend = tools.nextElementSibling;
  q('.map').replaceWith(f);
  q('.screen')?.remove();
  f.after(tools, legend);
};
addEventListener('message', (e) => {
  if (
    e.source === q('#hall3d')?.contentWindow &&
    e.data?.toggle &&
    !S.taken.includes(e.data.toggle)
  ) {
    toggle(e.data.toggle);
    save(true);
  }
});
if (view.v == 'draw' && S && S.taken) {
  restoring = true;
  draw();
  restoring = false;
}
