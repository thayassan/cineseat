// Manager and owner programme controls
function wireChanges(root, resource, reload, prepare = (data) => data) {
  onSubmit(root, 'form', async (values, form) => {
    const question = form.dataset.confirm;
    if (question && !confirm(question)) return '';
    const args = prepare(values, form);
    if (form.dataset.id) args.id = form.dataset.id;
    if (form.dataset.action) args.action = form.dataset.action;
    const r = await adminApi(resource, args);
    if (r.error) return r.error;
    reload('Changes saved.');
  });
}
const deskAction = (id, action, label, question = '') =>
  `<form data-id="${esc(id)}" data-action="${action}" data-confirm="${esc(question)}"><button type="submit">${esc(label)}</button><p role="status"></p></form>`;
const archiveAction = (b, what) =>
  b.active
    ? deskAction(
        b.id,
        'archive',
        'Archive',
        `Archive this ${what}? It will disappear from the public programme.`,
      )
    : deskAction(b.id, 'restore', 'Restore');
const editor = (id, body, label, action = 'save') =>
  `<form data-id="${esc(id)}" data-action="${action}">${body}${submitButton(label)}<p role="status"></p></form>`;

staffPages['/admin/films'] = (root, { items }, access, reload) => {
  const form = (f) => {
    const [, language, genre] = (f.meta || '').split(' • ');
    const runtime = String(f.runtime || '');
    const minutes =
      (Number(runtime.match(/(\d+)\s*h/)?.[1]) || 0) * 60 +
      (Number(runtime.match(/(\d+)\s*m/)?.[1]) || 0);
    return editor(
      f.id,
      field('title', 'Title', f.title, 'required maxlength="120"') +
        `<div class="desk-fields">${field('language', 'Language', language || 'English')}${field('genre', 'Genre', genre)}${field('runtime', 'Runtime in minutes', minutes || '', 'type="number" min="1" max="999" required')}</div>
    <label>Synopsis<textarea name="about" maxlength="1200">${esc(f.about)}</textarea></label>` +
        field(
          'poster',
          'TMDB poster URL (optional)',
          f.poster || '',
          'type="url" placeholder="https://image.tmdb.org/…"',
        ),
      f.id ? 'Save film' : 'Add film',
    );
  };
  root.innerHTML =
    `<details open><summary>Add a film</summary>${form({})}</details><h2>Film library</h2>` +
    cards(
      items,
      (f) =>
        `<details><summary>${esc(f.title)} · ${f.active && !f.hidden ? 'Published' : 'Archived'}</summary>${form(f)}${archiveAction(f, 'film')}</details>`,
      'No films yet. Add one above.',
    );
  wireChanges(root, 'films', reload);
};
staffPages['/admin/halls'] = (root, { items }, access, reload) => {
  root.innerHTML =
    editor(
      '',
      field('name', 'Hall name', '', 'required maxlength="80"') +
        `<label>Seat rows, starting at the screen<textarea name="rows" required maxlength="1100" spellcheck="false">SSS..SSS
SSSSSSSS
PPP..PPP</textarea></label>` +
        notice(
          'Use S for standard, P for premium, W for wheelchair and a dot for an aisle. Keep rows the same length. Layouts are fixed once created.',
        ),
      'Add hall',
    ) +
    cards(
      items,
      (
        h,
      ) => `<details><summary>${esc(h.name)} · ${C.layout(h.rows).length} seats · ${h.active ? 'Open' : 'Archived'}</summary>
  <div class="map"><div class="seats">${seatButtons(C.layout(h.rows), h.rows, [], [], false)}</div></div><div class="screen">SCREEN</div>
  ${editor(h.id, field('name', 'Hall name', h.name), 'Rename hall')}${archiveAction(h, 'hall')}</details>`,
      'No halls yet.',
    );
  root.querySelectorAll('[data-seat]').forEach((b) => (b.disabled = true));
  wireChanges(root, 'halls', reload, (v) =>
    v.rows
      ? {
          ...v,
          rows: v.rows
            .trim()
            .toUpperCase()
            .split(/\r?\n/)
            .map((r) => r.trim()),
        }
      : v,
  );
};
staffPages['/admin/shows'] = (root, { films, halls, today, items }, access, reload) => {
  const ready = films.length && halls.length;
  root.innerHTML =
    (ready
      ? editor(
          '',
          `<div class="desk-fields">${selectField(
            'film',
            'Film',
            films.map((f) => [f.id, f.title]),
          )}${selectField(
            'hall',
            'Hall',
            halls.map((h) => [h.id, h.name]),
          )}</div>
  <div class="desk-fields">${field('date', 'Screening date', today, `type="date" min="${today}" required`)}${field('time', 'Start in Colombo', '', 'type="time" required')}${field('duration', 'Minutes including cleanup', 120, 'type="number" min="1" max="720" required')}</div>`,
          'Schedule show',
        )
      : notice('Publish a film and open a hall before adding a show.')) +
    '<h2>Today and upcoming</h2>' +
    cards(
      items,
      (s) =>
        `<strong>${esc(s.film)}</strong><p>${esc(s.show_date)} · ${esc(s.time_label)} · ${esc(s.hall)}</p>${s.cancelled ? 'Cancelled' : deskAction(s.id, 'cancel', 'Cancel show', 'Cancel this show? It will be removed from sales.')}`,
      'No upcoming screenings.',
    );
  wireChanges(root, 'shows', reload);
};
staffPages['/admin/pricing'] = (root, { items }, access, reload) => {
  root.innerHTML =
    notice(
      'Fares are in LKR. Wheelchair spaces use standard fares. Changes apply to new bookings only.',
    ) +
    cards(
      items,
      (
        h,
      ) => `<h3>${esc(h.name)}${h.active ? '' : ' · Archived'}</h3><form data-id="${esc(h.id)}" data-confirm="Apply these prices to new bookings?">
  <div class="desk-fields">${['S', 'P'].flatMap((k) => ['adult', 'child'].map((t) => field(k + t, (k === 'S' ? 'Standard ' : 'Premium ') + t, h.prices[k][t], 'required type="number" min="1" max="1000000"'))).join('')}</div>
  ${submitButton('Update prices')}<p role="status"></p></form>`,
      'Add a hall to configure pricing.',
    );
  wireChanges(root, 'pricing', reload);
};
function searchableList(root, items, label, keys, render, empty) {
  root.innerHTML = field('filter', label, '', 'type="search"') + '<div class="filtered"></div>';
  const search = root.querySelector('input');
  search.oninput = () => {
    const term = search.value.trim().toLowerCase();
    const found = items.filter((row) =>
      keys.some((k) =>
        String(row[k] || '')
          .toLowerCase()
          .includes(term),
      ),
    );
    root.querySelector('.filtered').innerHTML = cards(found, render, term ? 'No matches.' : empty);
  };
  search.oninput();
}
staffPages['/admin/customers'] = (root, { items }) =>
  searchableList(
    root,
    items,
    'Find by name, email or phone',
    ['name', 'email', 'phone'],
    (
      c,
    ) => `<strong>${esc(c.name || c.email || 'Walk-in')}</strong><p>${esc([c.email, c.phone].filter(Boolean).join(' · '))}</p>
 <details><summary>Booking history</summary><p>${c.bookings} bookings · ${money(c.total)} in active bookings</p>Latest show · ${esc(c.last_visit)}</details>`,
    'No customers with contact details yet.',
  );
