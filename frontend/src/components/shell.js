const symbols = {
  home: 'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',
  movies: 'M3 4h18v16H3zM8 4v16m8-16v16M3 9h5m8 0h5M3 15h5m8 0h5',
  list: 'M5 3h14v18l-7-4-7 4Z',
  account: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  bell: 'M4 17h16l-2-4V9A6 6 0 0 0 6 9v4ZM10 20q2 3 4 0M12 2v1',
  close: 'M5 5l14 14M19 5 5 19',
  check: 'M4 12l5 5L20 6',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  arrow: 'M3 12h17m-6-6 6 6-6 6',
  pause: 'M9 5v14m6-14v14',
  play: 'M7 4v16l13-8Z',
  ticket: 'M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4ZM15 5v2m0 4v2m0 4v2',
  calendar: 'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  menu: 'M3 5h18M3 12h18M3 19h18',
  refresh: 'M21 12a9 9 0 1 1-3-7l2 2M20 2v5h-5',
  chart: 'M4 20V9m8 11V4m8 16v-7',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  exit: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 5 2l-2 2v1m0 3v.1',
  settings: 'M3 6h5m4 0h9M3 18h10m4 0h4M8 3v6m8 6v6M3 12h18',
  image: 'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M15 8h1',
  shield: 'M12 2l8 4v6q0 6-8 10-8-4-8-10V6ZM8 12l3 3 5-6',
  export: 'M12 2v13m-5-5 5 5 5-5M3 16v5h18v-5',
};
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${symbols[name] || symbols.grid}"/></svg>`;
const mast = document.getElementById('mast');
mast.innerHTML = `<div class="topline">
<a href="/" class="logo"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M2 5Q2 3 5 3H23Q26 3 26 6V10A4 4 0 0 0 26 18V22Q26 25 23 25H5Q2 25 2 22V18A4 4 0 0 0 2 10ZM11 8V20L20 14Z" fill-rule="evenodd"/></svg><span>CineSeat</span></a>
<nav aria-label="Cinema">${[
  ['home', 'Home'],
  ['movies', 'Movies'],
  ['calendar', 'Showtimes'],
  ['list', 'My List'],
  ['ticket', 'Tickets'],
  ['account', 'Account'],
]
  .map(
    ([id, label]) =>
      `<button data-n="${id}" onclick="openSection('${id}')">${icon(id)}${label}</button>`,
  )
  .join('')}</nav>
<div class="tools"><button class="circle" aria-label="Search films" id="open-search">${icon('search')}</button><button class="circle" aria-label="Notifications" id="open-news">${icon('bell')}</button>
<button class="profile-link" data-n="account" onclick="accountMenu()" aria-haspopup="dialog">${icon('account')}Account</button></div></div>
<dialog class="popover" aria-labelledby="pop-title"><button class="circle" aria-label="Close" onclick="this.closest('dialog').close()">${icon('close')}</button><div id="pop-content"></div></dialog>`;
async function openSection(id) {
  if (id === 'calendar') return location.assign(cinemaPath('/showtimes'));
  if (id === 'ticket') return location.assign(cinemaPath('/account#my-bookings'));
  if (id === 'account') return accountMenu();
  const from = location.pathname;
  try {
    await catalogReady;
  } catch {
    return notify('Catalogue unavailable. Please reload.');
  }
  if (from === location.pathname) ({ list: myList, home, movies })[id]();
}
function nav(n) {
  mast.querySelectorAll('[data-n]').forEach((el) => {
    const on = el.dataset.n === n;
    el.classList.toggle('on', on);
    if (on) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  mast.querySelector('dialog').close();
}
let toastTimer;
function notify(message) {
  const t = document.getElementById('feedback');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
const pop = mast.querySelector('dialog'),
  bodyPop = document.getElementById('pop-content');
pop.onclick = (e) => {
  const r = pop.getBoundingClientRect();
  if (
    e.target === pop &&
    (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
  )
    pop.close();
};
document.getElementById('open-search').onclick = async () => {
  bodyPop.innerHTML = `<h2 id="pop-title">Search films</h2><form><input type="search" autofocus aria-label="Film title" placeholder="Film title"><button class="play">Search</button></form><div class="suggestions"></div>`;
  const input = bodyPop.querySelector('input'),
    results = bodyPop.querySelector('.suggestions');
  pop.showModal();
  input.focus();
  bodyPop.querySelector('form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await catalogReady;
    } catch {
      return (results.textContent = 'Catalogue unavailable.');
    }
    if (!pop.open || !input.isConnected) return;
    movies(true);
    q('#find').value = input.value;
    filter();
  };
  try {
    await catalogReady;
  } catch {
    return (results.textContent = 'Catalogue unavailable.');
  }
  input.oninput = () => {
    results.innerHTML =
      C.films
        .filter((f) => f.title.toLowerCase().includes(input.value.trim().toLowerCase()))
        .slice(0, 5)
        .map(
          (f) =>
            `<a href="/movies/${encodeURIComponent(f.id)}"><img ${imageAttrs(f)}>${esc(f.title)}${icon('right')}</a>`,
        )
        .join('') || '<p>No matching films.</p>';
  };
  input.oninput();
};
document.getElementById('open-news').onclick = async () => {
  bodyPop.innerHTML = '<h2 id="pop-title">Notifications</h2><div class="updates">Loading…</div>';
  const target = bodyPop.querySelector('.updates');
  pop.showModal();
  try {
    await catalogReady;
  } catch {
    return (target.textContent = 'Programme unavailable.');
  }
  const notices = C.films
    .filter((f) => list.has(f.id) && showsFor(f).length)
    .map(
      (f) =>
        `<p><a href="/movies/${encodeURIComponent(f.id)}">${esc(f.title)}</a> · ${showLabel(showsFor(f)[0])}</p>`,
    );
  for (const title of reminders)
    notices.push(`<p>${esc(title)} · ${esc(soon.find((s) => s[0] === title)?.[1])}</p>`);
  target.innerHTML =
    notices.join('') || '<p>No updates yet. Save films to see upcoming showtimes here.</p>';
};
addEventListener('scroll', () => mast.classList.toggle('solid', scrollY > 35), { passive: true });
