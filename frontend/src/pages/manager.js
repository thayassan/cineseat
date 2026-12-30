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

staffPages['/admin/pricing'] = (root, { items }, access, reload) => {
  root.innerHTML =
    notice(
      'Fares are in LKR. Wheelchair spaces use standard fares. Changes apply to new bookings only.',
    ) +
    cards(
      items,
      (
        h,
      ) => `<a href="/admin/halls?edit=${encodeURIComponent(h.id)}">Layout & special fares</a><h3>${esc(h.name)}${h.active ? '' : ' · Archived'}</h3><form data-id="${esc(h.id)}" data-confirm="Apply these prices to new bookings?">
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
      'By booking date in Colombo. Cancelled bookings are excluded. Online bookings include test transactions.',
    ) +
    '<div class="totals"></div><details class="glass"><summary>Test payments · Latest 50</summary><button type="button" class="sim-load">Refresh test payments</button><div class="sim-list" aria-live="polite"></div></details>';
  const load = root.querySelector('.sim-load');
  load.onclick = async () => {
    load.disabled = true;
    const result = await api('/api/simulations', {});
    load.disabled = false;
    root.querySelector('.sim-list').innerHTML = result.error
      ? esc(result.error)
      : result.rows
          .map(
            (x) =>
              `<p><strong>${esc(x.purpose)} · ${esc(x.state)} · ${money(x.amount)}</strong><br><small>${esc(x.reference)} · ${new Date(x.updated).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })} Colombo · Attempts ${x.attempts}</small></p>`,
          )
          .join('') || 'No test payments yet.';
  };
  load.parentElement.ontoggle = () => {
    if (load.parentElement.open) load.click();
  };
  const target = root.querySelector('.totals');
  function reportGroup(rows, label) {
    const sum = (k) => rows.reduce((n, x) => n + Number(x[k]), 0);
    return (
      '<h2>' +
      label +
      '</h2>' +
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
      )
    );
  }
  function drawReport(rows) {
    const counter = rows.filter((r) => ['cash', 'card'].includes(r.channel));
    const online = rows.filter((r) => !['cash', 'card'].includes(r.channel));
    target.innerHTML =
      reportGroup(counter, 'Counter sales') +
      reportGroup(online, 'Online bookings · includes tests');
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
