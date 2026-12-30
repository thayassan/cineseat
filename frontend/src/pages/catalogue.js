const showsFor = (f) =>
  C.shows.filter(
    (s) =>
      (!s.film || s.film === f.id) &&
      C.halls[s.hall] &&
      s.date >= C.today() &&
      (!s.deadline || Date.parse(s.deadline) > Date.now()),
  );
const dateLabel = (date) =>
  date === C.today()
    ? 'Today'
    : new Date(date + 'T12:00:00').toLocaleDateString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
const showLabel = (s) => esc(dateLabel(s.date) + ' · ' + s.time);
const languages = () => [...new Set(C.films.map((f) => part(f, 1)).filter(Boolean))];
function metadata(f) {
  return `<div class="meta">${[
    part(f, 2),
    part(f, 1),
    f.runtime && !/not listed/i.test(f.runtime) ? f.runtime : '',
    part(f, 0),
    f.rating,
  ]
    .filter(Boolean)
    .map((x) => `<span>${esc(x)}</span>`)
    .join('')}</div>`;
}
const trailerButton = (f) =>
  f.trailer
    ? `<a class="button trailer" href="https://www.youtube.com/watch?v=${f.trailer}" target="_blank" rel="noopener noreferrer">${icon('play')}Watch trailer</a>`
    : '';
const savedLabel = (f) =>
  list.has(f.id) ? 'Remove ' + f.title + ' from My List' : 'Save ' + f.title + ' to My List';
const saveButton = (f, compact = false) =>
  `<button class="bookmark ${compact ? 'circle' : ''}" data-save="${esc(f.id)}" aria-pressed="${list.has(f.id)}" aria-label="${esc(savedLabel(f))}">${icon('list')}${compact ? '' : list.has(f.id) ? 'Saved' : 'My List'}</button>`;
