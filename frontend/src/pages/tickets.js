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
    root.innerHTML = `<div class="pass-actions">${tabs.map((x) => `<button aria-pressed="${x === tab}" data-tab="${x}">${x} · ${items.filter((b) => section(b) === x).length}</button>`).join('')}</div><div class="pass-list">${rows.map((b) => `<article class="glass"><small>${esc(b.status)} · ${esc(b.code)}</small><h3>${esc(b.film)}</h3><p>${esc(b.date)} · ${esc(b.time)}<br>Seats ${esc(b.seats.join(', '))} · ${money(b.total)}</p><a href="/ticket/${encodeURIComponent(b.code)}">View ticket & manage</a></article>`).join('') || '<p>No bookings here yet. <a href="/showtimes">Explore showtimes</a></p>'}</div>`;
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
 <div class="pass-top">${movie ? `<img ${imageAttrs(movie)}>` : ''}<div><small>${esc(b.cinema === 'Default Cinema' ? 'CineSeat' : b.cinema || C.cinema || 'CineSeat')} · ${esc(b.status)}</small><h2>${esc(b.film)}</h2>${esc([b.format, b.audio].filter(Boolean).join(' · '))}<p>${esc(b.date)} · ${esc(b.time)} Colombo<br>${esc(b.hall)}</p><b id="until"></b></div></div>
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
 <h3>Manage booking</h3><p>${esc(b.simulation ? 'Test payment · ' + b.simulation + ' · No money taken' : b.payment === 'not_required' ? 'Test booking · No payment taken' : b.payment || b.status)}</p>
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
  const same = cmd === 'seat',
    types = b.seatTypes.split(',').map((t) => t.trim()),
    need = types.length,
    premium = same && need === 1 && types[0] === 'S' && b.simulation === 'success';
  let upgrade = 0;
  const date = (s) =>
    new Date(ticketDate(s)).toLocaleString('en-GB', {
      timeZone: 'Asia/Colombo',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  const movie = C.films.find((x) => x.id === b.filmId);
  const dialog =
    passDialog(`<header>${movie ? `<img ${imageAttrs(movie)}>` : ''}<div><h2>${same ? 'Change seats' : 'Reschedule'}</h2><strong>${esc(b.film)}</strong><small>${date(b)} · ${esc(b.hall)} · ${esc(b.seats.join(', '))}</small></div></header>
 <nav></nav><section class="swap-body">Checking availability…</section><footer></footer>`);
  dialog.classList.add('swap');
  dialog.setAttribute('aria-label', same ? 'Change seats' : 'Reschedule');
  const find = (s) => dialog.querySelector(s),
    body = find('.swap-body'),
    footer = find('footer'),
    error = find('[role=alert]');
  footer.before(error);
  let show,
    selected = [],
    status,
    map,
    stage,
    hold,
    expires,
    busy = false,
    epoch = 0,
    polling = false,
    choices = [];
  const current = same ? b.seats : [];
  const available = (s) => api('/api/taken?show=' + encodeURIComponent(s.id));
  const unchanged = () =>
    same && selected.length === need && selected.every((id) => current.includes(id));
  const action = (key, label) => `<button data-action="${key}">${label}</button>`;
  function go(n) {
    epoch++;
    stage = n;
    map?.destroy();
    map = null;
    error.textContent = '';
    body.replaceChildren();
    footer.replaceChildren();
    find('nav').innerHTML = same
      ? ''
      : ['Showtime', 'Seats', 'Review']
          .map((v, i) => `<span class="${i + 1 === stage ? 'on' : ''}">${i + 1}. ${v}</span>`)
          .join('');
  }
  async function release() {
    const old = hold;
    hold = null;
    if (old) await send('release', { hold: old });
  }
  const timer = setInterval(() => {
    if (!dialog.isConnected) {
      clearInterval(timer);
      map?.destroy();
      if (hold && !busy) release();
      return;
    }
    if (hold && !busy) {
      const seconds = Math.max(0, Math.ceil((expires - Date.now()) / 1000));
      find('.remaining').textContent =
        'Held ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
      if (!seconds) {
        hold = null;
        selected = [];
        pickSeats();
        error.textContent = 'Replacement hold expired. Your original seats are safe.';
      }
    }
  }, 500);
  const refresh = setInterval(() => {
    if (!dialog.isConnected) return clearInterval(refresh);
    if (stage === 2 && !busy) sync();
  }, 8000);
  dialog.addEventListener('close', () => {
    epoch++;
    map?.destroy();
    clearInterval(timer);
    clearInterval(refresh);
    if (!busy) release();
  });
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  function lock(value) {
    busy = value;
    body.inert = value;
    footer.inert = value;
    find('form button').disabled = value;
  }
  function times() {
    go(1);
    body.innerHTML =
      '<h3>Choose a new showtime</h3>' +
      choices
        .map(
          (s, i) =>
            `<button class="swap-show" data-show="${i}"><strong>${date(s)} · ${esc(C.hallNames[s.hall])}</strong><small>${esc(s.version)} · <span>Checking seats…</span></small></button>`,
        )
        .join('');
    footer.innerHTML = 'One reschedule per booking · Same ticket price';
    const version = epoch;
    const queue = Array.from(body.querySelectorAll('[data-show]'));
    async function load() {
      while (queue.length && version === epoch && dialog.open) {
        const btn = queue.shift(),
          s = choices[btn.dataset.show],
          r = await available(s);
        const free = C.seats(s.hall).filter((t) => !r.taken.includes(t.id));
        const fits = types.every(
          (t) => free.filter((x) => x.type === t).length >= types.filter((x) => x === t).length,
        );
        btn.disabled = !r.error && (!r.open || !fits);
        btn.querySelector('span').textContent = r.error
          ? 'Retry'
          : !r.open
            ? 'Closed'
            : !fits
              ? 'No matching seats'
              : free.length + ' seats available';
      }
    }
    load();
    load();
  }
  async function sync() {
    if (polling === epoch + 1) return;
    polling = epoch + 1;
    const before = hold;
    const version = epoch,
      r = await available(show);
    if (version === epoch) polling = false;
    if (version !== epoch || busy || before !== hold || !dialog.open) return;
    if (r.error || !r.open) {
      error.textContent = r.error || 'Sales closed. Your original ticket is unchanged.';
      status = null;
      find('[data-action=next]').disabled = true;
      return;
    }
    if (!status && error.textContent !== 'Replacement hold expired. Your original seats are safe.')
      error.textContent = '';
    const own = (x) => current.includes(x) || (hold && selected.includes(x) && r.held?.includes(x));
    status = {
      ...r,
      taken: r.taken.filter((x) => !own(x)),
      held: r.held?.filter((x) => !own(x)),
    };
    if (
      selected.some(
        (id) =>
          status.taken.includes(id) || (hold && !current.includes(id) && !r.held?.includes(id)),
      )
    ) {
      release();
      selected = [];
      error.textContent = 'A selected seat is unavailable. Choose again.';
    }
    paint();
  }
  function valid(t) {
    return (
      status &&
      (types.includes(t.type) || (premium && t.type === 'P')) &&
      !status.taken.includes(t.id)
    );
  }
  function paint() {
    map?.update(selected, status, valid);
    find('.new-seats').textContent = selected.join(', ') || 'Choose ' + need;
    find('[data-action=next]').disabled = !hold || unchanged();
  }
  function comparison() {
    footer.innerHTML = `<div><small>Current → New</small>${esc(b.seats.join(', '))} → <b class="new-seats">${esc(selected.join(', '))}</b></div><div><span class="charge"><small>No extra charge</small>${money(b.total)}</span> · <span class="remaining"></span></div>
 ${stage === 3 ? action('edit', 'Edit seats') : same ? action('keep', 'Keep current seat' + (need > 1 ? 's' : '')) : action('back', 'Back')}
 <button class="main" data-action="next" disabled>${stage === 3 ? 'Confirm reschedule' : same ? 'Confirm seat change' : 'Review changes'}</button>`;
  }
  async function choose(ids) {
    if (busy || !status) return;
    const layout = C.seats(show.hall),
      remaining = types.slice();
    for (const id of ids) {
      const seat = layout.find((t) => t.id === id),
        i = remaining.indexOf(seat?.type);
      if (!seat || !valid(seat) || (i < 0 && !(premium && seat.type === 'P' && remaining.length))) {
        error.textContent = 'Choose seats matching your ticket categories.';
        return;
      }
      remaining.splice(i, 1);
    }
    lock(true);
    error.textContent = '';
    await release();
    selected = ids;
    upgrade = 0;
    find('.charge').innerHTML = '<small>No extra charge</small>' + money(b.total);
    if (ids.length === need && !unchanged()) {
      const r = await send('hold', {
        from: b.show,
        original: b.seats,
        destination: show.id,
        seats: ids,
      });
      if (!dialog.open || !dialog.isConnected) {
        if (r.hold) send('release', { hold: r.hold });
        return;
      }
      if (r.error) {
        selected = [];
        error.textContent = r.error;
      } else {
        hold = r.hold;
        upgrade = r.upgrade || 0;
        if (upgrade)
          find('.charge').innerHTML =
            '<label>Test upgrade +' +
            money(upgrade) +
            ' · No charge<select name="upgrade"><option value="success">Success</option><option value="pending">Pending</option><option value="failed">Failed</option><option value="cancelled">Cancel upgrade</option></select></label>';
        expires = Date.now() + Date.parse(r.expires) - Date.parse(r.now);
      }
    } else if (unchanged()) error.textContent = 'Choose a different seat to continue.';
    find('.remaining').textContent = '';
    lock(false);
    paint();
    if (!hold) sync();
  }
  function toggle(id) {
    if (!status) return;
    const layout = C.seats(show.hall),
      group = C.group(layout, id);
    if (selected.includes(id)) return choose(selected.filter((x) => !group.includes(x)));
    let keep = selected.slice();
    if (premium) keep = [];
    if (keep.length === need) {
      const type = layout.find((x) => x.id === id)?.type;
      const replace = keep.find((x) => layout.find((t) => t.id === x)?.type === type);
      if (replace) keep = keep.filter((x) => !C.group(layout, replace).includes(x));
    }
    choose([...keep, ...group]);
  }
  async function pickSeats(preserve = false) {
    go(2);
    status = null;
    if (!preserve) selected = [];
    body.innerHTML = `<p>${date(show)} · ${esc(C.hallNames[show.hall])} · ${esc(show.version)}</p>
 <strong>Choose ${need} ${esc([...new Set(types)].map((t) => hallTypes[t] + (new Set(types).size > 1 ? ' × ' + types.filter((x) => x === t).length : '')).join(', '))} seat${need === 1 ? '' : 's'}</strong>
 ${premium ? '<small>Or select a Premium seat to test an upgrade.</small>' : ''}<div class="swap-suggest">${['Best available', 'Centre', 'Aisle', 'Front', 'Back', ...(need > 1 ? ['Together'] : [])].map((x) => `<button data-pref="${x}">${x}</button>`).join('')}</div>
 <div class="hm"></div><small class="swap-key">${same ? '<b>● Current</b> · ' : ''}<em>✓ New</em> · Available · Grey booked · Orange held · Red maintenance</small>
 <small>Your original seats stay booked until you confirm.</small>`;
    comparison();
    map = mountHallMap(find('.hm'), show, b.film, current, toggle);
    await sync();
    if (
      !same &&
      status &&
      stage === 2 &&
      b.seats.every((id) => C.seats(show.hall).some((t) => t.id === id && valid(t)))
    ) {
      const button = document.createElement('button');
      button.textContent = 'Use ' + b.seats.join(', ');
      button.onclick = () => choose(b.seats.slice());
      find('.swap-suggest').prepend(button);
    }
  }
  dialog.onclick = async (e) => {
    const btn = e.target.closest('button');
    if (!btn || busy) return;
    if (btn.dataset.show !== undefined) {
      show = choices[btn.dataset.show];
      return pickSeats();
    }
    if (btn.dataset.pref && status) {
      const ids = seatSuggestion(
        C.seats(show.hall),
        C.halls[show.hall],
        types,
        valid,
        current,
        btn.dataset.pref,
      );
      if (!ids) {
        error.textContent =
          'No matching adjacent seats. Select seats individually or try another time.';
        return;
      }
      await choose(ids);
      map?.centre(ids[0]);
      return;
    }
    const key = btn.dataset.action;
    if (key === 'keep') return dialog.close();
    if (key === 'edit') return pickSeats(true);
    if (key === 'back') {
      lock(true);
      await release();
      lock(false);
      return times();
    }
    if (key !== 'next' || !hold || expires <= Date.now()) return;
    if (stage === 2 && !same) {
      go(3);
      body.innerHTML = `<h3>Review your change</h3>${[b, show].map((s, i) => `<article><small>${i ? 'New' : 'Original'}</small><strong>${date(s)} · ${esc(i ? C.hallNames[s.hall] : b.hall)}</strong><p>${esc(i ? s.version : [b.format, b.audio].filter(Boolean).join(' · '))} · Seats ${esc((i ? selected : b.seats).join(', '))}</p></article>`).join('')}
 <label><input type="checkbox"> I accept this change and understand I can only reschedule once.</label>`;
      comparison();
      find('input').onchange = (e) => (find('[data-action=next]').disabled = !e.target.checked);
      return;
    }
    lock(true);
    const r = await send('move', {
      upgrade,
      outcome: find('[name=upgrade]')?.value,
      from: b.show,
      original: b.seats,
      destination: show.id,
      seats: selected,
      accepted: true,
      hold,
    });
    if (r.simulation) {
      lock(false);
      if (r.simulation === 'cancelled') {
        hold = null;
        dialog.close();
        notify('Upgrade cancelled. Original ticket kept.');
        return;
      }
      error.textContent =
        'Test upgrade ' + r.simulation + '. Original ticket kept. Choose a result and retry.';
      return;
    }
    if (r.error) {
      lock(false);
      error.textContent = r.error + ' Refresh your ticket before retrying.';
      return;
    }
    hold = null;
    dialog.close();
    await ticketPage(routePath() === '/booking/result');
    notify('Ticket updated · ' + b.seats.join(', ') + ' → ' + selected.join(', '));
  };
  try {
    await loadCatalogue();
  } catch {
    error.textContent = 'Could not refresh showtimes. Close and try again.';
    body.textContent = '';
    return;
  }
  if (!dialog.open) return;
  choices = C.shows.filter(
    (s) =>
      s.film === b.filmId &&
      (s.id === b.show) === same &&
      ticketDate(s) > Date.now() + (same ? 0 : Math.max(0, ticketDate(b) - Date.parse(b.moveBy))),
  );
  if (!choices.length) {
    body.textContent = 'No eligible showtimes available. Your original ticket stays booked.';
    return;
  }
  if (same) {
    show = choices[0];
    pickSeats();
  } else times();
}
