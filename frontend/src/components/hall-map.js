function hallFrame(show, title, map, selection) {
  const f = document.createElement('iframe');

  f.title = '3D seat map. Use 2D view for keyboard booking.';

  const cfg = {
    prices: show.prices || ratesFor(show.id),
    title,
    cols: (show.rows || C.halls[show.hall])[0].length,
    seats: map,
    ...selection,
  };
  renderHallFrame(f, cfg);
  return f;
}

// Rank contiguous runs by their physical position, never by seat label order.
function seatSuggestion(layout, rows, types, free, current, preference) {
  const middle = (rows[0].length - 1) / 2,
    depth = rows.length - 1;
  const same = (ids) => ids.every((id) => current.includes(id));
  const options = [];
  for (const [i, s] of layout.entries()) {
    const group = layout.slice(i, i + types.length),
      ids = group.map((x) => x.id);
    if (
      group.length !== types.length ||
      same(ids) ||
      group.some(
        (x, j) =>
          x.row !== s.row ||
          x.col !== s.col + j ||
          !free(x) ||
          !C.group(layout, x.id).every((id) => ids.includes(id)),
      )
    )
      continue;
    if (
      group
        .map((x) => x.type)
        .sort()
        .join() !== types.slice().sort().join()
    )
      continue;
    const aisle = [s.col - 1, s.col + types.length].some(
      (col) => !rows[s.row][col] || '.E'.includes(rows[s.row][col]),
    );
    if (preference === 'Aisle' && !aisle) continue;
    const centre = Math.abs(s.col + (types.length - 1) / 2 - middle);
    const target = preference === 'Front' ? 0 : preference === 'Back' ? depth : depth * 0.6;
    const score =
      centre * (preference === 'Centre' ? 5 : 1) +
      Math.abs(s.row - target) * (['Front', 'Back'].includes(preference) ? 20 : 1.5);
    options.push({ score, ids });
  }
  return options.sort((a, b) => a.score - b.score)[0]?.ids;
}
function mountHallMap(root, show, title, current, onSeat) {
  const rows = show.rows || C.halls[show.hall],
    layout = show.rows ? C.layout(rows, show.specs) : C.seats(show.hall);
  root.innerHTML = `<div class="hm-tools"><button data-mode="2d" aria-pressed="true">2D</button>${window.core?.map3d === false ? '' : '<button data-mode="3d">3D view</button><button data-mode="preview">Preview from seat</button>'}<button aria-label="Zoom out" data-scale="-1">−</button><button aria-label="Zoom in" data-scale="1">+</button><button data-fit>Fit</button><button data-expand>Expand</button></div><div class="hm-view"></div>`;
  const area = root.querySelector('.hm-view');
  let scale = 40,
    mode = '2d',
    frame,
    selection = [],
    status = {},
    allowed = () => true;
  function centre(id) {
    const node = Array.from(area.querySelectorAll('[data-seat]')).find(
      (x) => x.dataset.seat === id,
    );
    if (node) {
      const a = area.getBoundingClientRect(),
        b = node.getBoundingClientRect();
      area.scrollTop += b.top - a.top + (b.height - area.clientHeight) / 2;
      area.scrollLeft += b.left - a.left + (b.width - area.clientWidth) / 2;
    }
  }
  function draw() {
    frame = null;
    if (mode !== '2d') {
      frame = hallFrame(show, title, layout, {
        selected: selection,
        taken: status.taken,
        current,
        preview: mode === 'preview',
        focus: mode === 'preview' ? selection[0] || current[0] : null,
      });
      area.replaceChildren(frame);
      return;
    }
    area.innerHTML = `<div class="hm-grid" style="grid-template-columns:repeat(${rows[0].length},var(--size))">${seatButtons(layout, rows, [], [], false)}<div class="screen">SCREEN</div></div>`;
    area.style.setProperty('--size', scale + 'px');
    paint();
    requestAnimationFrame(() =>
      centre(selection[0] || current[0] || layout[Math.floor(layout.length * 0.4)]?.id),
    );
  }
  function paint() {
    if (frame) {
      frame.contentWindow.postMessage({ selected: selection, taken: status.taken }, '*');
      return;
    }

    area.querySelectorAll('[data-seat]').forEach((el, i) => {
      const seat = layout[i],
        id = seat.id,
        selected = selection.includes(id),
        here = current.includes(id);
      const state = status.blocked?.includes(id)
        ? 'Maintenance'
        : status.held?.includes(id)
          ? 'Held'
          : status.taken.includes(id)
            ? 'Booked'
            : selected
              ? 'Selected'
              : here
                ? 'Current'
                : allowed(seat)
                  ? 'Available'
                  : 'Other category';
      el.dataset.state = state;
      el.disabled = !allowed(seat);
      el.setAttribute('aria-pressed', selected);
      el.title = id + ' · ' + hallTypes[seat.type] + ' · ' + state;
      el.setAttribute('aria-label', el.title);
      el.textContent = (selected ? '✓ ' : here ? '● ' : seat.type === 'W' ? '♿ ' : '') + id;
    });
  }
  area.onclick = (e) => {
    const id = e.target.closest('[data-seat]')?.dataset.seat;
    if (id) onSeat(id);
  };
  root.querySelector('.hm-tools').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-expand')) {
      const expanded = root.closest('dialog').classList.toggle('hm-wide');
      b.textContent = expanded ? 'Restore' : 'Expand';
      return;
    }
    if (b.dataset.mode) mode = b.dataset.mode;
    else {
      mode = '2d';
      scale = b.hasAttribute('data-fit')
        ? Math.max(28, Math.min(48, Math.floor(area.clientWidth / rows[0].length) - 6))
        : Math.max(28, Math.min(64, scale + 8 * Number(b.dataset.scale)));
    }
    root
      .querySelectorAll('[data-mode]')
      .forEach((x) => x.setAttribute('aria-pressed', x.dataset.mode === mode));
    draw();
  };
  function receive(e) {
    if (frame && e.source === frame.contentWindow && e.data?.toggle) onSeat(e.data.toggle);
  }
  window.addEventListener('message', receive);
  return {
    centre,
    update(ids, data, valid) {
      selection = ids;
      status = data;
      allowed = valid;
      if (!area.children.length) draw();
      else paint();
    },
    destroy() {
      window.removeEventListener('message', receive);
      root.replaceChildren();
    },
  };
}

