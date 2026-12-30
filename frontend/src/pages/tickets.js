const ticketDate = (b) =>
  Date.parse(
    b.starts ||
      b.date +
        'T' +
        (calendarTime(b.time) || '000000').replace(/(..)(..)(..)/, '$1:$2:$3') +
        '+05:30',
  );
function bookingList(items) {
  const root = q('#booking-list');
  function section(b) {
    return b.status === 'cancelled'
      ? 'Cancelled'
      : b.status === 'checked_in' || ticketDate(b) < Date.now()
        ? 'Past'
        : 'Upcoming';
  }
  const tabs = ['Upcoming', 'Past', 'Cancelled'];
  function render(tab) {
    const rows = items
      .filter((b) => section(b) === tab)
      .sort((a, b) => (ticketDate(a) - ticketDate(b)) * (tab === 'Upcoming' ? 1 : -1));
    root.innerHTML = `<div class="pass-actions">${tabs.map((x) => `<button aria-pressed="${x === tab}" data-tab="${x}">${x} · ${items.filter((b) => section(b) === x).length}</button>`).join('')}</div><div class="pass-list">${rows.map((b) => `<article class="glass"><small>${esc(b.status)} · ${esc(b.code)}</small><h3>${esc(b.film)}</h3><p>${esc(b.date)} · ${esc(b.time)}<br>Seats ${esc(b.seats.join(', '))} · ${money(b.total)}</p><a href="/ticket/${encodeURIComponent(b.code)}">View ticket & manage</a></article>`).join('') || '<p>No bookings here yet.</p>'}</div>`;
    root.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => render(b.dataset.tab)));
  }
  render(tabs.find((tab) => items.some((b) => section(b) === tab)) || tabs[0]);
  if (location.hash === '#my-bookings') q('#my-bookings').scrollIntoView();
}
function passDialog(html) {
  const dialog = document.createElement('dialog');
  dialog.className = 'pass-dialog';
  dialog.innerHTML = `<form method="dialog"><button>Close</button></form>${html}<p role="alert"></p>`;
  app.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
  return dialog;
}
async function bookingRules() {
  const send = (data) => api('/api/ticket/settings', { cmd: 'policy', ...data });
  const r = await send({});
  if (r.error) return passDialog(esc(r.error));
  const dialog = passDialog(
    `<h2>Booking rules</h2><p>Minutes before showtime. One reschedule per test booking.</p><form id="rules">${hallNumber('cancel', 'Cancellation', r.cancel_min, 0, 10080)}${hallNumber('move', 'Reschedule', r.move_min, 0, 10080)}${hallNumber('seat', 'Change seats', r.seat_min, 0, 10080)}<button class="main">Save rules</button></form>`,
  );
  dialog.querySelector('#rules').onsubmit = async (e) => {
    e.preventDefault();
    const data = await send(Object.fromEntries(new FormData(e.target)));
    if (data.error) dialog.querySelector('[role=alert]').textContent = data.error;
    else dialog.close();
  };
}
function showPass(b, result) {
  const active = ['confirmed', 'paid'].includes(b.status),
    future = (t) => Date.parse(t) > Date.now();
  const movie = C.films.find((x) => x.id === b.filmId || x.title === b.film);
  const send = (cmd, args = {}) =>
    api('/api/ticket/' + encodeURIComponent(b.code), { cmd, ...args });
  const action = (key, label) => `<button data-pass="${key}">${label}</button>`;
  const ended = Date.now() > (Date.parse(b.ends) || ticketDate(b) + 10800000);
  staticPage(
    result && active ? 'Booking confirmed' : 'Your ticket',
    `<div class="pass-wrap">
 <div class="pass-sheet glass">
 <div class="pass-top">${movie ? `<img ${imageAttrs(movie)}>` : ''}<div><small>${esc(C.cinema || 'CineSeat')} · ${esc(b.status)}</small><h2>${esc(b.film)}</h2>${esc([b.format, b.audio].filter(Boolean).join(' · '))}<p>${esc(b.date)} · ${esc(b.time)} Colombo<br>${esc(b.hall)}</p><b id="until"></b></div></div>
 ${ticketSummary(b)}<p>${active && !ended ? 'Present this code at entry. Arrive 15 minutes early.' : 'This pass is no longer valid for admission.'}</p></div>
 <div class="pass-tools"><h2>Ticket options</h2><div class="pass-actions">
 ${active && !ended ? action('zoom', 'Show QR') + action('pdf', 'Download PDF') + action('image', 'Save image') + action('print', 'Print') + action('ics', 'Add to calendar') : ''}
 ${action('copy', 'Copy reference')}${navigator.share ? action('share', 'Share showtime') : ''}
 ${b.address ? `<a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address)}">Directions · ${esc(b.address)}</a>` : ''}
 ${result ? `<a href="/ticket/${encodeURIComponent(b.code)}">Open ticket</a>` : ''}
 <a href="/account#my-bookings">My Bookings</a></div>
 <details><summary>Booking history</summary>${[
   { kind: 'Booked', at: b.created },
   ...(b.changes || []),
   { kind: 'Checked in', at: b.checked },
   { kind: 'Cancelled', at: b.cancelledAt },
 ]
   .filter((event) => event.at)
   .map(
     (event) =>
       `<p>${esc(event.kind)} · ${new Date(event.at).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })}</p>`,
   )
   .join('')}</details>
 <h3>Manage booking</h3><p>${esc(b.payment === 'not_required' ? 'Test booking · No payment taken' : b.payment || b.status)}</p>
 <div class="pass-actions">${future(b.moveBy) ? action('move', 'Reschedule') : ''}${future(b.seatBy) ? action('seat', 'Change seats') : ''}${future(b.cancelBy) ? action('cancel', 'Cancel booking') : ''}
 ${active && b.emailEnabled ? action('email', 'Resend email') + (ticketDate(b) > Date.now() ? action('remind', b.reminders ? 'Turn off reminder' : 'Email reminders · 24h & 1h') : '') : ''}
 ${ended && b.status !== 'cancelled' ? action('rate', b.rating ? 'Rated ' + b.rating + '/5' : 'Rate experience') : ''}
 <a href="/movies/${encodeURIComponent(b.filmId || movie?.id || '')}">Book again</a>${b.support ? `<a href="mailto:${esc(b.support)}?subject=Booking%20${encodeURIComponent(b.code)}">Contact support</a>` : '<a href="/help">Help</a>'}</div>
 <p>${b.emailEnabled ? 'Email · ' + esc(b.mail || 'Not sent') : 'Email delivery is not configured.'}</p>
 <small>${[
   ['Reschedule', b.moveBy],
   ['Seat changes', b.seatBy],
   ['Cancellation', b.cancelBy],
 ]
   .filter((x) => x[1])
   .map(
     ([name, date]) =>
       name + ' until ' + new Date(date).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' }),
   )
   .join('<br>')}</small>
 <p id="pass-feedback" role="status"></p></div></div>`,
  );
  const receipt = q('.receipt'),
    qr = receipt.querySelector('.qr'),
    feedback = q('#pass-feedback');
  if (!active || ended) qr.remove();
  receipt.querySelector('h3').remove();
  receipt.querySelector('p').firstChild.remove();
  receipt.querySelector('p br')?.remove();
  const until = q('#until');
  function update() {
    const left = Math.ceil((ticketDate(b) - Date.now()) / 60000);
    if (!until.isConnected || !active || !(left > 0)) return;
    until.textContent = 'Starts in ' + Math.floor(left / 60) + 'h ' + (left % 60) + 'm';
    setTimeout(() => {
      if (until.isConnected) {
        until.textContent = '';
        if (ticketDate(b) <= Date.now()) ticketPage(result);
        else update();
      }
    }, 30000);
  }
  update();
  const download = (url, ext) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = b.code + '.' + ext;
    a.click();
  };
  q('.pass-tools').onclick = async (e) => {
    const button = e.target.closest('[data-pass]');
    if (!button) return;
    const cmd = button.dataset.pass;
    feedback.textContent = '';
    button.disabled = true;
    try {
      if (cmd === 'zoom') return passDialog(qr.outerHTML + '<b>' + esc(b.code) + '</b>');
      if (cmd === 'ics') return save_('ics', b);
      if (cmd === 'print') return window.print();
      if (cmd === 'share')
        return await navigator.share({
          title: b.film,
          text: [b.film, b.date, b.time, b.hall].join(' · '),
        });
      if (cmd === 'copy') {
        await navigator.clipboard.writeText(b.code);
        feedback.textContent = 'Reference copied';
        return;
      }
      if (cmd === 'image') {
        const canvas = document.createElement('canvas');
        canvas.width = 900;
        canvas.height = 1190;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#102437';
        ctx.fillRect(0, 0, 900, 1190);
        ctx.fillStyle = 'white';
        ctx.textAlign = 'center';
        ctx.font = 'bold 42px sans-serif';
        [
          'CineSeat',
          b.film,
          b.date + ' · ' + b.time + ' · ' + b.hall,
          'Seats ' + b.seats.join(', '),
          b.code,
        ].forEach((line, i) => ctx.fillText(line, 450, 90 + i * 83, 820));
        const code = qrcode(0, 'M');
        code.addData(b.code);
        code.make();
        const img = new Image();
        img.src = code.createDataURL(16, 64);
        await img.decode();
        ctx.fillStyle = 'white';
        ctx.fillRect(130, 480, 640, 640);
        ctx.drawImage(img, 130, 480, 640, 640);
        return download(canvas.toDataURL(), 'png');
      }
      if (cmd === 'move' || cmd === 'seat') return await changePass(b, cmd, send);
      if (
        cmd === 'cancel' &&
        !confirm(
          'Cancel ' +
            b.film +
            ' on ' +
            b.date +
            ' at ' +
            b.time +
            ' and release all seats? This test booking has no payment to refund.',
        )
      )
        return;
      const rating = cmd === 'rate' ? prompt('Rate your experience from 1 to 5') : null;
      if (cmd === 'rate' && !/^[1-5]$/.test(rating)) return;
      const r =
        cmd === 'cancel'
          ? await call('cancel', { code: b.code })
          : await send(cmd, { enabled: !b.reminders, rating });
      if (r.error) feedback.textContent = r.error;
      else if (cmd === 'pdf') download('data:application/pdf;base64,' + r.pdf, 'pdf');
      else if (cmd === 'email') feedback.textContent = 'Email queued. Check your inbox shortly.';
      else ticketPage(result);
    } catch {
      feedback.textContent = 'Could not finish. Refresh your ticket and try again.';
    } finally {
      button.disabled = false;
    }
  };
}
async function changePass(b, cmd, send) {
  await loadCatalogue();
  const same = cmd === 'seat',
    shows = C.shows.filter(
      (s) => s.film === b.filmId && (s.id === b.show) === same && ticketDate(s) > Date.now(),
    );
  if (!shows.length) return passDialog('No eligible showtimes available.');
  const dialog =
    passDialog(`<h2>${same ? 'Change seats' : 'Reschedule'}</h2><p>Original · ${esc(b.date)} ${esc(b.time)} · ${esc(b.seats.join(', '))}</p>
 <select aria-label="Screening">${shows.map((s, i) => `<option value="${i}">${esc([s.date, s.time, C.hallNames[s.hall], s.version].join(' · '))}</option>`).join('')}</select>
 <p>Choose ${b.seats.length} seats of the original categories (${esc(b.seatTypes)}). Your total stays ${money(b.total)}. No extra charge.</p>
 <div class="pass-map"></div><p id="chosen"></p><button class="main" disabled>Confirm change</button>`);
  const select = dialog.querySelector('select'),
    map = dialog.querySelector('.pass-map'),
    confirmButton = dialog.querySelector('.main'),
    note = dialog.querySelector('[role=alert]');
  select.onchange = async () => {
    const s = shows[select.value],
      chosen = [];
    map.textContent = 'Loading seats…';
    confirmButton.disabled = true;
    note.textContent = '';
    dialog.querySelector('#chosen').textContent = '';
    const status = await api('/api/taken?show=' + encodeURIComponent(s.id));
    if (s !== shows[select.value]) return;
    if (status.error || !status.open) {
      map.textContent = status.error || 'Sales closed';
      return;
    }
    const seats = C.seats(s.hall);
    map.innerHTML = seats
      .filter((t) => t.type !== 'X')
      .map(
        (t) =>
          `<button title="${esc(t.type)}" data-label="${esc(t.id)}" aria-pressed="false" ${status.taken.includes(t.id) && !(same && b.seats.includes(t.id)) ? 'disabled' : ''}>${esc(t.id)} · ${esc(t.type)}</button>`,
      )
      .join('');
    map.onclick = (e) => {
      const id = e.target.dataset.label;
      if (!id) return;
      const group = C.group(seats, id);
      if (chosen.includes(id)) group.forEach((x) => chosen.splice(chosen.indexOf(x), 1));
      else if (
        chosen.length + group.length <= b.seats.length &&
        group.every((x) => !status.taken.includes(x) || (same && b.seats.includes(x)))
      )
        chosen.push(...group);
      map
        .querySelectorAll('button')
        .forEach((el) => el.setAttribute('aria-pressed', chosen.includes(el.dataset.label)));
      dialog.querySelector('#chosen').textContent = 'New seats · ' + chosen.join(', ');
      confirmButton.disabled = chosen.length !== b.seats.length;
    };
    confirmButton.onclick = async () => {
      confirmButton.disabled = true;
      select.disabled = true;
      map.inert = true;
      const r = await send('move', {
        destination: s.id,
        from: b.show,
        seats: chosen,
        accepted: true,
      });
      if (r.error) {
        note.textContent = r.error;
        confirmButton.disabled = false;
        select.disabled = false;
        map.inert = false;
        return;
      }
      dialog.close();
      ticketPage(routePath() === '/booking/result');
    };
  };
  select.onchange();
}
