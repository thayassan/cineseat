// Platform-wide state lives only while this page is open.
async function platformConsole() {
  if (cinemaSlug) return location.replace('/super-admin');
  const cancelled = location.search === '?cancelled';
  if (location.search) history.replaceState({}, '', '/super-admin');
  document.title = 'Super admin · CineSeat';
  nav('');
  const path = '/api/super-admin';
  const active = () => routePath() === '/super-admin';
  const exit = async () => {
    const result = await call('logout');
    if (!result.error || result.status === 401) location.replace('/super-admin');
    else notify(result.error);
  };
  function login(message = '') {
    const card = authCard(
      'Super admin sign in',
      `<p>Use your authorized platform account and authenticator.</p>
   <form method="post">${emailField(true)}<label>Password<input name="password" type="password" required maxlength="128" autocomplete="current-password"></label>
   <button class="play">Sign in</button></form><div class="auth-or">or</div>${googleButton}`,
      true,
      message,
    );
    card.querySelector('.eyebrow').textContent = 'CineSeat platform';
    connectGoogle(card, true);
    authForm(card, async (values) => {
      const r = await call('password', values);
      if (r.error || !card.isConnected) return r;
      platformConsole();
    });
  }
  function challenge(r) {
    if (r.step === 'mfa') {
      const card = authCard(
        'Verify your account',
        '<div class="factor">Checking authenticator…</div><button class="link" id="pa-exit">Sign out</button>',
      );
      q('#pa-exit').onclick = exit;
      return configureFactor(card, platformConsole);
    }
    if (r.status === 401 || ['signin', 'expired'].includes(r.step))
      return login(
        r.step ? 'Please sign in again.' : cancelled ? 'Google sign-in was cancelled.' : '',
      );
    const denied = r.status === 403;
    const card = authCard(
      denied ? 'Access restricted' : 'Dashboard unavailable',
      `<p>${esc(r.error)}</p><button class="play">${denied ? 'Sign out and switch accounts' : 'Retry'}</button>`,
    );
    card.querySelector('button').onclick = denied ? exit : platformConsole;
  }
  let data,
    tab = 'Cinemas',
    filter = 'all',
    query = '',
    selected = '',
    timeout;
  const labels = {
    extend: 'Extend trial',
    manual: 'Manual renewal',
    complimentary: 'Grant free access',
    assign: 'Change plan',
    package: 'Edit plan',
    approve: 'Approve',
    reject: 'Reject',
    pause: 'Pause sales',
    resume: 'Resume sales',
    archive: 'Archive',
    restore: 'Restore',
  };
  const reasons = {
    approve: 'The owner can list this cinema. This does not enable payments or extend access.',
    reject: 'Remove this cinema from the directory and pause new online and counter sales.',
    pause: 'Stop new online and counter sales. The access period keeps running.',
    resume: 'Remove the sales hold. Expiry and review restrictions still apply.',
    archive: 'Unlist this cinema and stop new sales. The staff workspace stays accessible.',
    restore: 'Restore the workspace to the active list. Previous sales restrictions still apply.',
    extend: 'Extra days start from the later of today or the trial end.',
    manual: 'Extend access manually without charging the cinema or recording payment.',
    complimentary: 'Add free access after the current period, or from today if expired.',
    assign: 'New limits apply immediately. Existing staff, halls and tickets are kept.',
    package:
      'Applies to all cinemas assigned this plan. Prices remain private. Blank limits mean unlimited.',
  };
  const when = (d, time = false) =>
    d
      ? new Date(d).toLocaleString('en-GB', {
          timeZone: 'Asia/Colombo',
          dateStyle: 'medium',
          ...(time ? { timeStyle: 'short' } : {}),
        })
      : 'No expiry';
  const remaining = (c) => Math.ceil((Date.parse(c.deadline) - Date.parse(data.now)) / 86400000);
  const paused = (c) =>
    !c.active ||
    c.suspended ||
    c.archived ||
    c.review === 'rejected' ||
    ['expired', 'off'].includes(c.mode);
  const soon = (c) => !c.archived && remaining(c) > 0 && remaining(c) <= 7;
  const filters = {
    all: (c) => !c.archived,
    trial: (c) => !c.archived && c.status === 'Trial',
    soon,
    paused: (c) => !c.archived && paused(c),
    pending: (c) => !c.archived && c.review === 'pending',
    subscription: (c) => !c.archived && ['Manual', 'Prepaid', 'Complimentary'].includes(c.status),
    archive: (c) => c.archived,
  };
  const sales = (c) =>
    c.archived
      ? 'Archived'
      : c.review === 'rejected'
        ? 'Rejected'
        : paused(c)
          ? c.mode === 'off' && !c.suspended
            ? 'Online off'
            : 'Paused'
          : c.mode === 'demo'
            ? 'Test sales'
            : c.mode === 'sandbox'
              ? 'PayHere test'
              : 'Live sales';
  const venue = (id) => data.cinemas.find((c) => c.id === id);
  const pill = (label, kind = '') => `<span class="pa-tag ${kind}">${esc(label)}</span>`;
  const counts = (name) => data.cinemas.filter(filters[name]).length;
  const total = (n, label) => `${n} ${label}${n === 1 ? '' : 's'}`;
  const actionButton = (action, text = labels[action]) =>
    `<button type="button" data-act="${action}" ${['archive', 'reject', 'pause'].includes(action) ? 'class="pa-danger"' : ''}>${esc(text)}</button>`;
  const sections = { Cinemas: 'movies', Plans: 'list', Reminders: 'bell', Activity: 'clock' };
  const accountNames = (c) =>
    (c.owners || []).map((o) => [o.name, o.email].filter(Boolean).join(' · ')).join(', ');
  const dialog = document.createElement('dialog');
  dialog.className = 'pa-modal';
  dialog.setAttribute('aria-labelledby', 'pa-modal-title');
  const initial = document.createElement('p');
  initial.className = 'opening';
  initial.textContent = 'Checking platform access…';
  app.replaceChildren(initial);
  const valid = () => active() && (initial.isConnected || dialog.isConnected);
  function lock() {
    if (!valid()) return;
    document.querySelector('dialog.auth-card')?.close();
    dialog.close();
    data = null;
    login('Your dashboard locked after 30 minutes. Sign in again.');
  }
  async function reload(message = '') {
    const r = await api(path);
    if (!valid()) return;
    if (r.error) {
      dialog.close();
      return challenge(r);
    }
    clearTimeout(timeout);
    timeout = setTimeout(lock, 1800000);
    data = r;
    render();
    if (message) notify(message);
  }
  function render() {
    app.innerHTML = `<section class="pa" aria-label="Super admin">
   <div class="pa-top"><div class="pa-title"><a class="staff-brand" href="/">${icon('ticket')}CineSeat</a><strong>Super admin</strong></div>
   <div class="pa-actions"><a href="/admin">Cinema dashboard ${icon('arrow')}</a><button id="pa-exit">Sign out</button></div></div>
   <div class="pa-tabs">${Object.entries(sections)
     .map(
       ([key, symbol]) =>
         `<button data-tab="${key}" aria-pressed="${key === tab}">${icon(symbol)}${key}</button>`,
     )
     .join('')}</div>
   <div class="pa-heading"><div><h1>${{ Cinemas: 'Registered cinemas', Plans: 'Subscription plans', Reminders: 'Email reminders', Activity: 'Activity log' }[tab]}</h1>
   <small>Colombo time · ${when(data.now, true)}</small></div><button id="pa-reload">${icon('refresh')}Refresh</button></div>
   <div id="pa-panel"></div></section>`;
    app.append(dialog);
    q('#pa-reload').onclick = () => reload('Dashboard updated.');
    q('#pa-exit').onclick = exit;
    for (const button of app.querySelectorAll('[data-tab]'))
      button.onclick = () => {
        tab = button.dataset.tab;
        render();
        q('[data-tab="' + tab + '"]').focus({ preventScroll: true });
      };
    ({ Cinemas: directory, Plans: plans, Reminders: remindersView, Activity: activity })[tab](
      q('#pa-panel'),
    );
  }
  function directory(panel) {
    panel.innerHTML = `<div class="pa-metrics">${[
      ['all', 'Cinemas', 'movies'],
      ['trial', 'Free trials', 'calendar'],
      ['soon', 'Due in 7 days', 'clock'],
      ['paused', 'Sales paused', 'pause'],
    ]
      .map(
        ([id, name, sym]) =>
          `<button class="pa-stat" aria-pressed="${filter === id}" data-filter="${id}"><span>${icon(sym)}${name}</span><strong>${counts(id)}</strong></button>`,
      )
      .join('')}</div>
  <section class="pa-card"><div class="pa-tools"><label>${icon('search')}<input id="pa-query" type="search" value="${esc(query)}" placeholder="Search cinemas or owners" aria-label="Search cinemas"></label>
   <select aria-label="Filter cinemas" id="pa-filter">${[
     ['all', 'All current'],
     ['pending', 'Needs review'],
     ['trial', 'Free trials'],
     ['subscription', 'Subscriptions'],
     ['soon', 'Due within 7 days'],
     ['paused', 'Sales paused'],
     ['archive', 'Archived'],
   ]
     .map(
       ([id, label]) =>
         `<option value="${id}" ${filter === id ? 'selected' : ''}>${label} (${counts(id)})</option>`,
     )
     .join('')}</select></div>
  <div id="pa-list"></div></section>`;
    const update = (value) => {
      filter = value;
      selected = '';
      directory(panel);
    };
    q('#pa-filter').onchange = (e) => update(e.target.value);
    for (const b of panel.querySelectorAll('[data-filter]'))
      b.onclick = () => {
        query = '';
        update(b.dataset.filter);
      };
    q('#pa-query').oninput = (e) => {
      query = e.target.value;
      listRows();
    };
    listRows();
  }
  function listRows() {
    const list = q('#pa-list');
    const rows = data.cinemas.filter(
      (c) =>
        filters[filter](c) &&
        [c.name, c.slug, accountNames(c)]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    );
    list.innerHTML = rows.length
      ? `<div class="pa-row pa-labels"><span>Cinema</span><span>Access</span><span>Ends</span><span>Sales</span></div>` +
        rows
          .map(
            (c) => `<article>
   <button class="pa-row" data-id="${c.id}" aria-expanded="${selected === c.id}">
    <span><b>${esc(c.name)}</b><small>${c.review === 'pending' ? 'Needs review · ' : ''}${esc(c.slug)}</small></span>
    <span>${pill(c.exempt ? 'Exempt' : c.status, soon(c) ? 'warm' : c.status === 'Expired' ? 'stop' : '')}<small>${esc(c.package)}</small></span>
    <span>${when(c.deadline)}${soon(c) ? `<small class="warm">${total(remaining(c), 'day')} left</small>` : ''}</span>
    <span class="${paused(c) ? 'stop' : ''}">${sales(c)}</span>${icon('right')}</button>
    ${selected === c.id ? details(c) : ''}</article>`,
          )
          .join('')
      : '<p class="pa-empty" role="status">No cinemas match this view.</p>';
    list.querySelectorAll('[data-id]').forEach(
      (b) =>
        (b.onclick = () => {
          selected = selected === b.dataset.id ? '' : b.dataset.id;
          listRows();
          q('[data-id="' + b.dataset.id + '"]').focus({ preventScroll: true });
        }),
    );
    list
      .querySelectorAll('[data-act]')
      .forEach((b) => (b.onclick = () => change(b.dataset.act, venue(selected))));
  }
  function details(c) {
    const tasks = [
      ['Hall', c.halls],
      ['Film', c.films],
      ['Show', c.shows],
    ];
    const actions = c.exempt
      ? []
      : c.archived
        ? ['restore']
        : [
            ...(c.review !== 'approved' ? ['approve'] : []),
            ...(['Trial', 'Expired'].includes(c.status) ? ['extend'] : []),
            'assign',
            'manual',
            'complimentary',
            c.suspended ? 'resume' : 'pause',
            ...(c.review !== 'rejected' ? ['reject'] : []),
            'archive',
          ];
    return `<div class="pa-detail">
  <div class="pa-actions"><b>${esc(c.name)}</b>${pill(c.listed || c.exempt ? 'Listed' : 'Unlisted')}<a href="${esc(cinemaPath('/', c.slug))}" target="_blank" rel="noopener">Open cinema ${icon('arrow')}</a></div>
  ${(c.owners || []).map((o) => `<div class="pa-actions">${icon('account')}${esc(o.name || 'Owner')} <a href="mailto:${esc(encodeURIComponent(o.email))}">${esc(o.email)}</a>${esc(o.phone)}</div>`).join('')}
  <dl>${[
    ['Registered', when(c.created)],
    ['Last staff access', c.lastSeen ? when(c.lastSeen, true) : 'No activity'],
    ['Staff', c.staff],
    ['Halls', c.halls],
    ['Bookings', c.bookings],
    ['Paid ticket value', money(c.salesValue)],
    ['Access ends', when(c.deadline, true)],
    ['Review', c.review || 'Exempt'],
  ]
    .map(([key, v]) => `<div><dt>${key}</dt><dd>${esc(String(v))}</dd></div>`)
    .join('')}</dl>
  <div class="pa-actions"><b>Setup · ${tasks.filter((t) => t[1]).length}/3</b>${tasks.map(([name, n]) => pill(n ? name + ' added' : name + ' pending', n ? '' : 'warm')).join('')}</div>
  ${c.exempt ? '<small>Original cinema · Permanently exempt from subscriptions and expiry.</small>' : `<div class="pa-actions">${actions.map((a) => actionButton(a, a === 'extend' && c.status === 'Expired' ? 'Restart trial' : labels[a])).join('')}</div>`}</div>`;
  }

  function plans(panel) {
    panel.innerHTML = `<p>${data.renewals ? 'Gateway pricing is configured separately.' : 'Paid renewals are off. Prices are private drafts.'} Manual renewals and complimentary access never charge the cinema.</p>
   <div class="pa-plans">${data.packages
     .map(
       (
         k,
         i,
       ) => `<article class="pa-card"><small>${total(data.cinemas.filter((c) => c.package === k.name).length, 'cinema')}</small><h2>${esc(k.name)}</h2>
    <p>${k.price ? money(k.price) + ' / month' : 'No price set'}</p>
    <ul>${[k.halls ? total(k.halls, 'hall') : 'Unlimited halls', k.staff ? k.staff + ' staff' : 'Unlimited staff', k.map3d ? '2D and 3D seats' : '2D seats', k.branding ? 'Custom branding' : 'Standard branding', k.reports ? 'Reports enabled' : 'Reports disabled'].map((s) => `<li>${s}</li>`).join('')}</ul>
    <button data-package="${i}">${icon('settings')}Edit plan</button></article>`,
     )
     .join('')}</div>
    <p>Unassigned cinemas retain full trial features. Change a cinema’s plan from its registration details.</p>`;
    panel
      .querySelectorAll('[data-package]')
      .forEach((b) => (b.onclick = () => change('package', data.packages[b.dataset.package])));
  }
  function remindersView(panel) {
    const names = {
      welcome: 'Welcome',
      week: '7 days left',
      three: '3 days left',
      tomorrow: '1 day left',
      expired: 'Access expired',
    };
    panel.innerHTML = `<p>${data.mailEnabled ? 'Sender configured. Delivery retries run automatically.' : 'Email delivery is off. Configure the Resend API key and verified plan sender on the server.'}</p>
   <section class="pa-card"><div class="pa-summary"><h2>Owner notifications</h2><small>Welcome · 7 days · 3 days · 1 day · Expiry</small></div>
   ${
     data.mail
       .map((m) => {
         const state = m.sent
           ? 'Sent'
           : m.paused
             ? 'On hold'
             : !data.mailEnabled
               ? 'Sender needed'
               : m.attempts >= 8
                 ? 'Delivery failed'
                 : m.attempts
                   ? 'Retrying'
                   : Date.parse(m.due) > Date.parse(data.now)
                     ? 'Scheduled'
                     : 'Queued';
         return `<div class="pa-entry"><div><strong>${esc(venue(m.org)?.name)}</strong><small>${names[m.kind]} · ${when(m.sent || m.due, true)}</small></div>${pill(state, state === 'Sent' || state === 'Scheduled' ? '' : 'warm')}</div>`;
       })
       .join('') || '<p class="pa-empty">No upcoming reminders.</p>'
   }</section>`;
  }
  function activity(panel) {
    const names = {
      deadline: 'End date',
      trial: 'Trial ends',
      grantEnd: 'Granted through',
      grantKind: 'Access type',
      review: 'Review',
      listed: 'Listed',
      package: 'Plan',
      suspended: 'Suspended',
      archived: 'Archived',
      halls: 'Halls',
      staff: 'Staff',
      price: 'Draft price',
      map3d: '3D map',
      branding: 'Branding',
      reports: 'Reports',
      status: 'Access',
    };
    const value = (k, v) =>
      v == null
        ? '—'
        : typeof v === 'boolean'
          ? v
            ? 'Yes'
            : 'No'
          : ['deadline', 'trial', 'grantEnd'].includes(k)
            ? when(v, true)
            : String(v);
    panel.innerHTML = `<section class="pa-card"><div class="pa-summary"><h2>Latest changes</h2><small>Most recent 200 actions</small></div>${
      data.events
        .map(
          (
            e,
          ) => `<div class="pa-entry"><div><strong>${esc(venue(e.target)?.name || e.package)} · ${esc(labels[e.action])}</strong><small>${esc(e.actor || 'Former admin')} · ${when(e.occurred, true)}</small><p>${esc(e.reason)}</p>
    ${Object.keys(names)
      .filter((k) => e.previous[k] !== e.current_state[k])
      .map(
        (k) =>
          `<small>${names[k]} · ${esc(value(k, e.previous[k]))} → ${esc(value(k, e.current_state[k]))}</small>`,
      )
      .join('')}</div></div>`,
        )
        .join('') || '<p class="pa-empty">Changes will appear here with a reason and timestamp.</p>'
    }</section>`;
  }
  function change(action, item) {
    const edit = action === 'package';
    let fields = '';
    if (edit) {
      fields = `<div class="pa-fields">${[
        ['halls', 'Hall limit'],
        ['staff', 'Staff limit'],
        ['price', 'Draft monthly price (LKR)'],
      ]
        .map(([k, name]) =>
          field(
            k,
            name,
            item[k] ?? '',
            `type="number" min="1" max="${k === 'price' ? 99999999 : 5000}" placeholder="${k === 'price' ? 'Unpublished' : 'Unlimited'}"`,
          ),
        )
        .join('')}</div>
    <div class="pa-actions">${[
      ['map3d', '3D seats'],
      ['branding', 'Branding'],
      ['reports', 'Reports'],
    ]
      .map(
        ([k, label]) =>
          `<label class="pa-check"><input type="checkbox" name="${k}" ${item[k] ? 'checked' : ''}>${label}</label>`,
      )
      .join('')}</div>`;
    } else if (action === 'extend') {
      fields =
        selectField(
          'days',
          'Extra time',
          [
            ['7', '7 days'],
            ['14', '14 days'],
            ['30', '30 days'],
            ['custom', 'Custom end date'],
          ],
          '7',
        ) +
        '<label hidden>Last day of access (Colombo)<input name="until" type="date" disabled></label>';
    } else if (action === 'assign') {
      fields = selectField(
        'package',
        'Subscription plan',
        data.packages.map((k) => [k.name, k.name]),
        item.package,
      );
    } else if (['manual', 'complimentary'].includes(action)) {
      fields = selectField(
        'months',
        'Additional access',
        [1, 3, 6, 12].map((m) => [String(m), total(m, 'month')]),
        '1',
      );
    }
    dialog.innerHTML = `<form method="post"><div class="pa-heading"><div><small>${esc(item.name)}</small><h2 id="pa-modal-title">${action === 'extend' && item.status === 'Expired' ? 'Restart trial' : labels[action]}</h2></div><button type="button" aria-label="Close" class="circle">${icon('close')}</button></div>
   <p>${reasons[action]}</p>${fields}
   <div class="pa-impact" aria-live="polite"></div>
   <label>Reason for change<textarea name="reason" minlength="4" maxlength="240" required placeholder="Recorded in the activity log"></textarea></label>
   <small>Existing tickets and check-in stay available.</small><p role="status"></p>
   <div class="pa-actions"><button type="button" id="pa-cancel">Cancel</button><button type="submit" class="play">Confirm change</button></div></form>`;
    const form = dialog.querySelector('form'),
      f = form.elements;
    const impact = () => {
      let text = '';
      if (action === 'extend') {
        const custom = f.days.value === 'custom';
        f.until.disabled = !custom;
        f.until.required = custom;
        f.until.parentElement.hidden = !custom;
        text = custom
          ? 'Access ends at 11:59 PM on the selected date.'
          : 'New trial end · ' +
            when(
              Math.max(Date.parse(data.now), Date.parse(item.trial)) +
                Number(f.days.value) * 86400000,
              true,
            );
      } else if (f.months) {
        const d = new Date(Math.max(Date.parse(data.now), Date.parse(item.deadline)) + 19800000);
        const day = d.getUTCDate();
        d.setUTCDate(1);
        d.setUTCMonth(d.getUTCMonth() + Number(f.months.value) + 1);
        d.setUTCDate(0);
        d.setUTCDate(Math.min(day, d.getUTCDate()));
        text = 'New access end · ' + when(d.getTime() - 19800000, true) + ' · No charge';
      } else if (action === 'assign') {
        const plan = data.packages.find((k) => k.name === f.namedItem('package').value);
        text =
          (plan.halls || 'Unlimited') +
          ' halls · ' +
          (plan.staff || 'Unlimited') +
          ' staff · ' +
          (plan.map3d ? '2D and 3D' : '2D only');
      }
      form.querySelector('.pa-impact').textContent = text;
    };
    form.onchange = impact;
    impact();
    dialog
      .querySelectorAll('button[type=button]')
      .forEach((b) => (b.onclick = () => dialog.close()));
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (form.dataset.busy) return;
      const values = Object.fromEntries(new FormData(form));
      const payload = { ...values, action, reason: values.reason.trim(), revision: item.revision };
      if (edit) {
        payload.package = item.name;
        for (const k of ['price', 'staff', 'halls'])
          payload[k] = values[k] ? Number(values[k]) : null;
        for (const k of ['map3d', 'branding', 'reports']) payload[k] = f[k].checked;
      } else payload.id = item.id;
      const status = form.querySelector('[role=status]');
      if (payload.reason.length < 4) {
        status.textContent = 'Enter a reason of at least four characters.';
        return;
      }
      form.dataset.busy = '1';
      status.textContent = 'Saving…';
      const controls = [...form.querySelectorAll('button,input,select,textarea')].filter(
        (n) => !n.disabled,
      );
      controls.forEach((n) => (n.disabled = true));
      let r = await api(path, payload);
      if (r.step === 'reauth') {
        if ((await confirmOwnerAction()) && dialog.open && valid()) r = await api(path, payload);
        else r = { error: 'Change cancelled.' };
      }
      if (!valid()) return;
      controls.forEach((n) => (n.disabled = false));
      delete form.dataset.busy;
      if (r.status === 401 || r.status === 403) {
        dialog.close();
        return challenge(r);
      }
      if (r.error) {
        status.textContent = r.error;
        return;
      }
      dialog.close();
      if (!edit) filter = action === 'archive' ? 'archive' : 'all';
      await reload(labels[action] + ' · Saved');
    };
    dialog.oncancel = (e) => {
      if (form.dataset.busy) e.preventDefault();
    };
    dialog.showModal();
  }
  await reload();
}
if (location.pathname.startsWith('/super-admin')) {
  addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
}