// Delegate selection to the staff form so its pricing, limits and approval rules still apply.
function staffSeatMap(room, selected, taken, toggle) {
  const dialog = passDialog(
    `<h2>${esc(room.name)}</h2><div class="hm"></div><p role="status"></p><button class="main">Done</button>`,
  );
  dialog.classList.add('staff-model');
  const map = mountHallMap(dialog.querySelector('.hm'), room, room.title || room.name, [], (id) => {
    toggle(id);
    paint();
  });
  function paint() {
    map.update(selected(), { taken }, (seat) => seat.type !== 'X' && !taken.includes(seat.id));
    dialog.querySelector('[role=status]').textContent =
      'Selected · ' + (selected().join(', ') || 'None');
  }
  dialog.querySelector('.main').onclick = () => dialog.close();
  dialog.addEventListener('close', () => map.destroy());
  paint();
}

// Load the 3D template only on request. All four map entry points share the same download.
let hallTemplate;
function renderHallFrame(frame, config) {
  if (!hallTemplate)
    hallTemplate = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/src/components/seat3d.js';
      script.onload = () => (window.SEAT3D ? resolve(window.SEAT3D) : reject());
      script.onerror = reject;
      document.head.append(script);
    });
  frame.setAttribute('aria-busy', 'true');
  frame.srcdoc =
    '<body style="color:#d3e4ee;background:#071525;font:16px system-ui;padding:24px">Loading 3D view…</body>';
  hallTemplate
    .then((html) => {
      if (!frame.isConnected) return;
      frame.srcdoc = html.replace('__CFG__', () => JSON.stringify(config).replace(/</g, '\\u003c'));
      frame.removeAttribute('aria-busy');
    })
    .catch(() => {
      hallTemplate = null;
      frame.removeAttribute('aria-busy');
      frame.srcdoc =
        '<body style="color:#fff;background:#071525;font:16px system-ui;padding:24px">3D view unavailable. Use the 2D view or try again.</body>';
    });
}
