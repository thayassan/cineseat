// Seat step: 3D hall or 2D map
const auto3d = '2d';
let mode = auto3d;
try {
  mode = localStorage.getItem('seatmode') || auto3d;
} catch {}
const draw2d = raw.draw;
let seatSize = 38;
function mapControls() {
  const area = q('.map');
  const controls = document.createElement('div');
  controls.className = 'zoom-bar';
  controls.innerHTML = `<button aria-label="Zoom out">−</button><button>Reset view</button><button aria-label="Zoom in">+</button>`;
  area.before(controls);
  const [minus, reset, plus] = controls.children;
  function size(next, center = false) {
    const middle = (area.scrollLeft + area.clientWidth / 2) / area.scrollWidth;
    seatSize = next;
    area.style.setProperty('--seat-size', seatSize + 'px');
    minus.disabled = seatSize <= 32;
    plus.disabled = seatSize >= 56;
    area.scrollLeft = area.scrollWidth * (center ? 0.5 : middle) - area.clientWidth / 2;
  }
  minus.onclick = () => size(seatSize - 6);
  plus.onclick = () => size(seatSize + 6);
  reset.onclick = () => size(38, true);
  size(seatSize);
}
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
    q('#seat-undo').disabled = !S.seats.length;
    old.contentWindow.postMessage(state(), '*');
    return;
  }
  const previous = q('.map'),
    scroll = previous?.scrollLeft;
  const focused = document.activeElement;
  const focusKey =
    focused?.dataset.seat || focused?.getAttribute('aria-label') || focused?.textContent;
  const returnFocus = focused?.matches(
    '.map button,.counts button,.seat-actions button,[aria-label="Seat view"] button',
  );
  draw2d();
  q('.counts').insertAdjacentHTML(
    'beforebegin',
    `<div class="pills" role="group" aria-label="Seat view">${['2d', '3d'].map((m) => `<button class="${mode == m ? 'on' : ''}" aria-pressed="${mode == m}" onclick="setMode('${m}')">${m.toUpperCase()} view</button>`).join('')}</div>`,
  );
  if (returnFocus) {
    const target = [
      ...app.querySelectorAll(
        '.map button,.counts button,.seat-actions button,[aria-label="Seat view"] button',
      ),
    ].find(
      (el) => (el.dataset.seat || el.getAttribute('aria-label') || el.textContent) === focusKey,
    );
    target?.focus({ preventScroll: true });
  }
  if (mode != '3d') {
    mapControls();
    const area = q('.map');
    area.scrollLeft = scroll ?? (area.scrollWidth - area.clientWidth) / 2;
    return;
  }
  const f = hallFrame(show, C.films.find((x) => x.id === S.film).title, map, state());
  f.id = 'hall3d';
  f.dataset.key = key;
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
