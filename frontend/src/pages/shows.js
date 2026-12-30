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
  root.innerHTML = `<div class="hs sp"><div class="hs-line"><div><b>Programme</b><small>Colombo time · updates every 15 seconds</small></div><div class="hs-actions">${btn('draft', 'Resume draft', localStorage.getItem(draftKey) ? '' : 'hidden')}${btn('new', '＋ Schedule movies', 'class="play"')}</div></div>
<div class="sp-stats"></div><div class="sp-fields">
${field('search', 'Search', '', 'type="search" placeholder="Film or hall"')}
${selectField('room', 'Hall', [['*', 'All halls'], ...options])}
${selectField('language', 'Audio', ['All languages', ...new Set(items.map((s) => s.audio).filter(Boolean))])}
${selectField('status', 'Status', ['All statuses', 'On sale', 'Nearly full', 'Sold out', 'Paused', 'Closed', 'Showing', 'Completed', 'Cancelled'])}</div>
<div class="hs-line sp-tools"><div class="hs-actions">${btn('prev', '‹', 'aria-label="Previous date"')}<input aria-label="Programme date" name="day" type="date" min="${hallDay(today, -30)}" value="${today}">${btn('next', '›', 'aria-label="Next date"')}${btn('today', 'Today')}${btn('tomorrow', 'Tomorrow')}</div>
<div class="hs-actions"><select name="range" aria-label="Calendar range"><option>Day</option><option>Week</option><option>Month</option><option>Upcoming</option></select><select name="view" aria-label="Display"><option>Calendar</option><option>Grid</option><option>List</option></select></div></div>
<p class="sp-msg" role="status"></p><div class="sp-board"></div>
<div class="hs-actions">${btn('copyweek', 'Copy previous week')}${btn('export', 'Export CSV')}${btn('print', 'Print / PDF')}</div>
<dialog aria-labelledby="sp-title"></dialog></div>`;
  const dialog = find('dialog'),
    board = find('.sp-board'),
    msg = find('.sp-msg');
  const val = (k) => find('[name="' + k + '"]').value;
  const day = () => val('day') || today;
  const days = () => (val('range') === 'Week' ? 7 : 1);
  const change = (d) => {
    find('[name=day]').value = d < hallDay(today, -30) ? hallDay(today, -30) : d;
    render();
  };
  function render() {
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
      `<button class="sp-card" data-id="${esc(s.id)}" draggable="${future(s) && !s.history}" data-state="${state(s)}">${poster(s)}<span><b>${esc(hallClock(s.time_label))} – ${s.ends_at ? hallTime(hallMinutes(s.time_label) + hallDuration(s)) : '?'}</b><strong>${esc(s.film)}</strong><small>${esc([s.hall, s.audio, s.format].filter(Boolean).join(' · '))}</small><small>${esc(s.show_date)} · ${s.sold}/${s.capacity} sold</small><em>${state(s)}</em>${future(s) && s.selling && s.capacity && s.sold / s.capacity < 0.2 && start(s) - Date.now() < 86400000 ? '<small>Below 20% · next 24h</small>' : ''}</span></button>`;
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
                return `<div class="sp-lane" data-room="${esc(h.id)}" data-date="${date}"><div><strong>${esc(h.name)}</strong><small>${group.length} shown</small></div><div class="sp-Grid">${group.map(card).join('')}${date >= today ? btn('slot', '＋ Add show', 'class="sp-slot"') : ''}</div></div>`;
              })
              .join('')}</section>`,
        )
        .join('') || notice('No matching shows.');
  }
  function modal(title, body) {
    viewId++;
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
    if (busy) e.preventDefault();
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
  const slotOf = (s) => ({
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
      dialog.close();
      return;
    }
    if (dialog.contains(b)) return;
    const a = b.dataset.do,
      lane = b.closest('.sp-lane');
    if (b.dataset.id) return manage(items.find((x) => x.id === b.dataset.id));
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
      planner(saved);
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

  function planner(rows, editing) {
    if (!films.length || !rooms.length) return error('Publish a film and open a hall first.');
    const pane = modal(
      editing ? 'Edit screening' : 'Schedule movies',
      `<form><div class="sp-rows"></div>
