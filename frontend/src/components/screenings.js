// Public screening cards share one calculation, including seats held by another checkout.
const unavailableSeats = (r) => [
  ...new Set([...(r.taken || []), ...(r.held || []), ...(r.blocked || [])]),
];
function screeningState(show, result) {
  const seats = C.seats(show.hall).filter(({ type }) => !['X', 'E', '.'].includes(type));
  const occupied = new Set(unavailableSeats(result));
  const free = seats.filter((s) => !occupied.has(s.id));
  const rates = ratesFor(show.id);
  const prices = ['adult', 'child']
    .map((key) => {
      const fares = free
        .map((s) => rates[s.type]?.[key])
        .filter((v) => v != null && Number.isFinite(Number(v)));
      return fares.length
        ? (key === 'adult' ? 'Adult' : 'Child') + ' from ' + money(Math.min(...fares))
        : '';
    })
    .filter(Boolean);
  const closed =
    result.open === false ||
    Date.parse(result.deadline || show.deadline) <= Date.now() ||
    show.date < C.today();
  const low = free.length <= Math.max(3, seats.length * 0.1);
  const busy = free.length <= seats.length * 0.3;
  const disabled = !!result.error || closed || !free.length;
  return {
    disabled,
    level: disabled ? 'off' : low ? 'low' : busy ? 'busy' : 'open',
    price: disabled ? '' : prices.join(' · '),
    label: result.error
      ? 'Check failed'
      : closed
        ? 'Sales closed'
        : !free.length
          ? 'Sold out'
          : (low ? 'Almost full' : busy ? 'Filling fast' : 'Available') +
            ' · ' +
            free.length +
            ' left',
  };
}
const dayName = (day) => (day === hallDay(C.today(), 1) ? 'Tomorrow' : dateLabel(day));
const screeningPeriod = (s) => {
  const hour = Number(calendarTime(s.time).slice(0, 2));
  return hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
};
function screeningEnd(f, s) {
  const runtime = String(f.runtime || '').trim();
  const parts = /^(?:(\d+)\s*h(?:ours?)?\s*)?(?:(\d+)\s*m(?:in(?:ute)?s?)?)?$/i.exec(runtime);
  const duration = parts && Number(parts[1] || 0) * 60 + Number(parts[2] || 0);
  if (!duration || !calendarTime(s.time)) return '';
  const mins = hallMinutes(s.time) + duration;
  return (
    ' – ' +
    String(Math.floor(mins / 60) % 24).padStart(2, '0') +
    ':' +
    String(mins % 60).padStart(2, '0') +
    (mins >= 1440 ? ' (+1 day)' : '')
  );
}
function screeningButton(f, s) {
  const b = document.createElement('button');
  b.disabled = true;
  b.className = 'screening';
  b.dataset.left = s.id;
  b.innerHTML = `<strong>${esc(hallClock(s.time))}<span>${esc(screeningEnd(f, s))}</span></strong>
    <span>${esc(C.hallNames[s.hall] || 'Cinema')}</span><small>${esc(s.version)}</small>
    <small class="fare"></small><small class="availability">Checking seats…</small>`;
  let busy = false,
    retry = false;
  b.check = async () => {
    if (busy || !b.isConnected) return;
    busy = true;
    const r = await api('/api/taken?show=' + encodeURIComponent(s.id));
    busy = false;
    if (!b.isConnected) return;
    const state = screeningState(s, r);
    retry = !!r.error;
    b.disabled = state.disabled && !retry;
    b.dataset.level = state.level;
    b.querySelector('.availability').textContent = retry ? 'Check failed · Retry' : state.label;
    b.querySelector('.fare').textContent = state.price;
    if (!state.disabled && r.deadline && !b.querySelector('.co-close')) watchSales(b, r.deadline);
  };
  b.onclick = () => (retry ? b.check() : pick(f.id, s.id));
  return b;
}
// Only poll the cards near the viewport, even on a busy day.
function observeScreenings(root) {
  const visible = new Set();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) {
          visible.add(target);
          target.check();
        } else visible.delete(target);
      }
    },
    { rootMargin: '240px' },
  );
  const timer = setInterval(() => {
    if (!root.isConnected) {
      clearInterval(timer);
      observer.disconnect();
      return;
    }
    if (!document.hidden) for (const b of visible) b.check();
  }, 30000);
  return () => {
    visible.clear();
    observer.disconnect();
    root.querySelectorAll('.screening').forEach((b) => observer.observe(b));
  };
}
function showtimePage() {
  nav('calendar');
  const scheduled = C.films.flatMap((f) => showsFor(f).map((s) => ({ s, f })));
  const days = [...new Set(scheduled.map(({ s }) => s.date))].sort();
  if (!days.length) {
    app.innerHTML = '<h1>Showtimes</h1><section class="quick no-shows glass"></section>';
    quickBook();
    return;
  }
  const selectors = [
    ['Movie', 'All movies', ({ f }) => f.title],
    ['Language', 'All languages', ({ s, f }) => s.audio || part(f, 1)],
    ['Format', 'All formats', ({ s }) => s.format],
    ['Hall', 'All halls', ({ s }) => C.hallNames[s.hall]],
    ['Time', 'Any time', ({ s }) => screeningPeriod(s)],
  ]
    .map(([name, all, get]) => ({
      name,
      all,
      get,
      values: [...new Set(scheduled.map(get).filter(Boolean))],
    }))
    .filter(({ values }) => values.length > 1);
  app.innerHTML = `<section class="programme">
   <div class="programme-title"><h1>Showtimes</h1><small>Colombo time</small></div>
   <div class="day-rail" role="group" aria-label="Screening dates">${days.map((day, i) => `<button data-day="${day}" aria-pressed="${i === 0}"><b>${esc(dayName(day).split(' ')[0])}</b><span>${esc(new Date(day + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}</span></button>`).join('')}</div>
   <div class="programme-filters">${selectors.map(({ name, all, values }) => `<select aria-label="${name}"><option value="">${all}</option>${values.map((v) => `<option>${esc(v)}</option>`).join('')}</select>`).join('')}<button hidden class="link">Clear filters</button></div>
   <div class="programme-summary"><strong role="status"></strong><small>Select a time to choose seats</small></div>
   <div class="programme-list"></div></section>`;
  const area = q('.programme-list'),
    observe = observeScreenings(area),
    reset = q('.programme-filters button');
  const fields = [...app.querySelectorAll('.programme-filters select')];
  let day = days[0];
  const clear = () => {
    fields.forEach((el) => (el.value = ''));
    render();
  };
  function render() {
    const show = scheduled.filter(
      (x) =>
        x.s.date === day && fields.every((el, i) => !el.value || el.value === selectors[i].get(x)),
    );
    reset.hidden = !fields.some((el) => el.value);
    q('.programme-summary strong').textContent =
      show.length + ' screening' + (show.length === 1 ? '' : 's');
    q('.programme-summary small').hidden = !show.length;
    area.replaceChildren();
    if (!show.length) {
      area.innerHTML =
        '<div class="empty glass"><p>No screenings match those filters on this date.</p><button>Show all for this day</button></div>';
      area.querySelector('button').onclick = clear;
    }
    const groups = new Map();
    for (const { s, f } of show.sort((a, b) =>
      calendarTime(a.s.time).localeCompare(calendarTime(b.s.time)),
    )) {
      if (!groups.has(f.id)) {
        const card = document.createElement('article');
        card.className = 'programme-film';
        card.innerHTML = `<a href="/movies/${encodeURIComponent(f.id)}"><img ${imageAttrs(f)}><span><b>${esc(f.title)}</b><small>${[part(f, 2), f.certificate].filter(Boolean).map(esc).join(' · ')}</small></span></a><div class="screening-grid"></div>`;
        area.append(card);
        groups.set(f.id, card.lastElementChild);
      }
      groups.get(f.id).append(screeningButton(f, s));
    }
    observe();
  }
  reset.onclick = clear;
  for (const field of fields) field.onchange = render;
  for (const b of app.querySelectorAll('[data-day]'))
    b.onclick = () => {
      day = b.dataset.day;
      for (const x of b.parentElement.children) x.setAttribute('aria-pressed', x === b);
      render();
    };
  render();
}
