// The schedule and ticket panels share hall revisions, local time and seat labels.
staffPages['/admin/shows'] = (root, data, access, reload) => {
  const find = (s) => root.querySelector(s),
    btn = hallButton;
  const { today, films, halls } = data;
  let items = data.items,
    visible = [],
    busy = false,
    viewId = 0,
    drag = null;
  const hall = (id) => halls.find((h) => h.id === id);
  const family = (id) => hallFamily(hall(id));
  const rooms = halls.filter(
    (h, i) => h.active && halls.findIndex((x) => hallFamily(x) === hallFamily(h)) === i,
  );
  const roomAt = (id, d) =>
    halls.find(
      (h) => hallFamily(h) === family(id) && h.active && (!h.effective || h.effective <= d),
    );
  const poster = (s) => {
    const url = films.find((f) => f.id === s.film_id)?.poster;
    return url && /^https:|^\//.test(url) ? `<img loading="lazy" src="${esc(url)}" alt="">` : '';
  };
  const start = (s) =>
    Date.parse(s.starts_at || s.show_date + 'T' + hallClock(s.time_label) + ':00+05:30');
  const future = (s) => !s.cancelled && s.active && start(s) > Date.now();
  const state = (s) =>
    s.cancelled
      ? 'Cancelled'
      : Date.now() >= start(s) + hallDuration(s) * 60000
        ? 'Completed'
        : start(s) <= Date.now()
          ? 'Showing'
          : s.paused
            ? 'Paused'
            : !s.selling
              ? 'Closed'
              : s.sold >= s.capacity
                ? 'Sold out'
                : s.sold >= 0.8 * s.capacity
                  ? 'Nearly full'
                  : 'On sale';
  const context = new URLSearchParams(location.search);
  const draftKey = 'cineseat:plan:' + access.organization_id + ':' + access.user_id;
  const options = rooms.map((h) => [h.id, h.name]);
  root.innerHTML = `<div class="hs sp"><div class="hs-line"><div><b>Programme</b><small><time class="now-clock"></time> Colombo time · updates every 15 seconds</small></div><div class="hs-actions">${btn('rules', 'Booking rules')}${btn('draft', 'Resume draft', localStorage.getItem(draftKey) ? '' : 'hidden')}${btn('new', '＋ Schedule movies', 'class="play"')}</div></div>
<div class="sp-stats"></div><div class="sp-fields">
${field('search', 'Search', '', 'type="search" placeholder="Film or hall"')}
${selectField('room', 'Hall', [['*', 'All halls'], ...options])}
${selectField('language', 'Audio', ['All languages', ...new Set(items.map((s) => s.audio).filter(Boolean))])}
${selectField('status', 'Status', ['All statuses', 'On sale', 'Nearly full', 'Sold out', 'Paused', 'Closed', 'Showing', 'Completed', 'Cancelled'])}</div>
<div class="hs-line sp-tools">${btn('reset', 'Reset filters')}<div class="hs-actions">${btn('prev', '‹', 'aria-label="Previous date"')}<input aria-label="Programme date" name="day" type="date" min="${hallDay(today, -30)}" value="${today}">${btn('next', '›', 'aria-label="Next date"')}${btn('today', 'Today')}${btn('tomorrow', 'Tomorrow')}</div>
<div class="hs-actions"><select name="range" aria-label="Calendar range"><option>Day</option><option>Week</option><option>Month</option><option>Upcoming</option></select><select name="view" aria-label="Display"><option>Calendar</option><option>Grid</option><option>List</option></select></div></div>
<p class="sp-msg" role="status"></p><div class="sp-board"></div>
<div class="hs-actions">${btn('copyweek', 'Copy previous week')}${btn('export', 'Export CSV')}${btn('print', 'Print / PDF')}</div>
<dialog aria-labelledby="sp-title"></dialog></div>`;
  const dialog = find('dialog'),
    board = find('.sp-board'),
    msg = find('.sp-msg');
  const preferences = 'programme:' + access.organization_id + ':' + access.user_id;
  const fields = [
    ...root.querySelectorAll('.sp-fields input,.sp-fields select,.sp-tools input,.sp-tools select'),
  ];
  const segments = [];
  for (const select of root.querySelectorAll('.sp-tools select')) {
    const group = document.createElement('div');
    group.className = 'segments';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', select.getAttribute('aria-label'));
    for (const option of select.options) {
      const button = document.createElement('button');
      button.textContent = option.text;
      button.onclick = () => {
        select.value = option.value;
        render();
      };
      group.append(button);
    }
    select.after(group);
    select.hidden = true;
    segments.push(() =>
      [...group.children].forEach((b, i) =>
        b.setAttribute('aria-pressed', i === select.selectedIndex),
      ),
    );
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem(preferences));
    if (saved?.today === today)
      for (const input of fields) {
        if (
          input.name in saved &&
          (!input.options || [...input.options].some((o) => o.value === saved[input.name]))
        )
          input.value = saved[input.name];
      }
  } catch {}
  const val = (k) => find('[name="' + k + '"]').value;
  const day = () => val('day') || today;
  const days = () => (val('range') === 'Week' ? 7 : 1);
  const change = (d) => {
    find('[name=day]').value = d < hallDay(today, -30) ? hallDay(today, -30) : d;
    render();
  };
  const localClock = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Colombo',
  });
  function openings(room, date) {
    // Check all hall revisions, including screenings hidden by current filters.
    const dayStart = Date.parse(date + 'T00:00:00+05:30'),
      limit = dayStart + 86400000;
    let cursor = Math.max(dayStart, Math.ceil(Date.now() / 60000) * 60000);
    const gaps = [];
    for (const s of items
      .filter((s) => s.active && !s.cancelled && family(s.hall_id) === hallFamily(room))
      .sort((a, b) => start(a) - start(b))) {
      const begin = start(s),
        end = begin + hallDuration(s) * 60000;
      if (end <= cursor || begin >= limit) continue;
      if (begin - cursor >= 3600000 && cursor > dayStart)
        gaps.push(localClock.format(cursor) + '–' + localClock.format(begin));
      cursor = Math.max(cursor, end);
    }
    return gaps.length ? '<small>Open gaps · ' + gaps.join(' · ') + '</small>' : '';
  }
  function render() {
    find('.now-clock').textContent = localClock.format(new Date());
    segments.forEach((fn) => fn());
    try {
      sessionStorage.setItem(
        preferences,
        JSON.stringify({ today, ...Object.fromEntries(fields.map((f) => [f.name, f.value])) }),
      );
    } catch {}
    const d = day(),
      range = val('range'),
      mode = val('view'),
      match = val('search').trim().toLowerCase();
    const onDate = (s) =>
      range === 'Upcoming'
        ? s.show_date >= d
        : range === 'Month'
          ? s.show_date.slice(0, 7) === d.slice(0, 7)
          : s.show_date >= d && s.show_date < hallDay(d, days());
    visible = items
      .filter(
        (s) =>
          onDate(s) &&
          (val('room') === '*' || family(s.hall_id) === family(val('room'))) &&
          (!match || (s.film + ' ' + s.hall).toLowerCase().includes(match)) &&
          (val('language') === 'All languages' || s.audio === val('language')) &&
          (val('status') === 'All statuses' || state(s) === val('status')),
      )
      .sort((a, b) => start(a) - start(b));
    const active = visible.filter((s) => !s.cancelled);
    const total = (k) => active.reduce((n, s) => n + s[k], 0);
    find('.sp-stats').innerHTML = metrics([
      ['Shows', active.length],
      ['Tickets', total('sold')],
      [
        'Occupancy',
        total('capacity') ? Math.round((100 * total('sold')) / total('capacity')) + '%' : '—',
      ],
      ['Booking value', money(total('value'))],
    ]);
    const card = (s) =>
      `<button class="sp-card" data-id="${esc(s.id)}" draggable="${future(s) && !s.history}" data-state="${state(s)}">${poster(s)}<span><b>${esc(hallClock(s.time_label))} – ${s.ends_at ? hallTime(hallMinutes(s.time_label) + hallDuration(s)) : '?'}</b><strong>${esc(s.film)}</strong><small>${esc([s.hall, s.audio, s.format].filter(Boolean).join(' · '))}</small><small>${esc(s.show_date)} · ${s.sold}/${s.capacity} sold</small><progress aria-label="Occupancy" max="${Number(s.capacity) || 1}" value="${Number(s.sold) || 0}"></progress><em>${state(s)}</em>${future(s) && s.selling && s.capacity && s.sold / s.capacity < 0.2 && start(s) - Date.now() < 86400000 ? '<small>Below 20% · next 24h</small>' : ''}</span></button>`;
    if (mode !== 'Calendar') {
      board.innerHTML = `<div class="sp-${mode}">${visible.map(card).join('') || notice('No matching shows.')}</div>`;
      return;
    }
    const dates =
      range === 'Day' || range === 'Week'
        ? Array.from({ length: days() }, (_, i) => hallDay(d, i))
        : [...new Set(visible.map((s) => s.show_date))];
    board.innerHTML =
      dates
        .map(
          (date) =>
            `<section><h3>${new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })}</h3>${rooms
              .filter((h) => val('room') === '*' || val('room') === h.id)
              .map((h) => {
                const group = visible.filter(
                  (s) => s.show_date === date && family(s.hall_id) === hallFamily(h),
                );
                return `<div class="sp-lane" data-room="${esc(h.id)}" data-date="${date}"><div><strong>${esc(h.name)}</strong><small>${group.length} shown</small>${date >= today ? openings(h, date) : ''}</div><div class="sp-Grid">${group.map(card).join('')}${date >= today ? btn('slot', '＋ Add show', 'class="sp-slot"') : ''}</div></div>`;
              })
              .join('')}</section>`,
        )
        .join('') || notice('No matching shows.');
  }
  function modal(title, body) {
    viewId++;
    dialog.canLeave = null;
    dialog.innerHTML = `<div class="hs-header"><h3 id="sp-title">${esc(title)}</h3>${btn('close', 'Close')}</div><div class="sp-body">${body}</div><p class="hs-error" role="status"></p>`;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    return dialog.querySelector('.sp-body');
  }
  function error(t) {
    (dialog.open ? dialog.querySelector('.hs-error') : msg).textContent = t;
  }
  dialog.onclose = () => {
    if (!dialog.open) {
      dialog.replaceChildren();
      pollMap = null;
    }
  };
  dialog.oncancel = (e) => {
    if (busy || dialog.canLeave?.() === false) e.preventDefault();
  };
  async function refresh() {
    const r = await adminApi('shows');
    if (!root.isConnected) return;
    if (!r.items) {
      error(r.error || 'Refresh the programme.');
      return;
    }
    items = r.items;
    halls.splice(0, halls.length, ...r.halls);
    films.splice(0, films.length, ...r.films);
    if ((!board.contains(document.activeElement) && !drag) || busy) render();
  }
  async function save(args, date, back) {
    if (busy) return;
    busy = true;
    dialog.inert = true;
    try {
      const r = await adminApi('shows', args);
      if (r.error || r.step) return error(r.error || 'Sign in again.');
      await refresh();
      if (date) change(date);
      if (back && items.some((x) => x.id === back)) manage(items.find((x) => x.id === back));
      else {
        dialog.close();
        msg.textContent = 'Changes saved.';
      }
      return true;
    } finally {
      busy = false;
      dialog.inert = false;
    }
  }
  const version = (s) => ({ id: s.id, version: s.version });
  const cutoffs = (s) =>
    s.sale_close && s.sale_close === s.starts_at
      ? { onlineMinutes: 0, counterMinutes: 0 }
      : { onlineMinutes: s.online_minutes ?? 10, counterMinutes: s.counter_minutes ?? 15 };
  const cutoffFields = (r) =>
    `<p>Minutes after showtime. Enter 0 to close at the start or a negative number to close earlier.</p><div class="sp-fields">${hallNumber('onlineMinutes', 'Online (min)', r.onlineMinutes ?? 10, -120, 120)}${hallNumber('counterMinutes', 'Counter (min)', r.counterMinutes ?? 15, -120, 120)}</div>`;
  const slotOf = (s) => ({
    ...cutoffs(s),
    film: s.film_id,
    hall: rooms.find((h) => hallFamily(h) === family(s.hall_id))?.id,
    date: s.show_date,
    time: hallClock(s.time_label),
    duration: hallDuration(s),
    format: s.format || '2D',
    audio: s.audio || '',
    subtitles: s.subtitles || '',
    fares: s.fares,
  });
  board.ondragstart = (e) => {
    drag = e.target.closest('[data-id]')?.dataset.id;
    if (drag) e.dataTransfer.setData('text/plain', drag);
  };
  board.ondragend = () => (drag = null);
  board.ondragover = (e) => {
    if (drag && e.target.closest('.sp-lane')) e.preventDefault();
  };
  board.ondrop = (e) => {
    e.preventDefault();
    const lane = e.target.closest('.sp-lane'),
      s = items.find((x) => x.id === drag);
    drag = null;
    if (lane && s && future(s) && !s.history)
      planner([{ ...slotOf(s), hall: lane.dataset.room, date: lane.dataset.date }], s);
  };
  root
    .querySelectorAll('.sp-fields input,.sp-fields select,.sp-tools input,.sp-tools select')
    .forEach(
      (el) =>
        (el.oninput = () => {
          if (val('day')) render();
        }),
    );
  find('.sp').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || busy) return;
    if (b.dataset.do === 'close') {
      if (dialog.canLeave?.() === false) return;
      dialog.close();
      return;
    }
    if (dialog.contains(b)) return;
    const a = b.dataset.do,
      lane = b.closest('.sp-lane');
    if (a === 'reset') {
      for (const input of fields)
        if (input.options) input.selectedIndex = 0;
        else input.value = input.defaultValue;
      return render();
    }
    if (b.dataset.id) return manage(items.find((x) => x.id === b.dataset.id));
    if (a === 'rules') return bookingRules();
    if (a === 'new' || a === 'slot')
      planner([{ hall: lane?.dataset.room || val('room'), date: lane?.dataset.date || day() }]);
    if (a === 'prev' || a === 'next') {
      const sign = a === 'next' ? 1 : -1;
      if (val('range') === 'Month') {
        const d = new Date(day().slice(0, 7) + '-01');
        d.setUTCMonth(d.getUTCMonth() + sign);
        change(d.toISOString().slice(0, 10));
      } else change(hallDay(day(), sign * days()));
    }
    if (a === 'today' || a === 'tomorrow') change(hallDay(today, a === 'today' ? 0 : 1));
    if (a === 'copyweek') {
      const rows = items
        .filter((s) => !s.cancelled && s.show_date >= hallDay(day(), -7) && s.show_date < day())
        .map((s) => ({ ...slotOf(s), date: hallDay(s.show_date, 7) }));
      if (rows.length && rows.length <= 120) planner(rows);
      else error('Choose a week with 1–120 previous screenings.');
    }
    if (a === 'draft') {
      const saved = JSON.parse(localStorage.getItem(draftKey));
      if (
        saved.some(
          (r) => !films.some((f) => f.id === r.film) || !rooms.some((h) => h.id === r.hall),
        )
      )
        return error('A draft movie or hall is no longer available. Create a new schedule.');
      planner(saved, null, true);
    }
    if (a === 'print') window.print();
    if (a === 'export') {
      const csv = [
        ['Date', 'Time', 'Movie', 'Hall', 'Status', 'Tickets', 'Value LKR'],
        ...visible.map((s) => [
          s.show_date,
          s.time_label,
          s.film,
          s.hall,
          state(s),
          s.sold,
          s.value,
        ]),
      ]
        .map((row) =>
          row
            .map(
              (v) =>
                '"' +
                String(v)
                  .replace(/^([\s]*[=+@-])/, "'$1")
                  .replaceAll('"', '""') +
                '"',
            )
            .join(','),
        )
        .join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })),
        link = document.createElement('a');
      link.download = 'cineseat-' + day() + '.csv';
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
  };
  render();
  if (context.get('film') || context.get('hall'))
    planner([{ film: context.get('film'), hall: context.get('hall'), date: today }]);
  let pollMap;
  const timer = setInterval(() => {
    if (!root.isConnected) return clearInterval(timer);
    if (!document.hidden && !busy) {
      if (!dialog.open) refresh();
      else if (pollMap?.id === viewId) pollMap.run();
    }
  }, 15000);

  function planner(rows, editing, resuming = false) {
    if (!films.length || !rooms.length) return error('Publish a film and open a hall first.');
    const titles = ['Movie & hall', 'Showtimes', 'Pricing', 'Review'];
    const pane = modal(
      editing ? 'Edit screening' : 'Schedule movies',
      `<form class="sw" novalidate>
<div class="sw-nav">${titles.map((t, i) => btn('step', `<b>${i + 1}</b> ${t}`, `data-index="${i}"`)).join('')}</div>
<div class="hs-line"><small class="sw-clock"></small><small>* Required</small></div>
<div class="sw-problems" role="status" hidden></div>
${editing?.series ? `<section data-part="0">${selectField('scope', 'Apply changes to', ['This screening', 'This and following', 'All eligible dates'])}<small>Series changes apply to unbooked future dates for this film, hall and start time.</small></section>` : ''}
<div class="sp-rows"></div>${editing ? '' : btn('add', '＋ Add another movie or hall', 'data-part="0"')}
<div class="sp-review" data-part="3"></div>
<div class="hs-bottom"><div class="hs-actions">${editing ? '' : btn('keep', 'Save draft')}${btn('back', 'Back')}</div>
<div class="hs-actions">${btn('review', 'Review schedule')}<button type="submit" class="play">Continue</button></div></div>
</form>`,
    );
    const form = pane.querySelector('form'),
      list = form.querySelector('.sp-rows'),
      summary = form.querySelector('.sw-problems'),
      review = form.querySelector('.sp-review'),
      submit = form.querySelector('[type=submit]');
    const elements = () => [...list.children],
      get = (el, k) => el.querySelector('[name="' + k + '"]'),
      action = (k) => form.querySelector('[data-do="' + k + '"]');
    const local = (t) => (t ? new Date(Date.parse(t) + 19800000).toISOString().slice(0, 16) : '');
    const stamp = (d, t) => Date.parse(d + 'T' + t + ':00+05:30');
    const clock = (t) => {
      const [h, m] = t.split(':');
      return (+h % 12 || 12) + ':' + m + (+h >= 12 ? ' PM' : ' AM');
    };
    const when = (n) => clock(hallTime(n)) + (n >= 1440 ? ' (+1 day)' : '');
    const movie = (id) => ({
      ...C.films.find((f) => f.id === id),
      ...films.find((f) => f.id === id),
    });
    const language = (f) => part(f, 1).trim();
    const langs = [
      ...new Set(
        [
          'English',
          'Tamil',
          'Sinhala',
          'Hindi',
          'Telugu',
          'Malayalam',
          'Kannada',
          'French',
          'Korean',
          'Japanese',
          'Mandarin',
          'Spanish',
          ...C.films.map(language),
        ].filter(Boolean),
      ),
    ];
    const audioOptions = langs.map((x) => `<option value="${esc(x)}"></option>`).join('');
    form.insertAdjacentHTML(
      'beforeend',
      `<datalist id="sw-lang">${audioOptions}</datalist><datalist id="sw-sub"><option value="No subtitles"></option>${audioOptions}</datalist>`,
    );
    let step = 0,
      pending,
      dirty = false,
      checking = false,
      serial = 0,
      issues = [],
      draftWritten = resuming;
    const updateClock = () => {
      form.querySelector('.sw-clock').textContent =
        'Colombo · ' + C.today() + ' · ' + clock(local(new Date().toISOString()).slice(11));
    };
    updateClock();
    const tick = setInterval(() => {
      if (!pane.isConnected || !dialog.open) return clearInterval(tick);
      updateClock();
      if (step === 1) preview();
    }, 30000);
    dialog.canLeave = () =>
      !dirty ||
      confirm(
        editing
          ? 'Discard unsaved changes?'
          : 'Close this schedule? Your draft stays on this device.',
      );
    function show(i) {
      step = i;
      form.querySelectorAll('[data-part]').forEach((x) => (x.hidden = +x.dataset.part !== i));
      list.hidden = i === 3;
      form
        .querySelectorAll('[data-do=step]')
        .forEach((b, j) => b.setAttribute('aria-current', j === i ? 'step' : 'false'));
      action('back').hidden = i === 0;
      action('review').hidden = i >= 2;
      submit.textContent =
        i < 2
          ? 'Continue'
          : i === 2
            ? 'Review schedule'
            : editing
              ? 'Save changes'
              : pending.length === 1
                ? 'Schedule show'
                : 'Publish ' + pending.length + ' shows';
      dialog.scrollTop = 0;
      if (i === 1) preview();
    }
    function values() {
      return elements().map((el) => {
        const v = Object.fromEntries(
          [...el.querySelectorAll('input,select')].map((x) => [x.name, x.value]),
        );
        return {
          ...v,
          paused: !!get(el, 'paused')?.checked,
          skip: !!get(el, 'skip')?.checked,
          fares: hallRates(v),
          times: [...el.querySelectorAll('[name=time]')].map((x) => x.value),
          days: [...el.querySelectorAll('[name=weekday]:checked')].map((x) => +x.value),
        };
      });
    }
    function draft() {
      if (editing) return;
      try {
        localStorage.setItem(draftKey, JSON.stringify(values()));
        find('[data-do=draft]').hidden = false;
        draftWritten = true;
        action('keep').textContent = 'Draft saved';
      } catch {
        action('keep').textContent = 'Save draft';
        error('Device storage unavailable. Keep this window open.');
      }
    }
    const minutes = (v) => +v.minutes + +v.trailers + +v.interval + +v.clean;
    const timesOf = (el) => [...el.querySelectorAll('[name=time]')];
    const dates = (v) => {
      if (!v.date || (!editing && !v.end) || (v.end && v.end > hallDay(v.date, 365))) return [];
      const skip = (v.exclude || '').split(',').map((x) => x.trim()),
        out = [];
      for (let d = v.date; d <= (v.end || v.date); d = hallDay(d, 1)) {
        if (editing || (v.days.includes(new Date(d).getUTCDay()) && !skip.includes(d))) out.push(d);
      }
      return out;
    };
    const events = () =>
      items
        .filter((x) => x.active && !x.cancelled && x.id !== editing?.id)
        .map((x) => ({
          family: family(x.hall_id),
          from: start(x),
          to: start(x) + hallDuration(x) * 60000,
          title: x.film,
        }));
    const supports = (room, fmt) =>
      room && (!room.specs?.formats || room.specs.formats.includes(fmt));
    function suggest(v, days, all, field, base) {
      if (
        !days.length ||
        !v.hall ||
        !minutes(v) ||
        days.some((d) => !supports(roomAt(v.hall, d), v.format))
      )
        return '';
      const relevant = all.filter((x) => x.family === family(v.hall) && x.field !== field);
      let min = base;
      if (days[0] === C.today())
        min = Math.max(
          min,
          Math.ceil(((Date.now() - stamp(days[0], '00:00')) / 60000 + 1) / 15) * 15,
        );
      while (min < 1440) {
        let next = min;
        for (const d of days) {
          const from = stamp(d, hallTime(min));
          for (const x of relevant)
            if (x.from < from + minutes(v) * 60000 && x.to > from)
              next = Math.max(next, min + Math.ceil((x.to - from) / 60000));
        }
        if (next === min) return hallTime(min);
        min = next;
      }
      return '';
    }
    function preview() {
      const all = events(),
        vs = values();
      const parts = vs.map((v, i) => ({ v, el: elements()[i], days: dates(v) }));
      for (const { v, el, days } of parts) {
        for (const field of timesOf(el))
          if (field.value)
            for (const d of days) {
              const from = stamp(d, field.value);
              all.push({
                family: family(v.hall),
                from,
                to: from + minutes(v) * 60000,
                field,
                title: movie(v.film).title,
              });
            }
      }
      for (const { v, el, days } of parts) {
        const fields = timesOf(el);
        for (const field of fields) {
          const box = field.closest('.sw-time'),
            t = field.value,
            len = minutes(v);
          const past = days.filter((d) => t && stamp(d, t) <= Date.now());
          const remaining = v.skip ? days.filter((d) => !past.includes(d)) : days;
          const conflict = remaining.some((d) => {
            const at = stamp(d, t);
            return all.some(
              (x) =>
                x.family === family(v.hall) &&
                x.field !== field &&
                x.from < at + len * 60000 &&
                x.to > at,
            );
          });
          const ready =
            +v.minutes > 0 &&
            ['minutes', 'trailers', 'clean', 'interval'].every((k) => get(el, k).validity.valid);
          const valid =
            ready &&
            t &&
            remaining.length &&
            len > 0 &&
            len <= 720 &&
            !conflict &&
            (v.skip || !past.length) &&
            remaining.every((d) => supports(roomAt(v.hall, d), v.format));
          const next = ready
            ? suggest(v, remaining, all, field, t ? hallMinutes(t) + (valid ? 15 : 0) : 0)
            : '';
          const alternative = box.querySelector('[data-do=alternate]');
          const other =
            ready &&
            conflict &&
            !past.length &&
            rooms.find(
              (h) =>
                hallFamily(h) !== family(v.hall) &&
                remaining.every((d) => {
                  const at = stamp(d, t);
                  return (
                    supports(roomAt(h.id, d), v.format) &&
                    !all.some(
                      (x) => x.family === hallFamily(h) && x.from < at + len * 60000 && x.to > at,
                    )
                  );
                }),
            );
          alternative.hidden = !other;
          if (other) {
            alternative.dataset.hall = other.id;
            alternative.textContent = 'Move row to ' + other.name;
          }

          const use = box.querySelector('[data-do=suggest]');
          use.hidden = !ready;
          use.dataset.time = next;
          use.disabled = !next;
          use.textContent = next ? 'Use ' + clock(next) : 'No later slot';
          const info = box.querySelector('small');
          info.classList.toggle('sw-ok', !!valid);
          info.textContent = !ready
            ? 'Enter the film runtime and check durations to see availability.'
            : (t && len
                ? clock(t) +
                  ' · Session ends ' +
                  when(hallMinutes(t) + len - Number(v.clean)) +
                  ' · Hall free ' +
                  when(hallMinutes(t) + len) +
                  ' · '
                : '') +
              (past.length && !v.skip
                ? 'Past start on ' + past[0]
                : conflict
                  ? 'Hall conflict'
                  : valid
                    ? 'Available'
                    : 'Check dates and time');
          const remove = box.querySelector('[data-do=minus]');
          if (remove) remove.hidden = fields.length === 1;
        }
      }
    }
    function add(r = {}) {
      const el = document.createElement('fieldset'),
        id = films.some((f) => f.id === r.film) ? r.film : films[0].id,
        f = movie(id),
        d = r.date || day(),
        room = rooms.find((h) => h.id === r.hall) || rooms[0];
      const timeInput = (t) =>
        `<div class="sw-time"><div class="hs-actions">${field('time', 'Start *', t, 'type="time" required')}${btn('suggest', 'Next available')}${btn('alternate', 'Change hall', 'hidden')}${editing ? '' : btn('minus', 'Remove time')}</div><small></small></div>`;
      const initial = r.times || [r.time || ''];
      el.innerHTML = `<legend></legend>
<section data-part="0"><div class="sp-fields">${selectField(
        'film',
        'Movie *',
        films.map((f) => [f.id, f.title]),
        id,
      )}${selectField('hall', 'Hall *', options, room.id)}</div>
<div class="sw-film"></div><div class="sp-fields">${selectField('format', 'Format *', ['2D', '3D', 'IMAX', '4DX'], r.format)}
${field('audio', 'Audio language *', r.audio ?? language(f), 'required list="sw-lang" placeholder="Choose language" maxlength="40"')}
${field('subtitles', 'Subtitles (optional)', r.subtitles, 'list="sw-sub" placeholder="No subtitles" maxlength="40"')}</div>
${editing ? '' : btn('remove', 'Remove movie')}</section>
<section data-part="1">
<div class="sp-fields">${field('date', 'First date *', d, 'type="date" required min="' + today + '"')}
${editing ? '' : field('end', 'Through *', r.end ?? d, 'type="date" required min="' + today + '"')}</div>
${editing ? '' : `<details><summary>Repeat days & exceptions</summary><div class="hs-actions">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((name, i) => `<label><input name="weekday" type="checkbox" value="${i}" ${!r.days || r.days.includes(i) ? 'checked' : ''}> ${name}</label>`).join('')}</div>${field('exclude', 'Skip dates (optional)', r.exclude, 'placeholder="YYYY-MM-DD, YYYY-MM-DD"')}</details>`}
<div class="sp-fields">${hallNumber('minutes', 'Film minutes *', r.minutes ?? (r.duration || hallRuntime(f) || ''), 1, 720)}${hallNumber('trailers', 'Trailers *', r.trailers ?? (r.duration ? 0 : 10), 0, 120)}${hallNumber('interval', 'Interval *', r.interval ?? 0, 0, 120)}${hallNumber('clean', 'Cleanup *', r.clean ?? (r.duration ? 0 : 20), 0, 120)}</div>
<div class="sw-times">${initial.map(timeInput).join('')}</div>
${editing ? '' : `<div class="hs-actions">${btn('time', '＋ Add time')}${btn('tomorrow-row', 'Start tomorrow')}</div><label><input type="checkbox" name="skip" ${r.skip ? 'checked' : ''}> Skip expired screenings and list them in review</label>`}</section>
<section data-part="2">
${selectField('pricing', 'Ticket prices', ['Hall prices', 'Custom', 'Weekend', 'Morning', 'Specific dates'], r.pricing || (r.fares ? 'Custom' : 'Hall prices'))}
<div class="sp-rates">${field('specialDates', 'Special dates *', r.specialDates, 'placeholder="YYYY-MM-DD, YYYY-MM-DD"')}<div class="sp-amounts">${hallPrices(r.fares || room.prices)}</div></div>
<details><summary>Sales window</summary>${cutoffFields(r)}<small>Optional Colombo times. Sales close at the earlier of the cutoff and the closing date below.</small><div class="sp-fields">${field('open', 'Sales open', r.open ?? local(editing?.sale_open), 'type="datetime-local"')}${field('close', 'Sales close', r.close ?? (editing?.sale_close !== editing?.starts_at ? local(editing?.sale_close) : ''), 'type="datetime-local"')}</div></details>
${editing ? '' : `<label><input type="checkbox" name="paused" ${r.paused ? 'checked' : ''}> Start with sales paused</label>`}</section>`;
      list.append(el);
      const input = (k) => get(el, k);
      el.sync = (k) => {
        const film = movie(input('film').value),
          h = roomAt(input('hall').value, input('date').value) || hall(input('hall').value);
        if (k === 'film') {
          input('audio').value = language(film);
          input('minutes').value = hallRuntime(film) || '';
        }
        if (!k || ['hall', 'film', 'date'].includes(k)) {
          const formats = h.specs?.formats || ['2D', '3D', 'IMAX', '4DX'];
          const fmt = input('format'),
            last = fmt.value;
          fmt.innerHTML = formats.map((x) => `<option>${esc(x)}</option>`).join('');
          fmt.value = formats.includes(last) ? last : formats[0];
          el.querySelector('.sw-film').innerHTML =
            `${poster({ film_id: film.id })}<div><strong>${esc(film.title)}</strong><small>${esc([language(film), film.runtime, film.released, film.certificate].filter(Boolean).join(' · ') || 'Add missing film details below.')}</small><small>Hall formats · ${esc(formats.join(', '))}</small></div>`;
          if (k && input('pricing').value === 'Hall prices')
            el.querySelector('.sp-amounts').innerHTML = hallPrices(h.prices);
        }
        input('specialDates').parentElement.hidden = input('pricing').value !== 'Specific dates';
        el.querySelector('.sp-rates').hidden = input('pricing').value === 'Hall prices';
      };
      el.sync();
      if (!r.times && !r.time && input('minutes').value) {
        const v = values().at(-1),
          all = events();
        for (const x of values().slice(0, -1))
          for (const day of dates(x))
            for (const t of x.times)
              if (t) {
                const from = stamp(day, t);
                all.push({ family: family(x.hall), from, to: from + minutes(x) * 60000 });
              }
        input('time').value =
          suggest(v, dates(v), all, null, 600) || suggest(v, dates(v), all, null, 0);
      }
      el.addTime = () =>
        el.querySelector('.sw-times').insertAdjacentHTML('beforeend', timeInput(''));
    }

    function jump(x) {
      show(+x.closest('[data-part]').dataset.part);
      const details = x.closest('details');
      if (details) details.open = true;
      x.focus({ preventScroll: true });
      x.scrollIntoView({ block: 'center' });
    }
    function paint() {
      summary.replaceChildren();
      summary.hidden = !issues.length;
      form.querySelectorAll('.sw-error').forEach((x) => x.remove());
      form.querySelectorAll('[aria-invalid]').forEach((x) => {
        x.removeAttribute('aria-invalid');
        x.removeAttribute('aria-describedby');
      });
      if (!issues.length) return;
      summary.innerHTML = `<strong>Check ${issues.length} field${issues.length === 1 ? '' : 's'} before continuing</strong>`;
      for (const { x, message } of issues) {
        const el = x.closest('fieldset'),
          link = document.createElement('button'),
          note = document.createElement('span');
        link.type = 'button';
        link.textContent = (el ? 'Movie ' + (elements().indexOf(el) + 1) + ' · ' : '') + message;
        link.onclick = () => jump(x);
        summary.append(link);
        note.className = 'sw-error';
        note.id = 'problem-' + ++serial;
        note.textContent = message;
        x.setAttribute('aria-invalid', 'true');
        x.setAttribute('aria-describedby', note.id);
        x.parentElement.append(note);
      }
    }
    function validate() {
      issues = [];
      const slots = [],
        lines = [],
        skipped = [],
        warnings = [],
        all = events(),
        data = values();
      const fail = (x, message) => {
        if (x && !issues.some((p) => p.x === x)) issues.push({ x, message });
      };
      const parseList = (s) =>
        (s || '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);
      const validDate = (d) =>
        /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && hallDay(d, 0) === d;
      for (const [i, v] of data.entries()) {
        const el = elements()[i],
          input = (k) => get(el, k),
          film = movie(v.film),
          duration = minutes(v),
          times = timesOf(el),
          days = dates(v);
        for (const k of ['film', 'hall', 'format'])
          if (!v[k]) fail(input(k), 'Choose a ' + k + '.');
        for (const k of ['audio', 'subtitles']) {
          const name = k === 'audio' ? 'audio language' : 'subtitle language',
            value = v[k].trim();
          if (!value && k === 'audio') fail(input(k), 'Choose the audio language.');
          else if (
            value &&
            !langs.includes(value) &&
            !(k === 'subtitles' && value === 'No subtitles')
          )
            fail(input(k), 'Choose a listed ' + name + '.');
        }
        if (!v.date || v.date < C.today())
          fail(input('date'), 'Choose today or a future first date.');
        if (!editing) {
          if (!v.end || v.end < v.date || (v.date && v.end > hallDay(v.date, 365)))
            fail(input('end'), 'Choose an end date within a year of the first date.');
          if (!v.days.length) fail(input('weekday'), 'Select at least one repeat day.');
          if (parseList(v.exclude).some((d) => !validDate(d) || d < v.date || d > v.end))
            fail(input('exclude'), 'Use skip dates in the schedule range (YYYY-MM-DD).');
          if (!days.length && v.days.length && v.end >= v.date && v.date)
            fail(input('weekday'), 'Repeat days and exceptions must leave a screening date.');
        }
        for (const [k, label] of Object.entries({
          minutes: 'Film minutes',
          trailers: 'Trailers',
          interval: 'Interval',
          clean: 'Cleanup',
        })) {
          const x = input(k);
          if (!x.validity.valid)
            fail(x, label + ' needs a whole number from ' + x.min + ' to ' + x.max + '.');
        }
        if (duration > 720)
          fail(input('minutes'), 'Reduce the total duration to 720 minutes or less.');
        if (v.pricing !== 'Hall prices')
          for (const x of el.querySelectorAll('.sp-amounts input'))
            if (!x.validity.valid)
              fail(
                x,
                hallTypes[x.name[0]] +
                  ' ' +
                  x.name.slice(1) +
                  ' price must be a whole number from 1 to 1,000,000.',
              );
        const specials = parseList(v.specialDates);
        if (
          v.pricing === 'Specific dates' &&
          (!specials.length || specials.some((d) => !validDate(d) || !days.includes(d)))
        )
          fail(input('specialDates'), 'Enter scheduled dates for special prices (YYYY-MM-DD).');
        for (const key of ['onlineMinutes', 'counterMinutes'])
          if (!input(key).validity.valid) fail(input(key), 'Use whole minutes from −120 to 120.');
        const opened = v.open && Date.parse(v.open + ':00+05:30'),
          closed = v.close && Date.parse(v.close + ':00+05:30');
        if (input('open').validity.badInput)
          fail(input('open'), 'Complete the sales opening date and time.');
        if (
          input('close').validity.badInput ||
          (closed && (closed <= Date.now() || (opened && opened >= closed)))
        )
          fail(input('close'), 'Close sales after opening and in the future.');
        for (const x of times)
          if (!x.value) fail(x, 'Enter start time ' + (times.indexOf(x) + 1) + '.');
        const before = slots.length;
        for (const d of days) {
          if (slots.length > 120) break;
          const room = roomAt(v.hall, d);
          if (!room) {
            fail(input('hall'), 'Select an open hall for ' + d + '.');
            continue;
          }
          if (!supports(room, v.format))
            fail(input('format'), 'Choose a supported format for ' + room.name + ' on ' + d + '.');
          for (const x of times) {
            const t = x.value;
            if (!t) continue;
            const from = stamp(d, t),
              to = from + duration * 60000;
            if (from <= Date.now()) {
              if (v.skip) skipped.push(film.title + ' · ' + d + ' · ' + clock(t));
              else
                fail(
                  x,
                  clock(t) +
                    ' on ' +
                    d +
                    ' has passed. Choose a later start' +
                    (editing ? '.' : ' or skip expired screenings.'),
                );
              continue;
            }
            for (const key of ['onlineMinutes', 'counterMinutes'])
              if (from + Number(v[key]) * 60000 <= Math.max(Date.now(), opened || 0))
                fail(
                  input(key),
                  'Sales would already be closed for ' + d + ' at ' + clock(t) + '.',
                );
            if (opened && opened >= from)
              fail(input('open'), 'Open sales before ' + d + ' at ' + clock(t) + '.');
            const other = all.find(
              (a) => a.family === family(v.hall) && a.from < to && a.to > from,
            );
            if (other)
              fail(
                x,
                room.name +
                  ' conflicts with ' +
                  other.title +
                  ' on ' +
                  d +
                  ' at ' +
                  clock(t) +
                  '. Choose another start or hall.',
              );
            all.push({ family: family(v.hall), from, to, title: film.title });
            if (slots.length >= 120) {
              fail(x, 'Limit each batch to 120 screenings.');
              break;
            }
            const custom =
              v.pricing === 'Custom' ||
              (v.pricing === 'Specific dates' && specials.includes(d)) ||
              (v.pricing === 'Weekend' && [0, 6].includes(new Date(d).getUTCDay())) ||
              (v.pricing === 'Morning' && t < '12:00');
            slots.push({
              date: d,
              time: t,
              duration,
              hall: v.hall,
              film: v.film,
              audio: v.audio.trim(),
              subtitles: v.subtitles === 'No subtitles' ? '' : v.subtitles.trim(),
              format: v.format,
              ...(!editing ? { paused: v.paused } : {}),
              ...(opened ? { open: v.open + ':00+05:30' } : {}),
              onlineMinutes: +v.onlineMinutes,
              counterMinutes: +v.counterMinutes,
              ...(closed ? { close: v.close + ':00+05:30' } : {}),
              ...(custom ? { fares: v.fares } : {}),
            });
          }
        }
        if (before === slots.length && v.skip && days.length)
          fail(times[0], 'No future starts remain. Add a time or move the date.');
      }
      const scope = form.elements.scope;
      if (scope && scope.value !== 'This screening' && !issues.length && slots.length) {
        const base = slots.shift();
        if (base.date !== editing.show_date || base.open || base.close)
          fail(scope, 'Keep the date and default sales hours for series edits.');
        const peers = items.filter(
          (x) =>
            x.series === editing.series &&
            x.film_id === editing.film_id &&
            family(x.hall_id) === family(editing.hall_id) &&
            x.time_label === editing.time_label &&
            future(x) &&
            !x.history &&
            (scope.value === 'All eligible dates' || start(x) >= start(editing)),
        );
        for (const x of peers) {
          if (x.sale_open || (x.sale_close && x.sale_close !== x.starts_at))
            fail(scope, 'Edit screenings with custom sales hours separately.');
          const at = stamp(x.show_date, base.time);
          if (
            at <= Date.now() ||
            !supports(roomAt(base.hall, x.show_date), base.format) ||
            items.some(
              (y) =>
                y.active &&
                !y.cancelled &&
                y.id !== x.id &&
                family(y.hall_id) === family(base.hall) &&
                start(y) < at + base.duration * 60000 &&
                start(y) + hallDuration(y) * 60000 > at,
            )
          )
            fail(get(list.firstChild, 'time'), 'Series time unavailable on ' + x.show_date + '.');
          slots.push({ ...base, ...version(x), date: x.show_date });
        }
        if (!slots.length) fail(scope, 'No eligible screenings.');
      }
      paint();
      if (issues.length) return null;
      let capacity = 0;
      for (const s of slots) {
        const f = movie(s.film),
          room = roomAt(s.hall, s.date);
        capacity += hallCapacity(room);
        const released = validDate(f.released)
          ? f.released
          : /^\d{1,2} [A-Za-z]+ \d{4}$/.test(f.released) &&
              Number.isFinite(Date.parse(f.released + ' UTC'))
            ? new Date(f.released + ' UTC').toISOString().slice(0, 10)
            : null;
        if (released && s.date < released)
          warnings.push(f.title + ' starts before release on ' + f.released + '.');
        lines.push(
          `<article><strong>${esc(f.title)} · ${esc(room.name)}</strong><small>${s.date} · ${clock(s.time)} – ${when(hallMinutes(s.time) + s.duration)} including cleanup</small><small>${esc([s.format, s.audio, s.subtitles && s.subtitles + ' subtitles', s.fares ? 'Custom prices' : 'Hall prices', 'Online ' + s.onlineMinutes + ' min / counter ' + s.counterMinutes + ' min from start', s.close && 'Hard stop ' + s.close.slice(0, 16).replace('T', ' '), (s.paused || editing?.paused) && 'Sales paused'].filter(Boolean).join(' · '))}</small></article>`,
        );
      }
      return {
        slots,
        html: `<h3>Ready to publish · ${slots.length} screening${slots.length === 1 ? '' : 's'}</h3><p>${capacity} seats across shows · No conflicts found</p>${[...new Set(warnings)].map((w) => `<p class="sw-warning">${esc(w)}</p>`).join('')}${skipped.length ? `<p class="sw-warning">Excluded ${skipped.length} expired screening(s)</p>${skipped.map((x) => `<small>${esc(x)}</small>`).join('')}` : ''}${lines.join('')}`,
      };
    }
    function updateLabels() {
      elements().forEach((el, i) => {
        el.querySelector('legend').textContent =
          i +
          1 +
          ' · ' +
          movie(get(el, 'film').value).title +
          ' · ' +
          hall(get(el, 'hall').value).name;
        if (!editing) el.querySelector('[data-do=remove]').hidden = elements().length === 1;
      });
    }
    function changed() {
      pending = null;
      dirty = true;
      error('');
      updateLabels();
      if (step === 1) preview();
      if (checking) validate();
      draft();
    }
    function check() {
      checking = true;
      const result = validate();
      if (!result) {
        jump(issues[0].x);
        return;
      }
      pending = result.slots;
      review.innerHTML = result.html;
      show(3);
    }
    rows.forEach(add);
    updateLabels();
    form.oninput = (e) => {
      const el = e.target.closest('fieldset');
      if (el) {
        el.sync(e.target.name);
        if (e.target.name === 'film' && !get(el, 'time').value && get(el, 'minutes').value) {
          const v = values()[elements().indexOf(el)];
          get(el, 'time').value =
            suggest(v, dates(v), events(), null, 600) || suggest(v, dates(v), events(), null, 0);
        }
      }
      changed();
    };
    form.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b || !b.dataset.do) return;
      const a = b.dataset.do,
        el = b.closest('fieldset');
      if (a === 'step') return +b.dataset.index === 3 ? check() : show(+b.dataset.index);
      if (a === 'review') return check();
      if (a === 'back') return show(step - 1);
      if (a === 'keep') return draft();
      if (a === 'add') {
        add({ date: values()[0].date });
        get(list.lastChild, 'film').focus();
      }
      if (a === 'remove') el.remove();
      if (a === 'time') {
        el.addTime();
        timesOf(el).at(-1).focus();
      }
      if (a === 'minus') b.closest('.sw-time').remove();
      if (a === 'alternate') {
        get(el, 'hall').value = b.dataset.hall;
        el.sync('hall');
      }
      if (a === 'suggest') b.closest('.sw-time').querySelector('input').value = b.dataset.time;
      if (a === 'tomorrow-row') {
        get(el, 'date').value = hallDay(C.today(), 1);
        if (get(el, 'end').value < get(el, 'date').value)
          get(el, 'end').value = get(el, 'date').value;
        el.sync('date');
      }
      changed();
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (step < 2) return show(step + 1);
      if (step === 2) return check();
      const result = validate();
      if (!result || JSON.stringify(result.slots) !== JSON.stringify(pending)) return check();
      const args =
        editing && pending[0].id
          ? { action: 'series', slots: pending }
          : editing
            ? { ...pending[0], ...version(editing), action: 'edit' }
            : { action: 'plan', slots: pending };
      if (await save(args, pending[0].date)) {
        dirty = false;
        if (draftWritten) {
          localStorage.removeItem(draftKey);
          find('[data-do=draft]').hidden = true;
        }
      }
    };
    show(0);
  }
  function mapHTML(s, taken, bookings = [], selected = []) {
    const h = hall(s.hall_id),
      seats = hallSeats(h);
    return `<label class="sp-fit"><input type="checkbox"> Compact map</label><div class="sp-map"><div style="--columns:${h.rows[0].length}"><strong>SCREEN</strong>${seats
      .map((t) => {
        const b = bookings.find((b) => b.seats.includes(t.id)),
          status = selected.includes(t.id)
            ? 'Selected'
            : b?.checked
              ? 'Checked in'
              : b
                ? 'Booked'
                : taken.includes(t.id) || t.type === 'X'
                  ? 'Unavailable'
                  : 'Free';
        return `<button data-seat="${esc(t.id)}" class="sp-seat" style="grid-row:${t.row + 2};grid-column:${t.col + 1}" data-state="${status}" aria-label="${esc(t.id)} ${hallTypes[t.type]} ${status}" ${status === 'Unavailable' ? 'disabled' : ''}>${esc(t.id)}</button>`;
      })
      .join(
        '',
      )}</div></div><small>Teal · free &nbsp; Coral · booked &nbsp; Purple · checked in &nbsp; Grey · unavailable</small>`;
  }
  const readMap = (id) => adminApi('shows?id=' + encodeURIComponent(id));
  async function manage(s) {
    if (!s) return;
    const pane = modal(
      s.film,
      `<div class="hs-line"><strong>${esc(s.hall)} · ${s.show_date} · ${esc(s.time_label)}</strong><span>${esc([s.audio, s.subtitles, s.format, state(s)].filter(Boolean).join(' · '))}</span></div>
<div class="hs-actions">${future(s) && !s.history ? btn('edit', 'Edit show') : ''}${btn('duplicate', 'Duplicate')}${future(s) ? btn('pause', s.paused ? 'Resume sales' : 'Pause sales') + btn('cancel', 'Cancel show') + btn('window', 'Sales cutoffs') + btn('rates', 'Set prices') + btn('wait', 'Waitlist') : ''}</div>
<div class="sp-impact"></div><div class="sp-live">Loading seats…</div>`,
    );
    const live = pane.querySelector('.sp-live'),
      impact = pane.querySelector('.sp-impact');
    let bookings = [],
      seq = 0;
    async function update() {
      const n = ++seq,
        r = await readMap(s.id);
      if (!pane.isConnected || !dialog.open || n !== seq) return;
      if (r.version && r.version !== s.version)
        return error('Screening changed. Close and refresh before making changes.');
      if (!r.bookings) return error(r.error || 'Could not load bookings.');
      bookings = r.bookings;
      const html = `${(r.followup || []).map((w) => `<div class="hs-line"><span>${w.kind === 'refund' ? 'Refund due · ' + money(w.amount) : 'Waitlist'} · ${esc(w.contact)}</span>${w.kind === 'waitlist' || access.role === 'owner' ? btn('finish', w.kind === 'refund' ? 'Record external refund' : 'Mark contacted', `data-task="${w.id}"`) : 'Owner review'}</div>`).join('')}<h3>${bookings.length} bookings · ${money(bookings.reduce((n, b) => n + b.total, 0))}</h3><small>Active tickets · refreshed every 15 seconds</small>
${mapHTML(s, r.taken, bookings)}${btn('preview', '3D preview')}<div class="sp-model"></div>
${bookings
  .map(
    (
      b,
      i,
    ) => `<details data-ticket="${i}"><summary>${esc(b.code)} · ${esc(b.seats.join(', '))} · ${esc(b.status)}</summary>
<p>${esc(b.contact || 'Walk-in')} · ${money(b.total)} · ${esc(b.payment)}</p>
<div class="hs-actions">${btn('ticket', 'View ticket')}${btn('message', 'Copy update')}${!b.checked && s.show_date === today ? btn('admit', 'Check in') : ''}${future(s) && !b.checked && ['confirmed', 'paid'].includes(b.status) ? btn('transfer', 'Transfer booking') + (s.paused ? btn('resolve', 'Cancel booking') : '') : ''}</div></details>`,
  )
  .join('')}`;
      if (live.dataset.signature !== JSON.stringify(r)) {
        const opened = [...live.querySelectorAll('details[open]')].map(
          (x) => x.querySelector('summary').textContent,
        );
        live.innerHTML = html;
        live.dataset.signature = JSON.stringify(r);
        for (const x of live.querySelectorAll('details'))
          x.open = opened.includes(x.querySelector('summary').textContent);
      }
    }
    pollMap = { id: viewId, run: update };
    await update();
    pane.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b || busy) return;
      const a = b.dataset.do,
        t = bookings[b.closest('[data-ticket]')?.dataset.ticket];
      if (b.dataset.seat) {
        const i = bookings.findIndex((x) => x.seats.includes(b.dataset.seat)),
          el = live.querySelector('[data-ticket="' + i + '"]');
        if (el) {
          el.open = true;
          el.scrollIntoView({ block: 'center' });
        } else
          error(
            b.dataset.seat +
              ' · ' +
              hallTypes[hallSeats(hall(s.hall_id)).find((x) => x.id === b.dataset.seat).type],
          );
        return;
      }
      if (a === 'preview') {
        const model = pane.querySelector('.sp-model'),
          h = hall(s.hall_id);
        if (model.firstChild) {
          model.replaceChildren();
          return;
        }
        const frame = document.createElement('iframe');
        frame.title = '3D screening preview';
        model.append(frame);
        frame.srcdoc = SEAT3D.replace('__CFG__', () =>
          JSON.stringify({
            preview: true,
            prices: s.fares || h.prices,
            title: s.film,
            cols: h.rows[0].length,
            seats: hallSeats(h),
            selected: [],
            taken: JSON.parse(live.dataset.signature).taken,
          }).replace(/</g, '\\u003c'),
        );
      }
      if (a === 'wait') {
        impact.innerHTML = `<form>${field('contact', 'Customer email or phone (with consent)', '', 'required minlength="3" maxlength="120"')}${submitButton('Add to waitlist')}</form>`;
        impact.querySelector('form').onsubmit = (e) => {
          e.preventDefault();
          save(
            { ...version(s), action: 'waitlist', contact: e.target.elements.contact.value },
            null,
            s.id,
          );
        };
      }
      if (
        a === 'finish' &&
        confirm(
          'Confirm the customer was contacted or repayment was completed externally. No message or payment will be sent.',
        )
      )
        save({ ...version(s), action: 'finish', task: b.dataset.task }, null, s.id);
      if (a === 'window') {
        impact.innerHTML = `<form><h3>Sales cutoffs</h3>${cutoffFields(cutoffs(s))}<p>Saving replaces any previous closing date for this show. Existing tickets stay valid.</p>${submitButton('Save cutoffs')}</form>`;
        impact.querySelector('form').onsubmit = (e) => {
          e.preventDefault();
          const data = new FormData(e.target);
          save(
            {
              ...version(s),
              action: 'window',
              onlineMinutes: Number(data.get('onlineMinutes')),
              counterMinutes: Number(data.get('counterMinutes')),
            },
            null,
            s.id,
          );
        };
      }
      if (a === 'rates') {
        impact.innerHTML = `<form><h3>New tickets only · LKR</h3>${hallPrices(s.fares || hall(s.hall_id).prices)}${submitButton('Apply prices')}${btn('reset', 'Use hall prices')}</form>`;
        impact.querySelector('form').onsubmit = (e) => {
          e.preventDefault();
          save(
            {
              ...version(s),
              action: 'rates',
              fares: hallRates(Object.fromEntries(new FormData(e.target))),
            },
            null,
            s.id,
          );
        };
      }
      if (a === 'reset') save({ ...version(s), action: 'rates' }, null, s.id);
      if (a === 'edit') planner([slotOf(s)], s);
      if (a === 'duplicate')
        planner([{ ...slotOf(s), date: hallDay(s.show_date < today ? today : s.show_date, 1) }]);
      if (a === 'pause') save({ ...version(s), action: s.paused ? 'resume' : 'pause' }, null, s.id);
      if (a === 'message') {
        navigator.clipboard
          .writeText(
            'CineSeat booking update — ' +
              s.film +
              ', ' +
              s.hall +
              ', ' +
              s.show_date +
              ' at ' +
              s.time_label +
              ' (Colombo). Seats: ' +
              t.seats.join(', ') +
              '. Please check your updated ticket in My Bookings.',
          )
          .then(
            () => error('Update copied. Share it with the customer.'),
            () => error('Could not copy. Please share the screening details manually.'),
          );
      }
      if (a === 'admit' && confirm('Check in ' + t.code + ' for ' + t.seats.join(', ') + '?')) {
        adminApi('checkin', { code: t.code }).then((r) => (r.error ? error(r.error) : update()));
      }
      if (a === 'ticket')
        (b.parentElement.insertAdjacentHTML('afterend', ticketSummary(t)), b.remove());
      if (a === 'transfer') transfer(s, t);
      if (
        a === 'resolve' &&
        confirm(
          'Has the customer agreed to cancel ' +
            t.code +
            '? Seats will be released. No refund or notification is sent. Handle repayment separately.',
        )
      )
        save({ ...version(s), action: 'resolve', booking: t.id, accepted: true }, null, s.id);
      if (a === 'cancel') {
        if (bookings.length)
          return (impact.innerHTML = notice(
            'Resolve all ' +
              bookings.length +
              ' bookings before cancelling. ' +
              (s.paused
                ? 'Open each ticket to transfer or cancel with customer agreement.'
                : 'Pause sales first, then open each ticket.') +
              ' Contact customers and arrange any refunds separately.',
          ));
        impact.innerHTML = `<form>${field('reason', 'Reason for cancellation', '', 'required maxlength="300"')}${submitButton('Confirm cancellation')}</form>`;
        impact.querySelector('form').onsubmit = (e) => {
          e.preventDefault();
          const reason = e.target.elements.reason.value.trim();
          if (reason && confirm('Remove this screening from sales?'))
            save({ ...version(s), action: 'cancel', reason });
        };
      }
    };
  }
  function transfer(s, t) {
    const candidates = items.filter(
      (x) =>
        future(x) &&
        x.id !== s.id &&
        x.film_id === s.film_id &&
        x.selling &&
        x.capacity - x.sold >= t.seats.length,
    );
    const pane = modal(
      'Transfer ' + t.code,
      `${btn('back', '← Back to bookings')}<p>${esc(s.film)} · ${esc(s.hall)} · ${s.show_date} · ${esc(s.time_label)} · ${esc(t.seats.join(', '))}</p>
${
  candidates.length
    ? selectField(
        'destination',
        'New screening',
        candidates.map((x) => [
          x.id,
          [x.show_date, x.time_label, x.hall, x.audio, x.subtitles, x.format]
            .filter(Boolean)
            .join(' · '),
        ]),
      )
    : notice(
        'No other open screening has enough free seats. Schedule another show for this film first.',
      )
}<div class="sp-target"></div>`,
    );
    pane.querySelector('[data-do=back]').onclick = () => manage(s);
    if (!candidates.length) return;
    const select = pane.querySelector('select'),
      target = pane.querySelector('.sp-target'),
      original = hallSeats(hall(s.hall_id)).filter((x) => t.seats.includes(x.id));
    const types = (seats) =>
      seats
        .map((x) => x.type)
        .sort()
        .join('');
    let request = 0;
    select.onchange = async () => {
      const dst = candidates.find((x) => x.id === select.value),
        n = ++request;
      target.innerHTML = 'Checking seats…';
      error('');
      const r = await readMap(dst.id);
      if (n !== request || !pane.isConnected) return;
      if (!r.taken) {
        target.innerHTML = '';
        return error(r.error || 'Could not load seats.');
      }
      const seats = hallSeats(hall(dst.hall_id)),
        free = seats.filter((x) => x.type !== 'X' && !r.taken.includes(x.id));
      let picked = [];
      for (const x of original) {
        if (x.type === 'C' && original.find((y) => y.pair === x.pair) !== x) continue;
        const eligible = (y) =>
          y.type === x.type &&
          C.group(seats, y.id).every((id) => !picked.includes(id) && free.some((z) => z.id === id));
        const next = free.find((y) => y.id === x.id && eligible(y)) || free.find(eligible);
        if (next) picked.push(...C.group(seats, next.id));
      }
      function draw() {
        const match = types(original) === types(seats.filter((x) => picked.includes(x.id)));
        target.innerHTML = `<p>Required · ${original.map((x) => hallTypes[x.type]).join(', ')}</p>${btn('model', 'Interactive seat map')}${mapHTML(dst, r.taken, [], picked)}<p>Selected · ${esc(picked.join(', ') || 'None')} · Original price ${money(t.total)}</p>
${match ? '' : notice('Select seats matching all original categories.')}
<label><input name="accepted" type="checkbox"> Customer agreed to this screening and seats. I will share the updated ticket. No email is sent automatically.</label>
${btn('confirm', 'Confirm transfer', 'class="play" disabled')}`;
        target.querySelector('[name=accepted]').onchange = (e) =>
          (target.querySelector('[data-do=confirm]').disabled = !match || !e.target.checked);
      }
      draw();
      target.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b || busy) return;
        if (b.dataset.do === 'model')
          return staffSeatMap(
            { ...hall(dst.hall_id), title: dst.film },
            () => picked,
            r.taken,
            (id) => {
              Array.from(target.querySelectorAll('[data-seat]'))
                .find((x) => x.dataset.seat === id)
                ?.click();
            },
          );
        const id = b.dataset.seat;
        if (id) {
          const group = C.group(seats, id);
          if (group.some((i) => !free.some((y) => y.id === i)))
            return error('Seat or partner unavailable.');
          picked = picked.includes(id)
            ? picked.filter((i) => !group.includes(i))
            : [...picked, ...group];
          draw();
        } else if (b.dataset.do === 'confirm' && target.querySelector('[name=accepted]').checked)
          save(
            {
              ...version(s),
              action: 'transfer',
              destination: dst.id,
              destinationVersion: r.version,
              booking: t.id,
              seats: picked,
              accepted: true,
            },
            dst.show_date,
            dst.id,
          );
      };
    };
    select.onchange();
  }
};