${editing ? '' : btn('add', '＋ Add another movie or hall')}
<div class="sp-review"></div><div class="hs-bottom">${editing ? '' : btn('keep', 'Save draft on device')}<button class="play" type="submit">Review schedule</button></div></form>`,
    );
    if (editing?.series)
      pane
        .querySelector('form')
        .insertAdjacentHTML(
          'afterbegin',
          selectField('scope', 'Apply changes to', [
            'This screening',
            'This and following',
            'All eligible dates',
          ]) +
            '<small>Series edits apply to unbooked future shows of this film at the same time in this hall. Each retains its date.</small>',
        );
    const form = pane.querySelector('form'),
      list = form.querySelector('.sp-rows'),
      review = form.querySelector('.sp-review'),
      publish = form.querySelector('[type=submit]');
    let pending;
    const clear = () => {
      pending = null;
      review.innerHTML = '';
      publish.textContent = 'Review schedule';
      error('');
    };
    const local = (t) => (t ? new Date(Date.parse(t) + 19800000).toISOString().slice(0, 16) : '');
    const runtime = (id) => hallRuntime(films.find((f) => f.id === id) || {}) || 120;
    function add(r = {}) {
      const el = document.createElement('fieldset'),
        film = r.film || films[0].id,
        d = r.date || day();
      const times = r.times || [r.time || '10:00'];
      const timeInput = (t) =>
        `<div class="hs-actions">${field('time', 'Start', t, 'type="time" required')}${editing ? '' : btn('minus', 'Remove time')}</div>`;
      el.innerHTML = `<div class="sp-fields">${selectField(
        'film',
        'Movie',
        films.map((f) => [f.id, f.title]),
        film,
      )}${selectField('hall', 'Hall', options, r.hall)}${field('date', 'First date', d, 'type="date" min="' + today + '" required')}
