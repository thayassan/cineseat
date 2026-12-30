function ticketSummary(b) {
  const qr = qrcode(0, 'M');
  qr.addData(String(b.code));
  qr.make();
  return `<div class="receipt"><div class="qr" role="img" aria-label="Ticket QR">${qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true })}</div><h3>${esc(b.film)}</h3><b>${esc(b.code)}</b>
 <p>${esc(b.date)} · ${esc(b.time)} · ${esc(b.hall)}</p>
 <p>Seats ${esc(b.seats.join(', '))}<br>${b.adult} adult · ${b.child} child</p>
 <strong>${money(b.total)}</strong> · ${esc(b.tender || 'Online')} · ${esc(b.status)}</div>`;
}
staffPages['/admin'] = (root, { items, today }, access) => {
  const sold = items.reduce((n, s) => n + (s.sold ?? s.taken.length), 0);
  const capacity = items.reduce((n, s) => n + Number(s.capacity || 0), 0);
  root.innerHTML =
    notice('Today · ' + today + ' · Colombo') +
    metrics([
      ['Shows', items.length],
      ['Seats sold', sold],
      ['Occupancy', capacity ? Math.round((sold / capacity) * 100) + '%' : '—'],
      ['Tickets checked in', items.reduce((n, s) => n + s.checkins, 0)],
    ]) +
    cards(
      items,
      (
        s,
      ) => `<div class="desk-heading"><div><strong>${esc(s.time_label)} · ${esc(s.title)}</strong><p>${esc(s.name)} · ${s.checkins} checked in</p></div>
 <div>${s.sold ?? s.taken.length} / ${s.capacity} seats sold<progress value="${s.sold ?? s.taken.length}" max="${s.capacity || 1}"></progress></div></div>`,
      'No shows scheduled for today.',
    );
  if (!today || !['manager', 'owner'].includes(access.role)) return;
  const totals = document.createElement('section');
  totals.className = 'daily-sales';
  totals.innerHTML = notice('Loading counter sales…');
  root.append(totals);
  adminApi('reports?' + new URLSearchParams({ from: today, to: today })).then((r) => {
    if (!totals.isConnected) return;
    if (r.error || !r.items) {
      totals.innerHTML = notice(r.error || 'Sales unavailable.');
      return;
    }
    const amount = (channel) =>
      r.items
        .filter((row) => row.channel === channel)
        .reduce((sum, row) => sum + Number(row.total), 0);
    const cash = amount('cash'),
      card = amount('card');
    totals.innerHTML =
      '<h2>Today’s counter sales</h2>' +
      metrics([
        ['Cash', money(cash)],
        ['Card', money(card)],
        ['Total recorded', money(cash + card)],
      ]) +
      '<a href="/admin/reports">View reports</a>';
  });
};

staffPages['/admin/bookings'] = (root, data, access, reload) => {
  root.innerHTML =
    staffForm(
      'lookup',
      field('q', 'Ticket code, email or phone', '', 'type="search" maxlength="100"'),
      'Search',
    ) + '<div class="matches"></div>';
  const target = root.querySelector('.matches');
  function results(rows) {
    target.innerHTML = cards(
      rows,
      (b) => `<details><summary>${esc(b.code)} · ${esc(b.film)} · ${esc(b.status)}</summary>
   ${ticketSummary(b)}<p>${esc([b.name, b.email, b.phone].filter(Boolean).join(' · ') || 'Walk-in')}</p>
   <a href="/ticket/${encodeURIComponent(b.code)}">View ticket</a>
   ${access.role !== 'counter' && ['confirmed', 'paid'].includes(b.status) ? `<button data-cancel="${esc(b.id)}">Cancel booking</button>` : ''}
   </details>`,
      'No matching bookings.',
    );
    if (rows.length === 100)
      target.insertAdjacentHTML(
        'afterbegin',
        notice('Showing the latest 100 matches. Narrow your search for older bookings.'),
      );
    for (const button of target.querySelectorAll('[data-cancel]'))
      button.onclick = async () => {
        if (!confirm('Cancel this booking and release the seats? No refund will be issued.'))
          return;
        button.disabled = true;
        const r = await adminApi('cancel', { id: button.dataset.cancel });
        if (r.error) {
          button.disabled = false;
          root.querySelector('[role=status]').textContent = r.error;
        } else reload('Booking cancelled.');
      };
  }
  results(data.items);
  onSubmit(root, '#lookup', async ({ q }) => {
    target.replaceChildren();
    const r = await adminApi('bookings?q=' + encodeURIComponent(q));
    if (r.error) return r.error;
    results(r.items);
  });
};

staffPages['/admin/check-in'] = (root) => {
  root.innerHTML =
    staffForm(
      'validate-ticket',
      field('code', 'Ticket code', '', 'required autocomplete="off" maxlength="50"'),
      'Validate ticket',
    ) + '<div class="inspection"></div>';
  const target = root.querySelector('.inspection');
  root.querySelector('input').oninput = () => {
    target.replaceChildren();
    root.querySelector('[role=status]').textContent = '';
  };
  onSubmit(root, '#validate-ticket', async ({ code }) => {
    target.replaceChildren();
    const ticket = await adminApi('validate', { code });
    if (ticket.error) return ticket.error;
    target.innerHTML = ticketSummary(ticket) + staffForm('admit', '', 'Check in');
    onSubmit(target, '#admit', async () => {
      const r = await adminApi('checkin', { code });
      target.innerHTML = r.error ? `<p role="alert">${esc(r.error)}</p>` : ticketSummary(r);
      root.querySelector('[role=status]').textContent = r.error
        ? 'Check-in refused.'
        : 'Checked in successfully.';
      root.querySelector('input').select();
    });
    return 'Valid ticket. Confirm the seats before check-in.';
  });
};