function card(f) {
  const show = showsFor(f)[0];
  return `<article class="tile"><button class="card2" data-film="${esc(f.id)}"><span class="cover"><img ${imageAttrs(f)}></span><strong>${esc(f.title)}</strong><small>${[part(f, 1), part(f, 2), f.rating].filter(Boolean).map(esc).join(' · ')}</small>${show ? `<span class="next-time">${icon('ticket')}${showLabel(show)}</span>` : ''}</button>${saveButton(f, true)}</article>`;
}
function renderCards(el, items) {
  el.innerHTML =
    items.map(card).join('') || '<p class="empty">No matching films. Try another filter.</p>';
  el.querySelectorAll('.tile').forEach((c, i) => rise(c, Math.min(6, i) * 38));
}
app.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-film],[data-save]');
  if (!btn) return;
  if (btn.dataset.film) return film(btn.dataset.film);
  const f = C.films.find((x) => x.id === btn.dataset.save);
  if (!f) return;
  const added = !list.has(f.id);
  if (added) list.add(f.id);
  else list.delete(f.id);
  save();
  app.querySelectorAll('[data-save]').forEach((b) => {
    if (b.dataset.save !== f.id) return;
    b.setAttribute('aria-pressed', added);
    b.setAttribute('aria-label', savedLabel(f));
    if (!b.classList.contains('circle')) b.lastChild.textContent = added ? 'Saved' : 'My List';
    motion(
      b.querySelector('svg'),
      [{ transform: 'scale(.75)' }, { transform: 'scale(1.2)' }, { transform: 'scale(1)' }],
      230,
    );
  });
  notify(added ? 'Saved to My List' : 'Removed from My List');
  if (routePath() === '/my-list' && !added) {
    const tile = btn.closest('.tile');
    const done = () => {
      if (tile?.isConnected) raw.myList();
    };
    const anim = motion(tile, [{ opacity: 1 }, { opacity: 0, transform: 'scale(.94)' }], 180);
    if (anim) anim.onfinish = done;
    else done();
  }
});
function marketing() {
  return `<section class="extras" ${soon.length ? '' : 'hidden'}><div><h2>Coming soon</h2><div class="tiles upcoming">${soon.map(([title, date], i) => `<article><h3>${esc(title)}</h3><p>${esc(date)}</p><button data-remind="${i}" aria-pressed="${reminders.has(title)}">${icon('bell')}${reminders.has(title) ? 'Reminder saved' : 'Remind me'}</button></article>`).join('')}</div></div>
 </section>
 <footer><div><strong data-cinema>${esc(C.cinema || 'CineSeat')}</strong><p>Online cinema booking · Student demo</p></div><div class="row"><a href="/help">Help</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/refund-policy">Refund policy</a><a href="/admin/login">Staff sign in</a></div><p class="tmdb-credit"><img src="https://www.themoviedb.org/assets/2/v4/logos/var_1.svg" alt="TMDB" loading="lazy">This product uses the TMDB API but is not endorsed or certified by TMDB.</p></footer>`;
}
function quickBook() {
  const area = q('.quick');
  const films = C.films.filter((f) => showsFor(f).length);
  if (!films.length) {
    area.innerHTML = `<div class="quick-title">${icon('calendar')}<div><strong>Showtimes</strong><small>No screenings scheduled yet</small></div></div><form><label class="quick-search">${icon('search')}<input type="search" aria-label="Search catalogue" placeholder="Search for a movie"></label><button class="play">Browse movies ${icon('arrow')}</button></form>`;
    area.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const t = area.querySelector('input').value;
      movies();
      q('#find').value = t;
      filter();
    };
    return;
  }
  bookingPicker(area, films);
}
function featuredFilms() {
  const chosen = (C.banners || [])
    .filter((b) => !b.ends || b.ends >= C.today())
    .map((b) => {
      const f = C.films.find((x) => x.id === b.film);
      return f && { ...f, banner: b };
    })
    .filter(Boolean);
  const scheduled = C.films.filter((f) => showsFor(f).length);
  const pool =
    C.bannerMode === 'Manual'
      ? chosen
      : C.bannerMode === 'Automatic'
        ? scheduled
        : [...chosen, ...scheduled.filter((f) => !chosen.some((x) => x.id === f.id))];
  if (C.bannerMode === 'Smart' && pool.length < 2)
    pool.push(
      ...C.films.filter(
        (f) =>
          !pool.some((x) => x.id === f.id) &&
          f.image !== f.fallback &&
          !C.banners.some((b) => b.film === f.id),
      ),
    );
  return (pool.length ? pool : C.bannerMode === 'Manual' ? [] : C.films).slice(0, 10);
}
function featureMarkup(films) {
  return `<section class="spotlight" aria-label="Featured films" aria-roledescription="carousel">
 ${films.map(() => '<div class="scene"></div>').join('')}
 <div class="feature-inner"><div class="feature-copy"></div>
 <div class="feature-actions"></div>
 ${films.length > 1 ? `<div class="slide-picks">${films.map((f, i) => `<button data-slide="${i}" aria-label="Show ${esc(f.title)}"><img ${imageAttrs(f)}></button>`).join('')}</div>` : ''}
 <div class="transport" ${films.length === 1 ? 'hidden' : ''}><span class="number"></span><div class="track" aria-hidden="true">${films.map(() => '<i><b></b></i>').join('')}</div>
 <div class="transport-buttons glass"><button class="circle prev" aria-label="Previous film">${icon('left')}</button><button class="circle rotate"></button><button class="circle next" aria-label="Next film">${icon('right')}</button></div></div>
 <span class="sr announcement" aria-live="polite"></span></div></section>`;
}
raw.home = () => {
  nav('home');
  if (!C.films.length)
    return staticPage(
      'Now showing',
      '<p>No films available yet.</p><a href="/help">Booking help</a>',
    );
  const available = C.films.filter((f) => showsFor(f).length);
  const playing = available.length ? available : C.films;
  const preferred = new Set(
    C.films
      .filter((f) => list.has(f.id))
      .map((f) => part(f, 2))
      .filter(Boolean),
  );
  const picks = available.filter((f) => !list.has(f.id) && preferred.has(part(f, 2))).slice(0, 4);
  soon.splice(
    0,
    soon.length,
    ...C.films
      .filter(
        (f) =>
          /^\d{4}-\d{2}-\d{2}$/.test(f.released) && f.released > C.today() && !showsFor(f).length,
      )
      .map((f) => [f.title, dateLabel(f.released)]),
  );
  const films = featuredFilms(),
    trailers = C.films.filter((f) => f.trailer);
  app.innerHTML =
    (films.length ? featureMarkup(films) : '<h1>Find a screening</h1>') +
    `<section class="quick glass" aria-label="Quick booking"></section>
 <div class="head"><h2>${C.films.some((f) => showsFor(f).length) ? 'Now showing' : 'Movies'}</h2>
 <div class="pills" aria-label="Language filter">${['All', ...new Set(playing.map((f) => part(f, 1)).filter(Boolean))].map((l, i) => `<button aria-pressed="${i === 0}" class="${i === 0 ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
 <a href="/movies">View all ${icon('arrow')}</a></div><div class="cards" id="now"></div>
 ${picks.length ? `<h2>Based on My List</h2><div class="cards">${picks.map(card).join('')}</div>` : ''}
 ${trailers.length ? `<h2>Latest trailers</h2><div class="clips">${trailers.map((f) => `<a class="clip" href="https://www.youtube.com/watch?v=${f.trailer}" target="_blank" rel="noopener noreferrer">${artwork(f)}<span>${icon('play')}</span><strong>${esc(f.title)}</strong></a>`).join('')}</div>` : ''}` +
    marketing();
  if (films.length) rotateFeatures(q('.spotlight'), films);
  quickBook();
  nextShows(q('#now'));
  nextTicket(q('.quick'));
  const filters = app.querySelectorAll('.head .pills button');
  filters.forEach(
    (btn, i) =>
      (btn.onclick = () => {
        filters.forEach((x) => {
          x.classList.toggle('on', x === btn);
          x.setAttribute('aria-pressed', x === btn);
        });
        renderCards(
          q('#now'),
          playing.filter((f) => !i || part(f, 1) === btn.textContent),
        );
      }),
  );
  renderCards(q('#now'), playing);
  app.querySelectorAll('[data-remind]').forEach(
    (btn) =>
      (btn.onclick = () => {
        const title = soon[btn.dataset.remind][0];
        if (reminders.has(title)) reminders.delete(title);
        else reminders.add(title);
        btn.lastChild.textContent = reminders.has(title) ? 'Reminder saved' : 'Remind me';
        btn.setAttribute('aria-pressed', reminders.has(title));
        save();
        notify(
          reminders.has(title) ? 'Reminder added to notifications in this tab' : 'Reminder removed',
        );
      }),
  );
  scrollTo(0, 0);
};
let genre = '';
function filter() {
  const term = q('#find').value.trim().toLowerCase(),
    lang = q('#lang').value;
  const matches = C.films.filter(
    (f) =>
      f.title.toLowerCase().includes(term) &&
      (!lang || part(f, 1) === lang) &&
      (!genre || part(f, 2) === genre),
  );
  if (q('#sort').value) matches.sort((a, b) => a.title.localeCompare(b.title));
  renderCards(q('#grid'), matches);
  q('#count').textContent = matches.length + ' film' + (matches.length === 1 ? '' : 's');
}
raw.movies = () => {
  nav('movies');
  genre = '';
  app.innerHTML = `<div class="head"><h1>Movies</h1><button class="link" id="coming">Coming soon ${icon('arrow')}</button></div>
 <section class="browse glass"><label>Search<input id="find" type="search" placeholder="Film title" oninput="filter()"></label>
 <label>Language<select id="lang" onchange="filter()"><option value="">All languages</option>${languages()
   .map((l) => `<option>${esc(l)}</option>`)
   .join('')}</select></label>
 <label>Sort<select id="sort" onchange="filter()"><option value="">Featured</option><option value="az">Title A to Z</option></select></label>
 <button class="link" onclick="movies()">Clear filters</button></section>
 <div class="head"><div class="pills genres">${[...new Set(C.films.map((f) => part(f, 2)).filter(Boolean))].map((g) => `<button aria-pressed="false">${esc(g)}</button>`).join('')}</div><p id="count" role="status"></p></div><div class="cards" id="grid"></div>`;
  q('#coming').hidden = !C.films.some(
    (f) => /^\d{4}-\d{2}-\d{2}$/.test(f.released) && f.released > C.today() && !showsFor(f).length,
  );
  q('#coming').onclick = () => {
    home();
    q('.upcoming')?.scrollIntoView({ block: 'center' });
  };
  const buttons = app.querySelectorAll('.genres button');
  buttons.forEach(
    (b) =>
      (b.onclick = () => {
        genre = genre === b.textContent ? '' : b.textContent;
        buttons.forEach((x) => {
          x.classList.toggle('on', x.textContent === genre);
          x.setAttribute('aria-pressed', x.textContent === genre);
        });
        filter();
      }),
  );
  filter();
  scrollTo(0, 0);
};
raw.film = (id) => {
  const f = C.films.find((x) => x.id === id);
  if (!f) return staticPage('Film unavailable', '<a href="/movies">Browse films</a>');
  nav('movies');
  const cast = String(f.cast || '')
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean);
  const shows = showsFor(f);
  app.innerHTML = `<section class="detail">${artwork(f, {}, true)}<img ${imageAttrs(f)}><div><a href="/movies">${icon('left')} Movies</a><h1>${esc(f.title)}</h1>${metadata(f)}<p>${esc(f.about)}</p>
 ${f.director ? '<p>Directed by ' + esc(f.director) + '</p>' : ''}${f.certificate ? '<p>Age rating · ' + esc(f.certificate) + '</p>' : ''}
 ${f.released ? `<p>In cinemas · ${esc(f.released)}</p>` : ''}
 <div class="row">${f.score ? `<span class="score">${esc(String(f.score))}%</span>` : ''}${saveButton(f)}${trailerButton(f)}</div></div></section>
 <h2>Showtimes</h2><div class="pills dates"></div><div class="row times"></div>
 ${cast.length ? `<h2>Top cast</h2><div class="row">${cast.map((n) => `<span class="person">${esc(n)}</span>`).join('')}</div>` : ''}
 ${C.films.length > 1 ? '<h2>More movies</h2><div class="cards"></div>' : ''}`;
  if (q('.cards'))
    renderCards(
      q('.cards'),
      C.films.filter((x) => x.id !== id),
    );
  const times = q('.times'),
    dates = q('.dates');
  if (!shows.length) {
    dates.hidden = true;
    times.innerHTML = '<p>No upcoming screenings. Save the film to check back later.</p>';
  }
  for (const day of new Set(shows.map((s) => s.date))) {
    const btn = document.createElement('button');
    btn.textContent = dateLabel(day);
    dates.append(btn);
    btn.onclick = () => {
      for (const b of dates.children) {
        b.classList.toggle('on', b === btn);
        b.setAttribute('aria-pressed', b === btn);
      }
      times.replaceChildren();
      for (const s of shows.filter((s) => s.date === day)) {
        const b = document.createElement('button');
        b.dataset.left = s.id;
        const rates = ratesFor(s.id);
        const fares = C.seats(s.hall)
          .filter(({ type }) => type !== 'X')
          .flatMap(({ type }) => Object.values(rates[type === 'W' ? 'S' : type] || {}));
        const price = fares.length ? 'From LKR ' + Math.min(...fares).toLocaleString() : '';
        b.innerHTML = `<strong>${esc(s.time)} · ${esc(C.hallNames[s.hall] || 'Cinema')}</strong><small>${esc(s.version)}</small><small>${price}</small>`;
        b.onclick = () => pick(f.id, s.id);
        times.append(b);
        api('/api/taken?show=' + encodeURIComponent(s.id)).then((r) => {
          if (!b.isConnected || r.error) return;
          const left = C.seats(s.hall).length - r.taken.length;
          b.disabled = left <= 0 || r.open === false;
          if (r.open === false) {
            b.textContent = 'Sales closed';
            return;
          }
          if (r.deadline && left > 0) watchSales(b, r.deadline);
          b.querySelector('small').textContent = left > 0 ? left + ' seats · ' + price : 'Sold out';
        });
      }
    };
  }
  dates.firstChild?.click();
  scrollTo(0, 0);
};

function bookingPicker(area, films, full = false) {
  area.classList.add('picker');
  area.innerHTML = `<button class="open-picker">${icon('ticket')} Quick booking ${icon('right')}</button>
 <div class="choose-wrap"><div class="pick-heading"><strong>${full ? 'Showtimes' : 'Quick booking'}</strong><button class="close-picker">Close</button></div>
 <div class="pick-top"><label>Movie<select id="qfilm">${films.map((f, i) => `<option value="${i}">${esc(f.title)}</option>`).join('')}</select></label>
 <div class="pick-days" aria-label="Screening dates"></div></div>
 <div class="pick-times"></div><div class="pick-total"><span aria-live="polite"></span><button class="play" disabled>Find seats ${icon('arrow')}</button></div></div>`;
  const find = (s) => area.querySelector(s),
    movie = find('select'),
    days = find('.pick-days'),
    times = find('.pick-times'),
    submit = find('.play'),
    info = find('.pick-total span'),
    wrap = find('.choose-wrap');
  const mobile = matchMedia('(max-width:700px)');
  const sheet = document.createElement('dialog');
  sheet.className = 'glass quick-sheet';
  sheet.setAttribute('aria-label', 'Quick booking');
  area.append(sheet);
  const open = find('.open-picker');
  open.onclick = () => {
    sheet.append(wrap);
    sheet.showModal();
    refresh();
  };
  find('.close-picker').onclick = () => sheet.close();
  sheet.onclose = () => area.prepend(wrap);
  if (full) area.classList.add('full-picker');
  let date = '',
    selected = '',
    version = 0,
    loading = false;
  movie.selectedIndex = Math.max(
    0,
    films.findIndex((f) => f.id === featuredFilms()[0]?.id),
  );
  const film = () => films[movie.selectedIndex];
  function paint() {
    const rows = [...times.children],
      active = rows.find((x) => x.dataset.id === selected && !x.disabled);
    for (const x of rows) x.setAttribute('aria-pressed', x === active);
    submit.disabled = !active;
    info.textContent = active
      ? active.dataset.price
      : rows.some((x) => !x.disabled)
        ? 'Select another time'
        : 'Try another date or movie';
  }
  function drawTimes() {
    version++;
    const shows = showsFor(film()).filter((s) => s.date === date);
    times.innerHTML = shows
      .map(
        (s) =>
          `<button disabled data-id="${esc(s.id)}"><b>${esc(hallClock(s.time))} · ${esc(C.hallNames[s.hall])}</b><small>${esc(s.version)}</small><small>Checking seats…</small></button>`,
      )
      .join('');
    [...times.children].forEach((btn, i) => {
      btn.show = shows[i];
      btn.onclick = () => {
        selected = btn.dataset.id;
        paint();
      };
    });
    selected = '';
    submit.disabled = true;
    info.textContent = shows.length ? 'Checking availability…' : 'No screenings on sale';
    refresh();
  }
  function dates() {
    const list = [...new Set(showsFor(film()).map((s) => s.date))];
    if (!list.includes(date)) date = list[0];
    days.replaceChildren(
      ...list.map((d) => {
        const btn = document.createElement('button');
        btn.textContent = d === hallDay(C.today(), 1) ? 'Tomorrow' : dateLabel(d);
        btn.setAttribute('aria-pressed', d === date);
        btn.onclick = () => {
          date = d;
          for (const item of days.children) item.setAttribute('aria-pressed', item === btn);
          drawTimes();
        };
        return btn;
      }),
    );
    drawTimes();
  }
  async function refresh() {
    if (loading === version) return;
    const hasExpired = [...times.children].some(
      (btn) => Date.parse(btn.show.deadline) <= Date.now() || btn.show.date < C.today(),
    );
    if (hasExpired) {
      dates();
      return;
    }
    const token = (loading = version);
    const buttons = [...times.children];
    await Promise.all(
      buttons.map(async (btn) => {
        const s = btn.show,
          r = await api('/api/taken?show=' + encodeURIComponent(s.id));
        if (token !== version || !area.isConnected) return;
        const seats = C.seats(s.hall).filter((t) => !['X', 'E', '.'].includes(t.type));
        const occupied = new Set([...(r.taken || []), ...(r.held || []), ...(r.blocked || [])]);
        const free = seats.filter((t) => !occupied.has(t.id));
        const closed = r.open === false || Date.parse(r.deadline || s.deadline) <= Date.now();
        const low = free.length <= Math.max(3, seats.length * 0.1);
        const label = r.error
          ? 'Unavailable'
          : closed
            ? 'Sales closed'
            : !free.length
              ? 'Sold out'
              : low
                ? 'Almost full'
                : free.length <= seats.length * 0.3
                  ? 'Filling fast'
                  : 'Available';
        btn.disabled = !!r.error || closed || !free.length;
        btn.lastElementChild.textContent =
          label + (btn.disabled ? '' : ' · ' + free.length + ' left');
        btn.dataset.level = btn.disabled
          ? 'off'
          : low
            ? 'low'
            : label === 'Available'
              ? 'open'
              : 'busy';
        const prices = free
          .map((t) =>
            Number((s.fares || C.rates[s.hall] || C.prices)[t.type === 'W' ? 'S' : t.type]?.adult),
          )
          .filter(Number.isFinite);
        btn.dataset.price = prices.length
          ? 'Adults from ' + money(Math.min(...prices))
          : 'Choose tickets';
      }),
    );
    if (token !== version) return;
    loading = false;
    if (selected && buttons.find((b) => b.dataset.id === selected)?.disabled) {
      selected = null;
      info.textContent = 'This time is no longer available. Select another time.';
      submit.disabled = true;
      buttons.forEach((b) => b.setAttribute('aria-pressed', 'false'));
      return;
    }
    if (selected === '') selected = buttons.find((b) => !b.disabled)?.dataset.id || '';
    paint();
  }
  movie.onchange = () => {
    date = '';
    dates();
  };
  submit.onclick = () => {
    if (!submit.disabled && selected) {
      if (!showsFor(film()).some((s) => s.id === selected)) {
        dates();
        notify('Sales have closed. Choose another time.');
        return;
      }
      if (sheet.open) sheet.close();
      pick(film().id, selected);
    }
  };
  dates();
  const timer = setInterval(() => {
    if (!area.isConnected) return clearInterval(timer);
    if (!document.hidden && (full || !mobile.matches || sheet.open)) refresh();
  }, 15000);
}
function showtimePage() {
  nav('calendar');
  app.innerHTML =
    '<h1>Showtimes</h1><section class="quick glass"></section><h2>Next screenings</h2>';
  const scheduled = C.films.filter((f) => showsFor(f).length);
  if (scheduled.length) bookingPicker(q('.quick'), scheduled, true);
  else quickBook();
  nextShows(app);
}
function nextShows(parent) {
  const section = document.createElement('div');
  section.className = 'next-shows';
  for (const s of C.shows) {
    const f = C.films.find((f) => s.film === f.id && showsFor(f).includes(s));
    if (!f) continue;
    const btn = document.createElement('button');
    btn.innerHTML = `<img ${imageAttrs(f)}><span>${esc(f.title)}<small>${showLabel(s)} · ${esc(C.hallNames[s.hall])}</small><small>${esc(s.version)}</small></span>`;
    btn.onclick = () => pick(f.id, s.id);
    section.append(btn);
    if (section.children.length === 6) break;
  }
  if (!section.childElementCount && parent === app) parent.lastElementChild.remove();
  if (section.childElementCount) {
    if (parent === app) parent.append(section);
    else {
      const title = document.createElement('h2');
      title.textContent = 'Next screenings';
      parent.after(title, section);
    }
  }
}
