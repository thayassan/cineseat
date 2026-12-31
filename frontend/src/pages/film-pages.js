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
const soon = [];
function lastTicket() {
  return ticketPage(true);
}
let pickRequest = 0;
async function pick(f, s) {
  if (!s) return;
  if (C.shows.find((x) => x.id === s)?.film) f = C.shows.find((x) => x.id === s).film;
  const previous = routePath();
  let party = { adult: 2, child: 0 };
  try {
    const { adult, child } = JSON.parse(sessionStorage.getItem(cinemaKey('cs-party')) || '{}');
    if (
      Number.isInteger(adult) &&
      Number.isInteger(child) &&
      adult >= 0 &&
      child >= 0 &&
      adult + child >= 1 &&
      adult + child <= 8
    )
      party = { adult, child };
  } catch {}
  const request = ++pickRequest;
  const availability = await api('/api/taken?show=' + encodeURIComponent(s));
  if (previous !== routePath() || request !== pickRequest) return;
  if (availability.error)
    return staticPage('Seat availability unavailable', '<a href="/movies">Browse films</a>');
  const screening = C.shows.find((show) => show.id === s);
  if (!screening || screeningState(screening, availability).disabled) {
    notify('This screening is full or closed. Please choose another time.');
    return;
  }
  S = {
    film: f,
    show: s,
    ...party,
    seats: [],
    email: '',
    deadline: availability.deadline,
    taken: unavailableSeats(availability),
  };
  save(true);
  draw();
  scrollTo(0, 0);
}
function count(k, d) {
  const n = S[k] + d;
  if (n < 0 || S.adult + S.child + d > 8 || S.adult + S.child + d < 1) return;
  S[k] = n;
  try {
    sessionStorage.setItem(
      cinemaKey('cs-party'),
      JSON.stringify({ adult: S.adult, child: S.child }),
    );
  } catch {}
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
    return notify(
      group.length > 1
        ? 'Choose enough tickets for the full pair.'
        : 'Deselect a seat or increase the ticket count.',
    );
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
  app.innerHTML =
    steps(1, 'film(S.film)') +
    `<div class="seat-heading"><h2>Choose your seats</h2><small>${esc(C.films.find((f) => f.id === S.film)?.title)} · ${showLabel(show)} · ${esc(C.hallNames[show.hall])}</small></div>` +
    '<div class="counts glass">' +
    ['adult', 'child']
      .map(
        (k) =>
          `<div><span>${k == 'adult' ? 'Adults' : 'Children'}<small>${['S', 'P']
            .filter((type) => map.some((seat) => seat.type === type))
            .map((type) => hallTypes[type] + ' ' + money(ratesFor(S.show)[type][k]))
            .join(
              '<br>',
            )}</small></span><button aria-label="Fewer ${k}" onclick="count('${k}',-1)">−</button><b>${S[k]}</b><button aria-label="More ${k}" onclick="count('${k}',1)">+</button></div>`,
      )
      .join('') +
    '</div>' +
    `<div class="row seat-actions"><button onclick="best()">Pick best seats for me</button><button id="seat-undo" onclick="toggle(S.seats.at(-1))" ${S.seats.length ? '' : 'disabled'}>Undo last seat</button></div><p class="key"><span><i style="--k:#38e1ff;--b:transparent"></i>Standard</span><span><i style="--k:#ffb13b;--b:transparent"></i>Premium</span><span><i style="--k:#ff4fa3;--b:#ff4fa3"></i>Selected</span><span><i style="--k:#4a4d57;--b:#4a4d57"></i>Booked</span><span>♿ Wheelchair</span>${extraFares(map, ratesFor(S.show))}</p><div class="map" role="region" aria-label="Seat map" tabindex="0"><div class="seats">` +
    seatButtons(map, C.halls[show.hall], S.seats, S.taken, true) +
    `</div></div><div class="screen">SCREEN</div>` +
    bar(total, need, 'details()', 'Continue', S.seats.length == need);
}
const bar = (total, need, go, label, ok) =>
  `<div class="bar glass"><button onclick="${go == 'details()' ? 'film(S.film)' : 'draw()'}">‹ Back</button><div class="sum" aria-live="polite">${S.seats.length} of ${need} seats ${S.seats.join(', ')}<br><b>LKR ${total.toLocaleString()}</b></div><button class="main" ${ok ? '' : 'disabled'} onclick="${go}">${ok ? label : `Choose ${need - S.seats.length} more seat${need - S.seats.length > 1 ? 's' : ''}`}</button></div>`;
