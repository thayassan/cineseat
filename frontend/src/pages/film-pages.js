const ratesFor = (id) => {
  const prices =
    C.shows.find((s) => s.id === id)?.fares ||
    C.rates[C.shows.find((s) => s.id === id)?.hall] ||
    C.prices;
  return { ...prices, W: prices.S };
};
function extraFares(map, prices) {
  return Object.entries({ V: 'VIP', R: 'Recliner', C: 'Couple • per person' })
    .filter(([k]) => map.some((s) => s.type === k))
    .map(
      ([k, name]) =>
        `<span class="fare-${k}">${name} · ${money(prices[k].adult)} / ${money(prices[k].child)}</span>`,
    )
    .join('');
}
function seatButtons(map, rows, chosen, taken, handle) {
  return map
    .map(
      (s) =>
        `<button type="button" title="${s.id}" data-seat="${s.id}" aria-label="Seat ${s.id}${s.type === 'W' ? ', wheelchair space' : ''}" aria-pressed="${chosen.includes(s.id)}" class="${s.type} ${chosen.includes(s.id) ? 'sel' : taken.includes(s.id) ? 'red' : ''}" style="grid-area:${rows.length - s.row}/${s.col + 1}" ${taken.includes(s.id) ? 'disabled' : ''} ${handle ? `onclick="toggle('${s.id}')"` : ''}>${s.type === 'W' ? '♿' : s.id}</button>`,
    )
    .join('');
}
const list = new Set();
let last = '';
const reminders = new Set();
const soon = [['Avengers: Secret Wars', '17 December 2027', 265]];
const offers = [
  ['Student Tuesday', '20% off with a student ID.'],
  ['Family Pack', 'Two adults and two children, one saving.'],
  ['Bank Card Days', 'Discounts on selected cards.'],
];
function lastTicket() {
  return ticketPage(true);
}
async function pick(f, s) {
  if (!s) return;
  if (C.shows.find((x) => x.id === s)?.film) f = C.shows.find((x) => x.id === s).film;
  const previous = routePath();
  S = { film: f, show: s, adult: 2, child: 0, seats: [], email: '' };
  const availability = await api('/api/taken?show=' + encodeURIComponent(s));
  if (previous !== routePath() || S?.show !== s) return;
  if (availability.error)
    return staticPage('Seat availability unavailable', '<a href="/movies">Browse films</a>');
  S.taken = availability.taken;
  save(true);
  draw();
  scrollTo(0, 0);
}
function count(k, d) {
  const n = S[k] + d;
  if (n < 0 || S.adult + S.child + d > 8 || S.adult + S.child + d < 1) return;
  S[k] = n;
  while (S.seats.length > S.adult + S.child) {
    const group = C.group(C.seats(C.shows.find((s) => s.id === S.show).hall), S.seats.at(-1));
    S.seats = S.seats.filter((x) => !group.includes(x));
  }
  draw();
}
function toggle(id) {
  const group = C.group(C.seats(C.shows.find((s) => s.id === S.show).hall), id);
  if (group.some((x) => S.seats.includes(x))) S.seats = S.seats.filter((x) => !group.includes(x));
  else if (
    group.some((x) => S.taken.includes(x)) ||
    S.seats.length + group.length > S.adult + S.child
  )
    return notify('Choose enough tickets for the full pair.');
  else S.seats.push(...group);
  draw();
}
function draw() {
  const show = C.shows.find((s) => s.id == S.show),
    map = C.seats(show.hall),
    need = S.adult + S.child;
  const total = S.seats.reduce(
    (t, id, i) =>
      t + ratesFor(S.show)[map.find((s) => s.id == id).type][i < S.adult ? 'adult' : 'child'],
    0,
  );
  const x = q('.map')?.scrollLeft || 0;
  app.innerHTML =
    steps(1, 'film(S.film)') +
    `<h2>Choose your seats · ${esc(show.time)}</h2>` +
    '<div class="counts glass">' +
    ['adult', 'child']
      .map(
        (k) =>
          `<div><span>${k == 'adult' ? 'Adults' : 'Children'}<small>LKR ${ratesFor(S.show).S[k].toLocaleString()} / ${ratesFor(S.show).P[k].toLocaleString()}</small></span><button aria-label="Fewer ${k}" onclick="count('${k}',-1)">−</button><b>${S[k]}</b><button aria-label="More ${k}" onclick="count('${k}',1)">+</button></div>`,
      )
      .join('') +
    '</div>' +
    `<div class="row"><button onclick="best()">Pick best seats for me</button></div><p class="key"><span><i style="--k:#38e1ff;--b:transparent"></i>Standard</span><span><i style="--k:#ffb13b;--b:transparent"></i>Premium</span><span><i style="--k:#ff4fa3;--b:#ff4fa3"></i>Selected</span><span><i style="--k:#4a4d57;--b:#4a4d57"></i>Booked</span><span>♿ Wheelchair</span>${extraFares(map, ratesFor(S.show))}</p><div class="map"><div class="seats">` +
    seatButtons(map, C.halls[show.hall], S.seats, S.taken, true) +
    `</div></div><div class="screen">SCREEN</div>` +
    bar(total, need, 'details()', 'Continue', S.seats.length == need);
  q('.map').scrollLeft = x;
}
const bar = (total, need, go, label, ok) =>
  `<div class="bar glass"><button onclick="${go == 'details()' ? 'film(S.film)' : 'draw()'}">‹ Back</button><div class="sum">${S.seats.length} of ${need} seats ${S.seats.join(', ')}<br><b>LKR ${total.toLocaleString()}</b></div><button class="main" ${ok ? '' : 'disabled'} onclick="${go}">${ok ? label : `Choose ${need - S.seats.length} more seat${need - S.seats.length > 1 ? 's' : ''}`}</button></div>`;