staffPages['/admin/reports'] = (root, data) => {
  root.innerHTML =
    staffForm(
      'report',
      `<div class="desk-fields">${field('from', 'From', data.from, 'type="date" required')}${field('to', 'Through', data.to, 'type="date" required')}</div>`,
      'Run report',
    ) +
    notice(
      'By booking date in Colombo. Online totals include test bookings. Cancelled bookings are excluded.',
    ) +
    '<div class="totals"></div>';
  const target = root.querySelector('.totals');
  function drawReport(rows) {
    const sum = (k) => rows.reduce((n, x) => n + Number(x[k]), 0);
    target.innerHTML =
      metrics([
        ['Booking value', money(sum('total'))],
        ['Bookings', sum('bookings')],
        ['Seats', sum('seats')],
        ['Checked in', sum('checkins')],
      ]) +
      cards(
        rows,
        (r) =>
          `<strong>${esc(r.day)} · ${esc(r.channel)}</strong><p>${money(r.total)} · ${r.bookings} bookings · ${r.seats} seats</p>`,
        'No bookings for this period.',
      );
  }
  drawReport(data.items);
  onSubmit(root, 'form', async (values) => {
    target.replaceChildren();
    const r = await adminApi('reports?' + new URLSearchParams(values));
    if (r.error) return r.error;
    drawReport(r.items);
  });
};
staffPages['/admin/audit-logs'] = (root, { items }) =>
  searchableList(
    root,
    items,
    'Search the last 200 events by staff, action or record',
    ['actor', 'action', 'entity', 'entity_id'],
    (
      r,
    ) => `<strong>${esc(r.action)} · ${esc(r.entity)}</strong><p>${esc(r.actor)} · ${esc(new Date(r.created_at).toLocaleString())}</p>
 <details><summary>Event details</summary><p>Record ${esc(r.entity_id)}<br>${esc(
   Object.entries(r.details || {})
     .map(([k, v]) => k + ' · ' + v)
     .join(' • '),
 )}</p></details>`,
    'No recorded activity yet.',
  );