const salesClock = (value) =>
  new Date(value).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Colombo',
  });
function watchSales(node, deadline, seatPage = false) {
  if (node.querySelector('.co-close')) return;
  const note = document.createElement('small');
  note.className = 'co-close';
  (seatPage ? node.querySelector('.sum') : node).append(note);
  const timer = setInterval(tick, 1000);
  function tick() {
    if (!node.isConnected) return clearInterval(timer);
    const left = Date.parse(deadline) - Date.now();
    if (left <= 0) {
      clearInterval(timer);
      if (seatPage) return closedCheckout();
      node.disabled = true;
      note.textContent = 'Sales closed';
    } else {
      note.textContent = 'Sales close ' + salesClock(deadline) + ' · Colombo';
      note.classList.toggle('urgent', left <= 900000);
    }
  }
  tick();
}
function closedCheckout(holdExpired = false) {
  const filmId = S?.film;
  staticPage(
    holdExpired ? 'Seat reservation expired' : 'Sales closed',
    `<p role="alert">${holdExpired ? 'Your seats are no longer held. Check availability to try again.' : 'This screening is no longer on sale. Choose another time to continue.'}</p>
 ${holdExpired ? '<button class="main" onclick="checkoutPage(true)">Choose seats again</button>' : ''}
 <button id="co-next">Choose another showtime</button> <a href="/movies">Browse movies</a>`,
  );
  q('#co-next').onclick = async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    try {
      await loadCatalogue();
    } catch {
      button.disabled = false;
      button.textContent = 'Retry loading showtimes';
      return;
    }
    if (button.isConnected) C.films.some((f) => f.id === filmId) ? film(filmId) : movies();
  };
}
async function details() {
  const selection = S,
    show = C.shows.find((s) => s.id === S.show),
    movie = C.films.find((f) => f.id === S.film);
  if (!show || !movie) return closedCheckout();
  const payload = {
    film: S.film,
    show: S.show,
    hall: show.hall,
    adult: S.adult,
    child: S.child,
    seats: S.seats,
  };
  app.innerHTML =
    steps(2, 'checkoutPage(true)') +
    `<section class="co">
 <aside class="glass"><p class="eyebrow">YOUR SCREENING</p>
 <div class="co-film"><img ${imageAttrs(movie)}><div><h2>${esc(movie.title)}</h2><strong>${esc(dateLabel(show.date))} · ${esc(show.time)}</strong><p>${esc(C.hallNames[show.hall] || show.hall)}<br>${esc(show.version || movie.language)}</p></div></div>
 <p>${S.seats.length} of ${S.adult + S.child} seats ${esc(S.seats.join(', '))}</p>
 <button onclick="checkoutPage(true)">Change seats</button></aside>
 <section class="glass" id="co-panel" aria-live="polite">Checking seat availability…</section></section>`;
  scrollTo(0, 0);
  const panel = q('#co-panel');
  const r = await api('/api/hold', payload);
  if (!panel.isConnected || S !== selection) return;
  if (r.status === 401) {
    panel.innerHTML =
      '<h2>Sign in to hold your seats</h2><p>Your selection is saved in this tab. Seats are reserved after sign-in, subject to availability.</p><button class="main">Sign in to reserve</button>';
    panel.querySelector('button').onclick = () => {
      sessionStorage.setItem(cinemaKey('continue-checkout'), 'yes');
      account();
    };
    return;
  }
  if (r.error) {
    if (/sales are closed|screening unavailable/i.test(r.error)) return closedCheckout();
    panel.innerHTML = `<p role="alert">${esc(r.error)}</p><button onclick="checkoutPage(true)">Review seats</button>`;
    return;
  }
  S.hold = r.hold;
  S.expires = r.expires;
  save();
  const map = C.seats(show.hall);
  let total = 0;
  const rows = S.seats
    .map((id, i) => {
      const type = map.find((s) => s.id === id).type,
        adult = i < S.adult;
      const price = Number(r.prices[type === 'W' ? 'S' : type][adult ? 'adult' : 'child']);
      total += price;
      return `<div><span>${esc(id)} · ${adult ? 'Adult' : 'Child'}</span><span>${money(price)}</span></div>`;
    })
    .join('');
  const gateway = ['sandbox', 'live'].includes(r.mode);
  panel.removeAttribute('aria-live');
  panel.innerHTML = `<div class="co-time"><div><b>Seats held for</b><small>Sales close ${salesClock(r.deadline)} · Colombo</small></div><strong class="co-clock" role="timer"></strong></div>
 <form><h2>Your details</h2><label>Email<input readonly value="${esc(r.email)}"></label>
 ${gateway ? billingFields(r.name, r.mobile) : `<div class="co-fields"><label>Name (optional)<input autocomplete="name" name="customer" maxlength="60" value="${esc(r.name)}"></label><label>Mobile (optional)<input autocomplete="tel" type="tel" name="mobile" maxlength="24" value="${esc(r.mobile)}"></label></div>`}
 <div class="co-cost">${rows}<div><span>Booking fee</span><span>LKR 0</span></div><div><b>Total</b><b>${money(total)}</b></div></div>
 ${gateway ? `<p>${r.mode === 'sandbox' ? 'PayHere test checkout. No money will be taken.' : 'Complete payment on PayHere before the timer expires.'}</p>` : ` <label>Simulated payment · No money will be taken<select name="outcome"><option value="success">Successful payment</option><option value="failed">Failed payment</option><option value="pending">Pending payment</option><option value="cancelled">Cancel payment and release seats</option></select></label>`}<div role="alert"></div>
 <button class="main">${gateway ? (r.mode === 'sandbox' ? 'Test payment' : 'Pay ' + money(total)) + ' with PayHere' : 'Confirm (test booking)'}</button></form>`;
  const clock = q('.co-clock'),
    form = panel.querySelector('form'),
    submit = form.querySelector('button'),
    error = form.querySelector('[role=alert]');
  const offset = Date.parse(r.now) - Date.now(),
    remaining = () => Date.parse(r.expires) - Date.now() - offset;
  let busy = false;
  const timer = setInterval(tick, 500);
  function tick() {
    if (!panel.isConnected) return clearInterval(timer);
    const left = Math.max(0, Math.ceil(remaining() / 1000));
    if (!left && !busy) {
      clearInterval(timer);
      return closedCheckout(Date.parse(r.deadline) > Date.now() + offset);
    }
    clock.textContent = [Math.floor(left / 60), left % 60]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
    clock.parentNode.classList.toggle('urgent', left <= 60);
  }
  tick();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy || submit.disabled) return;
    if (remaining() <= 0) return tick();
    busy = true;
    submit.disabled = true;
    if (gateway) {
      const label = submit.textContent;
      submit.textContent = 'Opening PayHere…';
      const problem = await payWithGateway({
        ...Object.fromEntries(new FormData(form)),
        expected: total,
        kind: 'tickets',
        hold: r.hold,
      });
      if (problem) {
        error.textContent = problem;
        busy = false;
        submit.disabled = false;
        submit.textContent = label;
      }
      return;
    }
    submit.textContent = 'Confirming…';
    const result = await api('/api/book', {
      ...payload,
      hold: r.hold,
      outcome: form.elements.outcome.value,
      name: form.elements.customer.value,
      mobile: form.elements.mobile.value,
    });
    if (!panel.isConnected || selection !== S) return clearInterval(timer);
    if (result.simulation) {
      if (result.simulation === 'cancelled') {
        clearInterval(timer);
        sessionStorage.removeItem(cinemaKey('continue-checkout'));
        S = null;
        save();
        panel.innerHTML =
          '<h2>Payment cancelled</h2><p>Your seats were released. No money was taken.</p><a href="/movies">Choose another show</a>';
        return;
      }
      busy = false;
      submit.disabled = false;
      submit.textContent = 'Retry test payment';
      error.textContent =
        'Test payment ' +
        result.simulation +
        '. No ticket issued. Choose another result before the timer ends.';
      return;
    }
    clearInterval(timer);
    if (result.error) {
      if (/reservation expired/i.test(result.error)) return closedCheckout(true);
      if (/sales are closed/i.test(result.error)) return closedCheckout();
      submit.textContent = 'Booking not confirmed';
      error.innerHTML = `${esc(result.error)} <a href="/account">Check my bookings</a>`;
      return;
    }
    sessionStorage.setItem(cinemaKey('booking-result'), result.code);
    sessionStorage.removeItem(cinemaKey('continue-checkout'));
    S = null;
    view = { v: 'lastTicket' };
    history.replaceState({}, '', cinemaPath('/booking/result'));
    save();
    return ticketPage(true);
  };
}