function details() {
  const map = C.seats(C.shows.find((s) => s.id == S.show).hall);
  const total = S.seats.reduce(
    (t, id, i) =>
      t + ratesFor(S.show)[map.find((s) => s.id == id).type][i < S.adult ? 'adult' : 'child'],
    0,
  );
  app.innerHTML =
    steps(2, 'draw()') +
    `<h2>Your details</h2><p>${esc(C.films.find((f) => f.id == S.film).title)} • ${esc(C.shows.find((s) => s.id == S.show).date) + ' · ' + esc(C.shows.find((s) => s.id == S.show).time)}</p><div class="breakdown glass">${S.seats.map((id, i) => `<div><span>${id} • ${i < S.adult ? 'Adult' : 'Child'}</span><span>LKR ${ratesFor(S.show)[map.find((s) => s.id == id).type][i < S.adult ? 'adult' : 'child'].toLocaleString()}</span></div>`).join('')}<div><span>Booking fee</span><span>LKR 0</span></div><div><b>Total</b><b>LKR ${total.toLocaleString()}</b></div></div><p>This test booking uses your signed-in email. No payment will be taken.</p><p id="err" role="alert"></p>` +
    bar(total, S.adult + S.child, 'pay()', 'Confirm (test booking)', true);
  scrollTo(0, 0);
}
async function pay() {
  const selection = S;
  const r = await api('/api/book', {
    film: S.film,
    show: S.show,
    adult: S.adult,
    child: S.child,
    seats: S.seats,
    email: S.email,
  });
  if (S !== selection || routePath() !== '/checkout') return;
  if (r.status === 401) {
    sessionStorage.setItem('continue-checkout', 'yes');
    account();
    return;
  }
  if (r.status === 409) return checkoutPage();
  if (r.error) {
    q('#err').textContent = r.error;
    return;
  }
  sessionStorage.setItem('booking-result', r.code);
  sessionStorage.removeItem('continue-checkout');
  S = null;
  view = { v: 'lastTicket' };
  history.replaceState({}, '', '/booking/result');
  save();
  return ticketPage(true);
}