staffPages['/admin/sales'] = (root, { items }, access, reload) => {
  if (!items.length) {
    root.innerHTML = notice('No shows available for sale.');
    return;
  }
  root.innerHTML =
    selectField(
      'show',
      'Showtime',
      items.map((s) => [s.id, [s.show_date, s.time_label, s.title, s.name].join(' · ')]),
    ) + '<div class="sale"></div>';
  const show = root.querySelector('select'),
    area = root.querySelector('.sale');
  function setup() {
    const s = items[show.selectedIndex],
      layout = C.layout(s.rows, s.specs),
      request = crypto.randomUUID();
    area.parentElement.querySelector('.report-seat')?.remove();
    let seats = [];
    const tickets = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => [String(n), String(n)]);
    area.innerHTML = staffForm(
      'sell',
      `<p class="sale-show"><strong>${esc(s.title)}</strong> · ${esc(s.name)}<br>${esc(s.show_date)} · ${esc(s.time_label)}</p><div class="desk-fields">${selectField('adult', 'Adults', tickets, '1')}${selectField('child', 'Children', tickets, '0')}</div>
    <p>Choose adult seats first, then child seats. Up to eight per sale.</p>
    <button type="button" data-model>Interactive seat map</button><div class="map"><div class="seats"></div></div><div class="screen">SCREEN</div>
    <p class="desk-note">Standard · ${money(s.prices.S.adult)} / ${money(s.prices.S.child)}<br>Premium · ${money(s.prices.P.adult)} / ${money(s.prices.P.child)}</p>${extraFares(layout, s.prices)}
    <div class="desk-fields">${field('name', 'Name (optional)', '', 'maxlength="80"')}${field('phone', 'Phone (optional)', '', 'type="tel" maxlength="24"')}
    ${selectField('method', 'Payment received', [
      ['cash', 'Cash'],
      ['card', 'Card'],
    ])}</div>
    <p>This records a payment already received. No charge will be made.</p>
    <p class="quote" aria-live="polite"></p>`,
      'Record sale',
    );
    area.insertAdjacentHTML(
      'afterend',
      `<details class="report-seat"><summary>Report a damaged seat</summary><form>${selectField(
        'seat',
        'Seat',
        layout.map((x) => x.id),
      )}${field('reason', 'Reason', '', 'required maxlength="160"')}${submitButton('Request maintenance')}<p role="status"></p></form></details>`,
    );
    onSubmit(area.nextElementSibling, 'form', async (values) => {
      const r = await adminApi('maintenance', {
        id: s.hall_id,
        from: s.show_date,
        until: s.show_date,
        ...values,
      });
      return r.error || 'Sent to management.';
    });
    const form = area.querySelector('form'),
      map = form.querySelector('.seats'),
      submit = form.querySelector('button[type=submit]');
    const needed = () => +form.elements.adult.value + +form.elements.child.value;
    function paint() {
      while (seats.length > Math.min(8, needed())) {
        const group = C.group(layout, seats.at(-1));
        seats = seats.filter((x) => !group.includes(x));
      }
      map.innerHTML = seatButtons(layout, s.rows, seats, s.taken, false);
      const total = seats.reduce((sum, id, i) => {
        const type = layout.find((x) => x.id === id).type;
        return (
          sum +
          s.prices[type === 'W' ? 'S' : type][
            i < Number(form.elements.adult.value) ? 'adult' : 'child'
          ]
        );
      }, 0);
      form.querySelector('.quote').textContent =
        needed() > 8 || !needed()
          ? 'Choose 1–8 tickets.'
          : s.taken.length === layout.length
            ? 'Sold out'
            : seats.length +
              ' / ' +
              needed() +
              ' seats · ' +
              seats.join(', ') +
              ' · ' +
              money(total);
      submit.disabled = !needed() || seats.length !== needed();
    }
    map.onclick = (e) => {
      const id = e.target.closest('[data-seat]')?.dataset.seat;
      if (!id || form.dataset.busy) return;
      const group = C.group(layout, id);
      if (group.some((x) => seats.includes(x))) seats = seats.filter((x) => !group.includes(x));
      else if (seats.length + group.length <= needed() && !group.some((x) => s.taken.includes(x)))
        seats.push(...group);
      else return notify('Choose enough tickets for these seats.');
      paint();
    };
    form.querySelector('[data-model]').onclick = () =>
      staffSeatMap(
        s,
        () => seats,
        s.taken,
        (id) => {
          Array.from(map.querySelectorAll('[data-seat]'))
            .find((x) => x.dataset.seat === id)
            ?.click();
        },
      );
    form.onchange = paint;
    paint();
    onSubmit(area, '#sell', async (values) => {
      show.disabled = true;
      const r = await adminApi('sales', {
        ...values,
        adult: +values.adult,
        child: +values.child,
        seats,
        show: s.id,
        request,
      });
      if (r.error) {
        show.disabled = false;
        return r.error;
      }
      root.innerHTML = `<div class="print-ticket"><p class="eyebrow">CINESEAT · ADMISSION</p>${ticketSummary(r)}</div>
    <div class="row"><button class="play" id="print-ticket">Print ticket</button><button id="next-sale">New sale</button></div>`;
      root.querySelector('#print-ticket').onclick = () => window.print();
      root.querySelector('#next-sale').onclick = () => reload();
    });
  }
  show.onchange = setup;
  setup();
};
