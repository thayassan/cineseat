// A physical room can have several immutable seating revisions.
const hallRuntime = (f) =>
  60 * Number(f.runtime?.match(/(\d+)\s*h/)?.[1] || 0) +
  Number(f.runtime?.match(/(\d+)\s*m/)?.[1] || 0);
const hallTypes = {
  S: 'Standard',
  P: 'Premium',
  V: 'VIP',
  R: 'Recliner',
  C: 'Couple',
  W: 'Wheelchair',
  X: 'Disabled',
  '.': 'Aisle',
  E: 'Exit',
};
const hallFamily = (h) => h.family || h.id;
const hallDay = (day, n) => new Date(Date.parse(day) + 86400000 * n).toISOString().slice(0, 10);
const hallSeats = (h) => C.layout(h.rows, h.specs);
const hallCapacity = (h) => hallSeats(h).filter((s) => s.type !== 'X').length;
const hallButton = (action, text, attrs = '') =>
  `<button type="button" data-do="${action}" ${attrs}>${text}</button>`;
const hallNumber = (key, label, value, min, max) =>
  field(key, label, value, `type="number" required min="${min}" max="${max}"`);
const hallDefault = {
  S: [1400, 1100],
  P: [1800, 1500],
  V: [2000, 1500],
  R: [2500, 2000],
  C: [1750, 1750],
};
function hallPrices(prices = {}, prefix = '') {
  return (
    Object.entries(hallDefault)
      .map(
        ([k, [a, c]]) =>
          `<div class="hs-price"><b class="hs-${k}">${hallTypes[k]}</b>${hallNumber(prefix + k + 'adult', 'Adult', prices[k]?.adult ?? a, 1, 1000000)}${hallNumber(prefix + k + 'child', 'Child', prices[k]?.child ?? c, 1, 1000000)}</div>`,
      )
      .join('') +
    '<small>Wheelchair spaces use standard fares. Couple rates are per person, sold together.</small>'
  );
}
function hallRates(data, prefix = '') {
  return Object.fromEntries(
    Object.keys(hallDefault).map((k) => [
      k,
      { adult: +data[prefix + k + 'adult'], child: +data[prefix + k + 'child'] },
    ]),
  );
}
function hallMini(h) {
  return `<div class="hs-mini" aria-hidden="true" style="--cols:${h.rows[0].length}">${[...h.rows]
    .reverse()
    .map((r) => [...r].map((k) => `<i class="hs-${k === '.' ? 'gap' : k}"></i>`).join(''))
    .join('')}</div>`;
}
staffPages['/admin/halls'] = (
  root,
  { items, today, shows = [], films = [], blocks = [], sales = {} },
  access,
  reload,
) => {
  root.className = 'hs';
  const revisions = (h) =>
    items.filter((x) => hallFamily(x) === hallFamily(h)).sort((a, b) => b.revision - a.revision);
  const latest = items.filter((h) => revisions(h)[0] === h);
  const current = (h, d = today) => revisions(h).find((x) => !x.effective || x.effective <= d);
  const byId = (id) => items.find((h) => h.id === id);
  const programme = shows
    .filter((s) => s.active && !s.cancelled)
    .sort(
      (a, b) =>
        a.show_date.localeCompare(b.show_date) ||
        calendarTime(a.time_label).localeCompare(calendarTime(b.time_label)),
    );
  const forHall = (h) =>
    programme.filter((s) => byId(s.hall_id) && hallFamily(byId(s.hall_id)) === hallFamily(h));
  const live = latest.map((h) => current(h)).filter((h) => h?.active);
  const find = (s) => root.querySelector(s);
  root.innerHTML = `<div class="hs-top"><div>${[
    ['Halls', latest.length],
    ['Open now', live.length],
    ['Active seats', live.reduce((n, h) => n + hallCapacity(h), 0)],
    ['Shows today', programme.filter((s) => s.show_date === today).length],
  ]
    .map(([k, v]) => `<span><strong>${v}</strong>${k}</span>`)
    .join('')}</div>${hallButton('new', '＋ Add hall', 'class="play"')}</div>
 <div class="hs-tools"><input type="search" aria-label="Search halls" placeholder="Search halls…"><select aria-label="Hall status"><option>All halls</option><option>Open</option><option>Archived</option></select>${hallButton('calendar', 'Calendar')}</div>
 <div class="hs-cards"></div><p role="status"></p><dialog aria-labelledby="hs-title"></dialog>`;
  const dialog = find('dialog'),
    cardsEl = find('.hs-cards');
  let dirty = false,
    cleanup = null;
  const close = () => {
    if (
      dialog.querySelector('[data-busy]') ||
      (dirty && !confirm('Close with unsaved changes? Your local layout draft will be kept.'))
    )
      return;
    cleanup?.();
    cleanup = null;
    dirty = false;
    dialog.close();
  };
  dialog.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  function modal(title, html) {
    cleanup?.();
    cleanup = null;
    dirty = false;
    dialog.innerHTML = `<div class="hs-header"><h2 id="hs-title">${esc(title)}</h2>${hallButton('close', '✕', 'aria-label="Close"')}</div><div class="hs-main">${html}</div><p class="hs-error" role="status"></p>`;
    dialog.querySelector('[data-do=close]').onclick = close;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    return dialog.querySelector('.hs-main');
  }
  async function post(path, data, done) {
    const msg = dialog.open ? find('.hs-error') : find('.hs-cards + p');
    if (msg.dataset.busy) return;
    msg.dataset.busy = '1';
    msg.textContent = 'Saving…';
    try {
      const r = await adminApi(path, data);
      if (r.error) {
        msg.textContent = r.error;
        msg.scrollIntoView({ block: 'nearest' });
        return r.error;
      }
      done?.();
      cleanup?.();
      dialog.close();
      reload('Changes saved.');
    } finally {
      delete msg.dataset.busy;
    }
  }
  const button = (h, k, t) => hallButton(k, t, `data-id="${esc(h.id)}"`);
  function render() {
    const term = find('input').value.trim().toLowerCase(),
      status = find('select').value;
    cardsEl.innerHTML =
      latest
        .filter(
          (h) =>
            h.name.toLowerCase().includes(term) &&
            (!find('select').selectedIndex || h.active === (status === 'Open')),
        )
        .map((h) => {
          const view = current(h) || h,
            list = forHall(h).filter((s) => s.show_date === today);
          const now = Date.now(),
            playing = list.find(
              (s) => Date.parse(s.starts_at) <= now && Date.parse(s.ends_at) > now,
            ),
            next = list.find((s) => Date.parse(s.starts_at) > now);
          const requests = blocks.filter(
            (b) => b.state === 'requested' && revisions(h).some((v) => v.id === b.hall),
          ).length;
          return `<article><div class="hs-line"><h3>${esc(h.name)}</h3><small>${!h.active ? 'Archived' : current(h) ? '● Open' : 'From ' + esc(h.effective)}</small></div>
    ${hallMini(view)}<div class="hs-screen">SCREEN</div>
    <b>${hallCapacity(view)} seats · ${view.rows.length} rows · v${view.revision}</b>
    <small>${Object.entries(hallTypes)
      .filter(([k]) => !['.', 'E'].includes(k) && view.rows.join('').includes(k))
      .map(([k, n]) => view.rows.join('').split(k).length - 1 + ' ' + n)
      .join(' · ')}</small>
    <small>${esc([view.specs?.number, view.specs?.floor, view.specs?.projection, view.specs?.sound, view.specs?.formats?.join(' / ')].filter(Boolean).join(' · '))}</small>
    <p>${list.length} today · ${playing ? 'Now ' + esc(playing.film) + ' · Free ' + esc(new Date(playing.ends_at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', minute: '2-digit' })) : next ? 'Next ' + esc(next.time_label) + ' · ' + esc(next.film) : 'See calendar'}</p>
    ${view.id !== h.id ? '<small>v' + h.revision + ' from ' + esc(h.effective) + '</small>' : ''}
    <div class="hs-actions">${h.active ? button(h, 'schedule', 'Schedule') + button(h, 'edit', 'Edit layout') : button(h, 'restore', 'Restore')}${button(h, 'manage', 'Manage' + (requests ? ' (' + requests + ')' : ''))}</div></article>`;
        })
        .join('') || notice('No halls found. Create a hall or adjust the filter.');
  }
  find('input').oninput = find('select').onchange = render;
  render();
  const context = {
    modal,
    post,
    today,
    films,
    programme,
    current,
    revisions,
    byId,
    forHall,
    latest,
    blocks,
    sales,
    access,
    dialog,
    changed: (v) => (dirty = v),
    dispose: (fn) => (cleanup = fn),
  };
  function manage(h) {
    const versions = revisions(h);
    const pane = modal(
      h.name,
      `<div class="hs-actions">${button(h, 'copy', 'Duplicate')}${h.active ? button(h, 'archive', 'Archive') : ''}${access.role === 'owner' ? button(h, 'delete', 'Delete unused hall') : ''}</div>
  <form class="hs-tools">${field('name', 'Hall name', h.name, 'required maxlength="80"')}${submitButton('Rename hall')}<p role="status"></p></form>
  <h3>Layout history</h3>${versions
    .map(
      (
        v,
      ) => `<article><b>v${v.revision} · ${esc(v.name)} · ${hallCapacity(v)} seats</b><small>${esc(v.effective || 'Original layout')} · ${programme.filter((s) => s.hall_id === v.id).length} scheduled</small>
  <div class="hs-actions">${button(v, 'view', 'Preview')}${button(v, 'copy', 'Copy layout')}${button(v, 'maintain', 'Maintenance')}${blocks.some((b) => b.hall === v.id && b.state === 'requested') ? '<b>Request pending</b>' : ''}</div></article>`,
    )
    .join('')}`,
    );
    onSubmit(pane, 'form', (v) => post('halls', { id: h.id, action: 'save', ...v }));
  }
  root.onclick = (e) => {
    const b = e.target.closest('button[data-do]');
    if (!b || b.disabled || dialog.querySelector('[data-busy]')) return;
    const h = byId(b.dataset.id),
      action = b.dataset.do;
    if (!b.dataset.id && !['new', 'calendar'].includes(action)) return;
    if (['edit', 'new', 'copy', 'view'].includes(action)) hallDesigner(context, h, action);
    if (action === 'manage') manage(h);
    if (action === 'maintain') hallMaintenance(context, h);
    if (action === 'schedule') hallSchedule(context, h);
    if (action === 'calendar') hallCalendar(context);
    if (
      ['archive', 'restore', 'delete'].includes(action) &&
      confirm(
        (action === 'delete'
          ? 'Permanently delete all unused versions of'
          : action === 'restore'
            ? 'Restore'
            : 'Archive') +
          ' ' +
          h.name +
          '?',
      )
    )
      post('halls', { id: h.id, action });
  };
  const edit = byId(new URLSearchParams(location.search).get('edit'));
  if (edit?.active) hallDesigner(context, edit, 'edit');
};

