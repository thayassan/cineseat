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
  return `<section class="extras"><div><h2>Coming soon</h2><div class="tiles upcoming">${soon.map(([title, date], i) => `<article><h3>${esc(title)}</h3><p>${esc(date)}</p><button data-remind="${i}" aria-pressed="${reminders.has(title)}">${icon('bell')}${reminders.has(title) ? 'Reminder saved' : 'Remind me'}</button></article>`).join('')}</div></div>
 <div><h2>Offers</h2><p>Sample offers only. These do not apply at checkout.</p><div class="tiles">${offers.map(([title, copy]) => `<article><strong>${esc(title)}</strong><p>${esc(copy)}</p></article>`).join('')}</div></div></section>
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
  area.innerHTML = `<div class="quick-title">${icon('ticket')}<div><strong>Quick booking</strong><small data-cinema>${esc(C.cinema || 'CineSeat')}</small></div></div>
 <form><label>Movie<select id="qfilm">${films.map((f, i) => `<option value="${i}">${esc(f.title)}</option>`).join('')}</select></label><label>Date<select id="qdate"></select></label><label>Showtime<select id="qt"></select></label><button class="play">Find seats ${icon('arrow')}</button></form>`;
  const movie = q('#qfilm'),
    day = q('#qdate'),
    time = q('#qt');
  day.onchange = () => {
    time.replaceChildren(
      ...showsFor(films[movie.value])
        .filter((s) => s.date === day.value)
        .map(
          (s) =>
            new Option([s.time, C.hallNames[s.hall], s.version].filter(Boolean).join(' · '), s.id),
        ),
    );
  };
  movie.onchange = () => {
    day.replaceChildren(
      ...[...new Set(showsFor(films[movie.value]).map((s) => s.date))].map(
        (d) => new Option(dateLabel(d), d),
      ),
    );
    day.onchange();
  };
  movie.onchange();
  area.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    pick(films[movie.value].id, time.value);
  };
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
  return (chosen.length ? chosen : scheduled.length ? scheduled : C.films).slice(0, 10);
}
function featureMarkup(films) {
  return `<section class="spotlight" aria-label="Featured films" aria-roledescription="carousel">
 ${films.map(() => '<div class="scene"></div>').join('')}
 <div class="feature-inner"><div class="feature-copy"></div>
 <div class="feature-actions"></div>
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
  const films = featuredFilms(),
    trailers = C.films.filter((f) => f.trailer);
  app.innerHTML =
    featureMarkup(films) +
    `<section class="quick glass" aria-label="Quick booking"></section>
 <div class="head"><h2>${C.films.some((f) => showsFor(f).length) ? 'Now showing' : 'Movies'}</h2>
 <div class="pills" aria-label="Language filter">${['All', ...languages()].map((l, i) => `<button aria-pressed="${i === 0}" class="${i === 0 ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
 <a href="/movies">View all ${icon('arrow')}</a></div><div class="cards" id="now"></div>
 ${trailers.length ? `<h2>Latest trailers</h2><div class="clips">${trailers.map((f) => `<a class="clip" href="https://www.youtube.com/watch?v=${f.trailer}" target="_blank" rel="noopener noreferrer">${artwork(f)}<span>${icon('play')}</span><strong>${esc(f.title)}</strong></a>`).join('')}</div>` : ''}` +
    marketing();
  rotateFeatures(q('.spotlight'), films);
  quickBook();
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
          C.films.filter((f) => !i || part(f, 1) === btn.textContent),
        );
      }),
  );
  renderCards(q('#now'), C.films);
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