${editing ? '' : field('end', 'Through', r.end || d, 'type="date" min="' + today + '" required')}</div>
<div class="hs-actions sp-times">${times.map(timeInput).join('')}</div>
${editing ? '' : btn('time', '＋ Add time') + `<details ${r.days?.length < 7 ? 'open' : ''}><summary>Repeat days & exceptions</summary><div class="hs-actions">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x, i) => `<label><input type="checkbox" name="weekday" value="${i}" ${!r.days || r.days.includes(i) ? 'checked' : ''}> ${x}</label>`).join('')}</div>${field('exclude', 'Skip dates', r.exclude || '', 'placeholder="YYYY-MM-DD, YYYY-MM-DD"')}</details>`}
<div class="sp-fields">${hallNumber('minutes', 'Film minutes', r.minutes ?? (r.duration || runtime(film)), 1, 720)}${hallNumber('trailers', 'Trailers', r.trailers ?? (r.duration ? 0 : 10), 0, 120)}${hallNumber('interval', 'Interval', r.interval ?? 0, 0, 120)}${hallNumber('clean', 'Cleanup', r.clean ?? (r.duration ? 0 : 20), 0, 120)}</div>
<div class="sp-fields">${selectField('format', 'Format', ['2D', '3D', 'IMAX', '4DX'], r.format)}${field('audio', 'Audio', r.audio, 'maxlength="40"')}${field('subtitles', 'Subtitles', r.subtitles, 'maxlength="40"')}</div>
<details><summary>Sales window & pricing</summary><small>Colombo time. Sales close by the start of each screening.</small>
<div class="sp-fields">${field('open', 'Sales open', r.open ?? local(editing?.sale_open), 'type="datetime-local"')}${field('close', 'Sales close', r.close ?? (editing?.sale_close !== editing?.starts_at ? local(editing?.sale_close) : ''), 'type="datetime-local"')}</div>
${editing ? '' : `<label><input type="checkbox" name="paused" ${r.paused ? 'checked' : ''}> Reserve hall for a private screening or start with sales paused</label>`}
${selectField('pricing', 'Pricing', ['Hall prices', 'Custom', 'Weekend', 'Morning', 'Specific dates'], r.pricing || (r.fares ? 'Custom' : 'Hall prices'))}<div class="sp-rates">${field('specialDates', 'Special price dates', r.specialDates || '', 'placeholder="YYYY-MM-DD, YYYY-MM-DD"')}<div class="sp-amounts">${hallPrices(r.fares || hall(r.hall)?.prices || rooms[0].prices)}</div></div></details>
${editing ? '' : btn('remove', 'Remove movie')}</fieldset>`;
      list.append(el);
      const get = (k) => el.querySelector('[name="' + k + '"]');
      get('film').onchange = () => {
        get('minutes').value = runtime(get('film').value);
      };
      get('hall').onchange = () => {
        if (get('pricing').value === 'Hall prices')
          el.querySelector('.sp-amounts').innerHTML = hallPrices(hall(get('hall').value).prices);
      };
      const rates = () => {
        get('specialDates').parentElement.hidden = get('pricing').value !== 'Specific dates';
        el.querySelector('.sp-rates').hidden = get('pricing').value === 'Hall prices';
      };
      get('pricing').oninput = rates;
      rates();
      get('date').onchange = () => {
        if (!editing && get('end').value < get('date').value) get('end').value = get('date').value;
      };
      el.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        clear();
        if (b.dataset.do === 'time')
          el.querySelector('.sp-times').insertAdjacentHTML('beforeend', timeInput(''));
        if (b.dataset.do === 'minus' && el.querySelectorAll('[name=time]').length > 1)
          b.parentElement.remove();
        if (b.dataset.do === 'remove' && list.children.length > 1) el.remove();
      };
    }
    rows.forEach(add);
    function values() {
      return [...list.children].map((el) => {
        const v = Object.fromEntries(
          [...el.querySelectorAll('input,select')].map((x) => [x.name, x.value]),
        );
        return {
          ...v,
          paused: !!el.querySelector('[name=paused]')?.checked,
          fares: hallRates(v),
          times: [...el.querySelectorAll('[name=time]')].map((x) => x.value),
          days: [...el.querySelectorAll('[name=weekday]:checked')].map((x) => +x.value),
        };
      });
    }
    form.oninput = clear;
    form.onclick = (e) => {
      const act = e.target.closest('button')?.dataset.do;
      if (act === 'add') {
        clear();
        add({ date: values()[0].date });
      }
      if (act === 'keep') {
        if (!form.reportValidity()) return;
        localStorage.setItem(draftKey, JSON.stringify(values()));
        find('[data-do=draft]').hidden = false;
        error('Draft saved on this device.');
      }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (pending) {
        const args =
          editing && pending[0].id
            ? { action: 'series', slots: pending }
            : editing
              ? { ...pending[0], ...version(editing), action: 'edit' }
              : { action: 'plan', slots: pending };
        await save(args, pending[0].date);
        return;
      }
      const slots = [],
        summary = [],
        events = items
          .filter((s) => !s.cancelled && s.active && s.id !== editing?.id)
          .map((s) => ({
            family: family(s.hall_id),
            from: start(s),
            to: start(s) + hallDuration(s) * 60000,
          }));
      for (const v of values()) {
        const duration = +v.minutes + +v.trailers + +v.interval + +v.clean;
        const end = v.end || v.date,
          exclude = (v.exclude || '')
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean);
        if (
          duration > 720 ||
          end < v.date ||
          end > hallDay(v.date, 365) ||
          exclude.some((x) => !/^\d{4}-\d{2}-\d{2}$/.test(x))
        )
          return error('Check dates, exceptions and duration (max 720 minutes).');
        const prev = slots.length;
        for (let d = v.date; d <= end; d = hallDay(d, 1)) {
          if (!editing && (!v.days.includes(new Date(d).getUTCDay()) || exclude.includes(d)))
            continue;
          for (const t of v.times) {
            if (slots.length >= 120) return error('Schedule at most 120 screenings per batch.');
            const from = Date.parse(d + 'T' + t + ':00+05:30'),
              to = from + duration * 60000,
              room = roomAt(v.hall, d);
            if (!room || (room.specs.formats && !room.specs.formats.includes(v.format)))
              return error('Check hall availability and format on ' + d);
            if (from <= Date.now()) return error('Choose a future start for ' + d + ' ' + t);
            let next = from;
            for (const x of events
              .filter((x) => x.family === family(v.hall))
              .sort((a, b) => a.from - b.from))
              if (x.from < next + duration * 60000 && x.to > next) next = x.to;
            if (next !== from)
              return error(
                room.name +
                  ' overlaps on ' +
                  d +
                  ' at ' +
                  t +
                  '. Next available start: ' +
                  new Date(next + 19800000).toISOString().slice(0, 16).replace('T', ' '),
              );
            events.push({ family: family(v.hall), from, to });
            const specials = v.specialDates.split(',').map((x) => x.trim());
            if (
              v.pricing === 'Specific dates' &&
              specials.some((x) => !/^\d{4}-\d{2}-\d{2}$/.test(x) || x < v.date || x > end)
            )
              return error('Enter special price dates in the schedule range.');
            const custom =
              (v.pricing === 'Specific dates' && specials.includes(d)) ||
              v.pricing === 'Custom' ||
              (v.pricing === 'Weekend' && [0, 6].includes(new Date(d).getUTCDay())) ||
              (v.pricing === 'Morning' && t < '12:00');
            slots.push({
              date: d,
              time: t,
              duration,
              hall: v.hall,
              film: v.film,
              audio: v.audio,
              subtitles: v.subtitles,
              format: v.format,
              ...(!editing ? { paused: v.paused } : {}),
              ...(v.open ? { open: v.open + ':00+05:30' } : {}),
              ...(v.close ? { close: v.close + ':00+05:30' } : {}),
              ...(custom ? { fares: v.fares } : {}),
            });
            summary.push(
              `<p>${esc(films.find((f) => f.id === v.film).title)} · ${esc(room.name)} · ${d} · ${t} – ${hallTime(hallMinutes(t) + duration)}${hallMinutes(t) + duration >= 1440 ? ' (+1 day)' : ''} · ${custom ? 'Custom' : 'Hall'} prices</p>`,
            );
          }
        }
        if (prev === slots.length) return error('Each row needs at least one matching date.');
      }
      const scope = form.elements.scope?.value;
      if (scope && scope !== 'This screening') {
        if (slots[0].date !== editing.show_date || slots[0].open || slots[0].close)
          return error('Keep the original date and default sales hours for a series edit.');
        const base = slots.shift();
        summary.length = 0;
        for (const x of items.filter(
          (x) =>
            x.series === editing.series &&
            x.film_id === editing.film_id &&
            family(x.hall_id) === family(editing.hall_id) &&
            x.time_label === editing.time_label &&
            future(x) &&
            !x.history &&
            (scope === 'All eligible dates' || start(x) >= start(editing)),
        )) {
          if (x.sale_open || (x.sale_close && x.sale_close !== x.starts_at))
            return error('Edit screenings with custom sale hours separately.');
          slots.push({ ...base, ...version(x), date: x.show_date });
          summary.push(
            `<p>${x.show_date} · ${esc(x.film)} → ${esc(films.find((f) => f.id === base.film).title)} · ${esc(hall(base.hall).name)} · ${base.time}</p>`,
          );
        }
        if (!slots.length) return error('No eligible shows.');
      }
      pending = slots;
      review.innerHTML = `<h3>${slots.length} screening(s) · including cleanup</h3>${summary.join('')}`;
      publish.textContent = editing
        ? 'Save changes'
        : slots.length === 1
          ? 'Schedule show'
          : 'Publish ' + slots.length + ' shows';
      review.scrollIntoView({ block: 'center' });
    };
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
<div class="hs-actions">${future(s) && !s.history ? btn('edit', 'Edit show') : ''}${btn('duplicate', 'Duplicate')}${future(s) ? btn('pause', s.paused ? 'Resume sales' : 'Pause sales') + btn('cancel', 'Cancel show') + btn('rates', 'Set prices') + btn('wait', 'Waitlist') : ''}</div>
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
        target.innerHTML = `<p>Required · ${original.map((x) => hallTypes[x.type]).join(', ')}</p>${mapHTML(dst, r.taken, [], picked)}<p>Selected · ${esc(picked.join(', ') || 'None')} · Original price ${money(t.total)}</p>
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