function hallDesigner(ctx, h, mode) {
  const { today, modal, post, access } = ctx,
    edit = mode === 'edit',
    view = mode === 'view',
    copy = mode === 'copy';
  const templates = {
    'Mini cinema': [5, 6],
    'Small hall': [6, 10],
    'Medium hall': [10, 12],
    'Large hall': [10, 20],
    'Grand cinema': [15, 20],
    'VIP lounge': [4, 6],
  };
  const attrs = h?.specs || {},
    key = ['hall-draft', access.organization_id, access.user_id, mode, h?.id].join(':');
  let rows = h?.rows.slice() || ['SSS..SSS', 'SSSSSSSS', 'PPP..PPP'],
    brush = 'S',
    tab = 'edit',
    zoom = 36,
    undo = [],
    redo = [],
    draft;
  try {
    if (!view) draft = JSON.parse(localStorage.getItem(key));
  } catch {}
  const letters = (n) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.slice(0, n);
  const pane = modal(
    view
      ? 'Layout preview'
      : edit
        ? 'Edit layout · v' + (h.revision + 1)
        : copy
          ? 'Duplicate hall'
          : 'Add a hall',
    `
 <form><div class="hs-editor"><section>
 ${draft ? hallButton('draft', 'Resume saved draft') : ''}
 ${field('name', 'Hall name', copy ? h.name + ' copy' : h?.name, 'required maxlength="80"')}
 <div class="hs-two">${field('number', 'Hall number', attrs.number, 'maxlength="20"')}${field('floor', 'Floor', attrs.floor, 'maxlength="40"')}${field('sound', 'Sound system', attrs.sound, 'maxlength="50"')}${field('projection', 'Projection', attrs.projection, 'maxlength="40"')}</div>
 <div class="hs-actions">${['2D', '3D', 'IMAX', '4DX'].map((f) => `<label><input type="checkbox" name="formats" value="${f}" ${(attrs.formats || ['2D']).includes(f) ? 'checked' : ''}>${f}</label>`).join('')}</div>
 ${field('effective', 'Use for new shows from', view ? h.effective : edit && h.effective > today ? h.effective : today, `required type="date" min="${today}"`)}
 <small>Existing shows keep their layout and seats. Maintenance blocks apply to their own version.</small>
 <details ${view ? '' : 'open'}><summary>Generate a layout</summary>
 ${selectField('template', 'Template', ['Custom', ...Object.keys(templates)])}
 <div class="hs-two">${hallNumber('height', 'Rows', rows.length, 1, 26)}${hallNumber('width', 'Seats per row', rows[0].replace(/[.E]/g, '').length, 1, 40)}</div>
 ${selectField('aisle', 'Aisles', ['Centre', 'Sides', 'Centre & sides', 'None'])}${hallButton('generate', 'Generate layout')}</details>
 <details><summary>Numbering & advanced mode</summary>${field('letters', 'Row letters from screen', attrs.letters || letters(rows.length), 'required maxlength="26"')}
 <label><input type="checkbox" name="reverse" ${attrs.reverse ? 'checked' : ''}> Number from right</label>
 <label>Rows, front first<textarea name="raw" rows="6" spellcheck="false"></textarea></label>
 <small>S standard · P premium · V VIP · R recliner · CC couple · W accessible · X disabled · E exit · . aisle</small>${hallButton('apply', 'Apply rows')}</details>
 <details><summary>Ticket prices · LKR</summary>${hallPrices(h?.prices)}</details>
 </section>
 <section class="hs-stage"><div class="hs-actions hs-tabs">${[
   ['edit', 'Designer'],
   ['customer', 'Customer preview'],
   ['3d', '3D preview'],
 ]
   .map(([k, t]) => hallButton(k, t))
   .join('')}</div>
 <div class="hs-controls"><div class="hs-actions">${Object.entries(hallTypes)
   .map(([k, t]) => hallButton('paint', t, `data-brush="${k}" class="hs-${k === '.' ? 'gap' : k}"`))
   .join('')}</div>
 <div class="hs-actions">${hallButton('undo', 'Undo')}${hallButton('redo', 'Redo')}${hallButton('insert', '＋ Row')}${hallButton('remove', '− Row')}<label><input type="checkbox" name="whole"> Whole row</label></div>
 <small>Tap or drag to paint. Select Aisle to remove a seat. Tap a row letter to select it for insertion or removal.</small></div>
 <div class="hs-line"><b class="hs-count"></b><div class="hs-actions">${hallButton('out', '−', 'aria-label="Zoom out"')}${hallButton('in', '＋', 'aria-label="Zoom in"')}</div></div>
 <div class="hs-scroll"></div><div class="hs-screen">SCREEN</div>
 <p class="hs-note" aria-live="polite"></p></section></div>
 <div class="hs-bottom"><span role="status"></span>${view ? '' : submitButton(edit ? 'Publish version' : 'Add hall')}</div></form>`,
  );
  const find = (s) => pane.querySelector(s),
    form = find('form'),
    input = (k) => form.elements.namedItem(k),
    area = find('.hs-scroll'),
    note = find('.hs-note');
  let pinch;
  const distance = ([a, b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  area.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 2 && tab === 'edit') {
        e.preventDefault();
        pinch = zoom / Math.max(1, distance(e.touches));
      }
    },
    { passive: false },
  );
  area.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length === 2 && pinch && tab === 'edit') {
        e.preventDefault();
        zoom = Math.max(24, Math.min(62, Math.round(pinch * distance(e.touches))));
        area.style.setProperty('--size', zoom + 'px');
      }
    },
    { passive: false },
  );
  area.addEventListener('touchend', () => (pinch = null));

  let selected = rows.length - 1,
    drag = null;
  const spec = () => ({
    letters: input('letters').value.toUpperCase(),
    reverse: input('reverse').checked,
    formats: new FormData(form).getAll('formats'),
    ...Object.fromEntries(
      ['number', 'floor', 'sound', 'projection'].map((k) => [k, input(k).value]),
    ),
  });
  function persist() {
    if (view) return;
    ctx.changed(true);
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ rows, values: Object.fromEntries(new FormData(form)), specs: spec() }),
      );
      note.textContent = 'Draft saved on this device.';
    } catch {
      note.textContent = 'Local draft unavailable.';
    }
  }
  function snapshot() {
    return { rows: rows.slice(), letters: input('letters').value };
  }
  function remember() {
    undo.push(snapshot());
    if (undo.length > 60) undo.shift();
    redo = [];
  }
  function put(next, labels) {
    rows = next;
    selected = Math.min(selected, rows.length - 1);
    input('letters').value = labels || letters(rows.length);
    input('height').value = rows.length;
    input('width').value = rows[0].replace(/[.E]/g, '').length;
    draw();
    persist();
  }
  function validate() {
    if (
      !rows.length ||
      rows.length > 26 ||
      rows.some(
        (r) =>
          !/^([SPWVRXE.]|CC){1,40}$/.test(r) ||
          r.length > 40 ||
          r.length !== rows[0].length ||
          !/[SPWVRC]/.test(r),
      )
    )
      return 'Use 1–26 equal rows, up to 40 positions, with sellable seats and paired C seats.';
    const { letters: l, formats } = spec();
    if (!/^[A-Z]+$/.test(l) || l.length !== rows.length || new Set(l).size !== rows.length)
      return 'Give each row a unique letter A–Z.';
    if (!formats.length) return 'Select a screen format.';
  }
  function draw() {
    const config = spec(),
      map = C.layout(rows, config),
      bad = validate();
    input('raw').value = rows.join('\n');
    find('.hs-count').textContent =
      map.filter((s) => s.type !== 'X').length + ' sellable · ' + rows.length + ' rows';
    find('.hs-controls').hidden = tab !== 'edit' || view;
    find('.hs-count').nextElementSibling.style.display = tab === '3d' ? 'none' : '';
    area.classList.toggle('hs-model', tab === '3d');
    pane
      .querySelectorAll('[data-brush]')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.brush === brush));
    pane
      .querySelectorAll('.hs-tabs button')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.do === tab));
    find('[data-do=undo]').disabled = !undo.length;
    find('[data-do=redo]').disabled = !redo.length;
    area.style.setProperty('--size', zoom + 'px');
    find('.hs-screen').hidden = tab === '3d';
    if (tab !== 'edit' && bad) {
      area.textContent = bad;
      return;
    }
    const taken = map.filter((s) => s.type === 'X').map((s) => s.id);
    if (tab === '3d') {
      const frame = document.createElement('iframe');
      frame.title = '3D hall preview';
      area.replaceChildren(frame);
      frame.srcdoc = SEAT3D.replace('__CFG__', () =>
        JSON.stringify({
          preview: true,
          prices: hallRates(Object.fromEntries(new FormData(form))),
          title: input('name').value || 'Preview',
          cols: rows[0].length,
          seats: map,
          selected: [],
          taken,
        }).replace(/</g, '\\u003c'),
      );
    } else if (tab === 'customer') {
      area.innerHTML = '<div class="seats">' + seatButtons(map, rows, [], taken, false) + '</div>';
    } else {
      const cells = new Map(map.map((s) => [s.row + ':' + s.col, s.id]));
      area.innerHTML = `<div class="hs-matrix" style="--cols:${rows[0].length}">${rows
        .map(
          (r, i) =>
            hallButton(
              'row',
              esc(config.letters[i] || '?'),
              `data-row="${i}" aria-pressed="${selected === i}"`,
            ) +
            [...r]
              .map(
                (k, j) =>
                  `<button type="button" data-pos="${i}:${j}" class="hs-${k === '.' ? 'gap' : k}" aria-label="${hallTypes[k]} ${esc(cells.get(i + ':' + j) || i + ':' + j)}">${esc(cells.get(i + ':' + j) || (k === 'E' ? 'Exit' : '·'))}</button>`,
              )
              .join(''),
        )
        .reverse()
        .join('')}</div>`;
    }
  }
  function paint(b) {
    if (view || !b) return;
    const [i, j] = b.dataset.pos.split(':').map(Number);
    selected = i;
    const line = [...rows[i]];
    if (input('whole').checked) {
      line.forEach((k, n) => {
        if (!['.', 'E'].includes(k) || brush === '.') line[n] = brush;
      });
    } else {
      line[j] = brush;
      if (brush === 'C' && j + 1 < line.length) line[j + 1] = 'C';
    }
    rows[i] = line.join('');
    draw();
  }
  area.onpointerdown = (e) => {
    const b = e.target.closest('[data-pos]');
    if (!b || view || e.pointerType === 'touch') return;
    e.preventDefault();
    area.setPointerCapture(e.pointerId);
    drag = b.dataset.pos;
    remember();
    paint(b);
  };
  area.onpointermove = (e) => {
    if (!drag) return;
    const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-pos]');
    if (b && area.contains(b) && b.dataset.pos !== drag) {
      drag = b.dataset.pos;
      paint(b);
    }
  };
  area.onpointerup = area.onpointercancel = () => {
    if (drag) {
      drag = null;
      persist();
    }
  };
  input('template').onchange = () => {
    const preset = templates[input('template').value];
    if (preset) {
      input('height').value = preset[0];
      input('width').value = preset[1];
    }
  };
  form.oninput = (e) => {
    if (['reverse', 'letters'].includes(e.target.name)) draw();
    persist();
  };
  pane.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const k = b.dataset.do;
    if (['customer', '3d', 'edit'].includes(k)) {
      tab = k;
      draw();
      return;
    }
    if (k === 'in' || k === 'out') {
      zoom = Math.max(24, Math.min(62, zoom + (k === 'in' ? 5 : -5)));
      area.style.setProperty('--size', zoom + 'px');
      return;
    }
    if (tab === 'customer' && b.dataset.seat) {
      b.classList.toggle('sel');
      return;
    }
    if (view) return;
    if (b.dataset.pos) {
      remember();
      paint(b);
      persist();
      return;
    }
    if (k === 'draft') {
      for (const [name, v] of Object.entries(draft.values))
        if (input(name) && name !== 'formats' && input(name).type !== 'checkbox')
          input(name).value = v;
      input('reverse').checked = draft.specs.reverse;
      form
        .querySelectorAll('[name=formats]')
        .forEach((x) => (x.checked = draft.specs.formats.includes(x.value)));
      remember();
      put(draft.rows, draft.specs.letters);
      b.remove();
    }
    if (k === 'paint') {
      brush = b.dataset.brush;
      draw();
    }
    if (k === 'row') {
      selected = +b.dataset.row;
      draw();
    }
    if (k === 'undo' || k === 'redo') {
      const from = k === 'undo' ? undo : redo,
        to = k === 'undo' ? redo : undo;
      if (from.length) {
        to.push(snapshot());
        const last = from.pop();
        put(last.rows, last.letters);
      }
    }
    if (k === 'insert' || k === 'remove') {
      if ((k === 'remove' && rows.length === 1) || (k === 'insert' && rows.length === 26)) return;
      remember();
      const next = rows.slice();
      if (k === 'insert') next.splice(selected + 1, 0, rows[selected]);
      else next.splice(selected, 1);
      put(next);
    }
    if (k === 'apply') {
      const next = input('raw')
        .value.trim()
        .toUpperCase()
        .split(/\r?\n/)
        .map((r) => r.trim());
      if (
        next.length > 26 ||
        !next.every((r) => /^[SPWVRCXE.]{1,40}$/.test(r) && r.length === next[0].length)
      ) {
        note.textContent = 'Check row widths and seat codes.';
        return;
      }
      remember();
      put(next, next.length === rows.length ? input('letters').value : null);
    }
    if (k === 'generate') {
      let n = +input('height').value,
        w = +input('width').value;
      if (!input('height').reportValidity() || !input('width').reportValidity()) return;
      const aisle = input('aisle').value,
        side = aisle === 'Sides' || aisle === 'Centre & sides' ? '.' : '',
        mid = aisle.includes('Centre') ? '..' : '';
      const line = (t) =>
        side + t.repeat(Math.ceil(w / 2)) + mid + t.repeat(Math.floor(w / 2)) + side;
      if (line('S').length > 40) {
        note.textContent = 'Maximum 40 positions including aisles.';
        return;
      }
      remember();
      put(
        Array.from({ length: n }, (_, i) =>
          line(
            input('template').value === 'VIP lounge' ? 'V' : i >= Math.ceil(n * 0.75) ? 'P' : 'S',
          ),
        ),
      );
    }
  };
  if (view) {
    tab = 'customer';
    find('.hs-editor>section').inert = true;
    find('[data-do=edit]').hidden = true;
  }
  draw();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (view || form.dataset.busy) return;
    const status = find('[role=status]'),
      error = validate();
    if (error) {
      status.textContent = error;
      return;
    }
    if (input('raw').value !== rows.join('\n')) {
      status.textContent = 'Apply advanced rows first.';
      return;
    }
    const data = Object.fromEntries(new FormData(form));
    if (edit && !confirm('Publish this version for new screenings? Existing shows stay unchanged.'))
      return;
    form.dataset.busy = '1';
    form.inert = true;
    try {
      await post(
        'halls',
        {
          action: 'save',
          id: edit ? h.id : undefined,
          name: data.name,
          rows,
          specs: spec(),
          effective: data.effective,
          prices: hallRates(data),
        },
        () => {
          try {
            localStorage.removeItem(key);
          } catch {}
        },
      );
    } finally {
      form.inert = false;
      delete form.dataset.busy;
    }
  };
}

function hallMaintenance(ctx, h) {
  const { modal, blocks, today, post, programme } = ctx;
  const seats = hallSeats(h)
    .filter((x) => x.type !== 'X')
    .map((x) => x.id);
  const list = blocks.filter((b) => b.hall === h.id);
  const shows = programme.filter((s) => s.hall_id === h.id);
  const pane = modal(
    h.name + ' · Maintenance v' + h.revision,
    `
 <p>Blocks apply to this version only. Existing tickets must be resolved first.</p>
 ${list.map((b, i) => `<article><b>${esc(b.label)} · ${esc(b.state)} · ${esc(b.reason)}</b><small>${esc(b.first_day)} – ${esc(b.last_day)}</small>${hallButton('release', b.state === 'requested' ? 'Dismiss' : 'Release', `data-index="${i}"`)}${b.state === 'requested' ? hallButton('use', 'Review request', `data-index="${i}"`) : ''}</article>`).join('')}
 <form data-kind="block"><div class="desk-fields">${selectField('seat', 'Seat', seats)}${field('from', 'From', today, 'type="date" required')}${field('until', 'Through', today, 'type="date" required')}</div>
 ${field('reason', 'Reason', '', 'required maxlength="160"')}${submitButton('Block seat')}<p role="status"></p></form>
 ${
   shows.length
     ? `<details><summary>Relocate a ticket</summary><p>Only before check-in, within the same seat category. Confirm the change with the customer first.</p>
 <form data-kind="relocate">${selectField(
   'show',
   'Screening',
   shows.map((s) => [s.id, s.film + ' · ' + s.show_date + ' ' + s.time_label]),
 )}
 ${field('code', 'Booking code')}<div class="desk-fields">${selectField('seat', 'Current seat', seats)}${selectField('replacement', 'Replacement seat', seats)}</div>${submitButton('Relocate seat')}<p role="status"></p></form></details>`
     : ''
 }`,
  );
  pane.onclick = (e) => {
    const b = e.target.closest('[data-index]');
    if (!b) return;
    const block = list[b.dataset.index];
    if (b.dataset.do === 'release') post('halls', { id: h.id, action: 'release', block: block.id });
    else {
      const fields = pane.querySelector('form').elements;
      fields.seat.value = block.label;
      fields.from.value = block.first_day;
      fields.until.value = block.last_day;
      fields.reason.value = block.reason;
    }
  };
  onSubmit(pane, 'form', (v, f) => {
    if (
      f.dataset.kind === 'relocate' &&
      !confirm('Move this booked seat? The ticket amount stays the same.')
    )
      return '';
    return post('halls', { id: h.id, action: f.dataset.kind, ...v });
  });
}
const hallClock = (t) => calendarTime(t).slice(0, 4).replace(/^(..)/, '$1:');
const hallMinutes = (t) => +hallClock(t).slice(0, 2) * 60 + Number(hallClock(t).slice(3));
const hallTime = (n) =>
  [Math.floor(n / 60) % 24, n % 60].map((x) => String(x).padStart(2, '0')).join(':');
const hallDuration = (s) =>
  s.starts_at && s.ends_at
    ? Math.round((Date.parse(s.ends_at) - Date.parse(s.starts_at)) / 60000)
    : 1440 - hallMinutes(s.time_label);
function hallSchedule(ctx, h, initialDay, initialTime) {
  const { today, modal, films, current, forHall, post } = ctx;
  if (!films.length) {
    modal('Schedule movie', '<a href="/admin/films">Publish a film first</a>');
    return;
  }
  const day = initialDay || today;
  const pane = modal(
    'Schedule · ' + h.name,
    `<form>
 <div class="desk-fields">${selectField(
   'film',
   'Movie',
   films.map((f) => [f.id, f.title]),
 )}${selectField('format', 'Screen format', h.specs?.formats || ['2D', '3D', 'IMAX', '4DX'])}
 ${field('audio', 'Audio language', '', 'maxlength="40"')}${field('subtitles', 'Subtitles', '', 'maxlength="40"')}</div>
 <div class="desk-fields">${field('start', 'First date', day, `type="date" min="${today}" required`)}${field('end', 'Last date', day, `type="date" min="${today}" required`)}</div>
 <div class="hs-actions">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => `<label><input name="weekday" type="checkbox" value="${i}" checked>${d}</label>`).join('')}</div>
 <div class="hs-actions hs-times">${field('clock', 'Start · Colombo', initialTime || '10:00', 'type="time" required')}${hallButton('another', '＋ Add time')}</div>
 <div class="desk-fields">${hallNumber('runtime', 'Movie minutes', 120, 1, 720)}${hallNumber('trailers', 'Trailers', 10, 0, 120)}${hallNumber('interval', 'Interval', 0, 0, 120)}${hallNumber('clean', 'Cleanup', 20, 0, 120)}</div>
 <details><summary>Special pricing · optional</summary>
 ${selectField('rule', 'Use custom rates for', ['None', 'All selected screenings', 'Weekends', 'Before noon', 'Specific dates'])}
 ${field('dates', 'Holiday or release dates', '', 'placeholder="YYYY-MM-DD, YYYY-MM-DD"')}${hallPrices(h.prices)}</details>
 <h3>Screenings to create</h3><div class="hs-review"></div><div class="hs-bottom"><p role="status"></p>${submitButton('Schedule')}</div></form>`,
  );
  const form = pane.querySelector('form'),
    el = (n) => form.elements.namedItem(n),
    review = pane.querySelector('.hs-review'),
    submit = form.querySelector('[type=submit]');
  function movie() {
    const f = films[el('film').selectedIndex];
    el('runtime').value = hallRuntime(f) || '';
    el('audio').value = part(f, 1);
  }
  let slots = [];
  function preview() {
    const data = new FormData(form),
      v = Object.fromEntries(data),
      days = data.getAll('weekday'),
      times = data.getAll('clock').sort();
    const duration = +v.runtime + +v.trailers + +v.interval + +v.clean;
    const invalid = (msg) => {
      review.textContent = msg;
      submit.disabled = true;
      slots = [];
    };
    if (!v.runtime || duration > 720 || times.includes(''))
      return invalid('Check runtime and showtimes. Maximum total duration is 720 minutes.');
    if (!v.start || !v.end || v.end < v.start || v.end > hallDay(v.start, 119))
      return invalid('Select a date range of up to 120 days.');
    slots = [];
    let conflict = false;
    const spans = forHall(h).map((s) => {
      const start = Date.parse(s.show_date) / 60000 + hallMinutes(s.time_label);
      return [start, start + hallDuration(s)];
    });
    const lines = [];
    for (let d = v.start; d <= v.end; d = hallDay(d, 1)) {
      const weekday = new Date(d).getUTCDay();
      if (!days.includes(String(weekday))) continue;
      const version = current(h, d);
      for (const t of times) {
        if (slots.length >= 120) return invalid('Schedule up to 120 screenings per batch.');
        const at = Date.parse(d) / 60000 + hallMinutes(t);
        const clash = (x) => spans.some(([a, b]) => x < b && x + duration > a);
        let issue = !version
          ? 'No active layout'
          : version.specs?.formats && !version.specs.formats.includes(v.format)
            ? 'Format unavailable'
            : '';
        if (!issue && clash(at)) {
          let next = at;
          while (clash(next) && next < at + 1440) next += 5;
          issue =
            'Overlap' +
            (next < at + 1440 && next < Math.floor(at / 1440) * 1440 + 1440
              ? ' · Try ' + hallTime(next)
              : '');
        }
        if (issue) conflict = true;
        spans.push([at, at + duration]);
        const special =
          v.rule === 'All selected screenings' ||
          (v.rule === 'Weekends' && [0, 6].includes(weekday)) ||
          (v.rule === 'Before noon' && t < '12:00') ||
          (v.rule === 'Specific dates' &&
            v.dates
              .split(',')
              .map((x) => x.trim())
              .includes(d));
        slots.push({
          film: v.film,
          date: d,
          time: t,
          format: v.format,
          audio: v.audio,
          subtitles: v.subtitles,
          duration,
          ...(special ? { fares: hallRates(v) } : {}),
        });
        lines.push(
          `<div class="hs-line"><span>${d} · ${t} → ${hallTime(at + duration)}${hallMinutes(t) + duration >= 1440 ? ' (+1 day)' : ''}</span><b>${issue || 'v' + version.revision + (special ? ' · Special' : '')}</b></div>`,
        );
      }
    }
    review.innerHTML = lines.join('') || 'Select a weekday in this range.';
    submit.textContent = 'Schedule ' + slots.length + ' show' + (slots.length === 1 ? '' : 's');
    submit.disabled = conflict || !slots.length;
  }
  pane.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.do === 'another')
      b.insertAdjacentHTML(
        'beforebegin',
        `<div>${field('clock', 'Start · Colombo', '', 'type="time" required')}${hallButton('minus', 'Remove')}</div>`,
      );
    if (b.dataset.do === 'minus') b.parentElement.remove();
    preview();
  };
  form.oninput = (e) => {
    if (e.target.name === 'film') movie();
    if (e.target.name === 'start' && el('end').value < el('start').value)
      el('end').value = el('start').value;
    ctx.changed(true);
    preview();
  };
  movie();
  preview();
  onSubmit(pane, 'form', () => post('shows', { action: 'bulk', hall: h.id, slots }));
}
function hallCalendar(ctx) {
  const { modal, today, latest, forHall, sales, post } = ctx;
  const pane = modal(
    'Screening calendar',
    `<div class="desk-fields">${field('date', 'From', today, `type="date" min="${today}"`)}${selectField('range', 'View', ['Day', 'Week'])}</div><p>Colombo time · Drag an unbooked show to a free hour on the same day or use Move.</p><div class="hs-days"></div>`,
  );
  function draw() {
    const day = pane.querySelector('input').value;
    if (!day) return;
    pane.querySelector('.hs-days').innerHTML = Array.from(
      { length: pane.querySelector('select').value === 'Week' ? 7 : 1 },
      (_, i) => {
        const date = hallDay(day, i);
        return (
          `<h3>${date}</h3>` +
          latest
            .filter((h) => h.active)
            .map((h) => {
              const list = forHall(h).filter((s) => s.show_date === date);
              return `<article><div class="hs-line"><b>${esc(h.name)}</b>${hallButton('slot', '＋ Schedule', `data-room="${esc(h.id)}" data-date="${date}"`)}</div>
    <div class="hs-track">${Array.from({ length: 24 }, (_, i) => `<button data-hour="${i}" data-room="${esc(h.id)}" data-date="${date}">${i}</button>`).join('')}
    ${list.map((s) => `<button draggable="${!!s.starts_at && !sales[s.id]}" data-show="${esc(s.id)}" style="grid-column:${1 + Math.floor(hallMinutes(s.time_label) / 60)}/span ${Math.max(1, Math.min(24 - Math.floor(hallMinutes(s.time_label) / 60), Math.ceil(hallDuration(s) / 60)))}">${esc(s.time_label)} · ${esc(s.film)}</button>`).join('')}</div>
    ${list.map((s) => `<div class="hs-line"><span>${esc(s.time_label)} · ${esc(s.film)} · ${sales[s.id]?.sold || 0} sold · ${money(sales[s.id]?.revenue || 0)}${!s.ends_at ? ' · End unknown' : ''}</span>${s.starts_at && !sales[s.id] ? hallButton('move', 'Move', `data-show="${esc(s.id)}"`) : ''}</div>`).join('')}</article>`;
            })
            .join('')
        );
      },
    ).join('');
  }
  function move(id, t, room, date) {
    const s = ctx.programme.find((x) => x.id === id);
    if (!s) return;
    if (room && (date !== s.show_date || !forHall(ctx.byId(room)).includes(s)))
      return notify('Move within the same day and hall.');
    const time = t || prompt('New start in Colombo (HH:MM)', hallClock(s.time_label));
    if (time && confirm('Move ' + s.film + ' to ' + time + '?'))
      post('shows', {
        action: 'move',
        id,
        hall: s.hall_id,
        date: s.show_date,
        time,
        duration: hallDuration(s),
        format: s.format || '2D',
      });
  }
  pane.ondragstart = (e) => {
    if (e.target.dataset.show) e.dataTransfer.setData('text/plain', e.target.dataset.show);
  };
  pane.ondragover = (e) => e.preventDefault();
  pane.ondrop = (e) => {
    e.preventDefault();
    const { hour, room, date } = e.target.dataset;
    if (hour != null) move(e.dataTransfer.getData('text/plain'), hallTime(+hour * 60), room, date);
  };
  pane.onclick = (e) => {
    const { room, date, hour, show, do: action } = e.target.dataset;
    if (action === 'slot' || hour != null)
      hallSchedule(ctx, ctx.byId(room), date, hour == null ? undefined : hallTime(+hour * 60));
    if (action === 'move') move(show);
  };
  pane.onchange = draw;
  draw();
}
