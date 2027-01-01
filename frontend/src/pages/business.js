const businessDate = (value) =>
  new Date(value).toLocaleDateString('en-GB', {
    timeZone: 'Asia/Colombo',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
const cinemaName = (c) => (c.name === 'Default Cinema' ? 'CineSeat' : c.name);
async function cinemaDirectory() {
  staticPage('Choose a cinema', '<p role="status">Finding cinemas…</p>');
  const r = await api('/api/cinemas');
  if (routePath() !== '/cinemas') return;
  if (r.error)
    return staticPage(
      'Cinemas unavailable',
      '<p role="alert">' +
        esc(r.error) +
        '</p><button onclick="cinemaDirectory()">Try again</button>',
    );
  staticPage(
    'Choose a cinema',
    `<div class="business">
 <label class="directory-search">${icon('search')}<input type="search" aria-label="Search cinemas" placeholder="Search by cinema name"></label>
 <div class="directory" aria-live="polite"></div>
 ${r.signup ? `<a data-global href="/business">Run a cinema? Set up your workspace ${icon('arrow')}</a>` : ''}</div>`,
  );
  const search = q('.directory-search input');
  search.oninput = () => {
    const filter = search.value.trim().toLowerCase();
    const entries = r.cinemas.filter((c) =>
      (cinemaName(c) + ' ' + c.slug).toLowerCase().includes(filter),
    );
    q('.directory').innerHTML =
      entries
        .map((c) => {
          const current = cinemaSlug ? c.slug === cinemaSlug : c.default;
          const link = (path) => esc(cinemaPath(path, c.default ? '' : c.slug));
          return `<article class="venue ${current ? 'current' : ''}"><div class="venue-name">${icon('ticket')}<div><strong>${esc(cinemaName(c))}</strong><small>${current ? 'Selected · ' : ''}${esc(c.slug)}</small></div></div>
 <div class="venue-actions"><a data-global href="${link('/')}">View cinema ${icon('right')}</a>
 <a data-global href="${link(c.member ? '/admin' : '/admin/login')}">${c.member ? 'Open dashboard' : 'Staff sign in'}</a></div></article>`;
        })
        .join('') || '<p>No matching cinemas. Try another name.</p>';
  };
  search.oninput();
}

async function startCinema() {
  staticPage('Set up your cinema', '<p role="status">Checking your account…</p>');
  const [settings, u] = await Promise.all([api('/api/cinemas'), accountSummary()]);
  if (routePath() !== '/business') return;
  const ready = settings.signup && u.verified;
  staticPage(
    'Set up your cinema',
    `<div class="business start-cinema">
 <div class="plan-banner"><div><span class="biz-kicker">CineSeat for cinemas</span>
 <h2>14 days to try it</h2><p>Build your seating plan, schedule screenings and invite staff. Online bookings start in test mode.</p></div>
 <ul><li>No card required</li><li>One trial per account</li><li>No automatic charges</li></ul></div>
 ${settings.signup ? `<p>${settings.monthly ? 'Renew for ' + money(settings.monthly) + ' per month.' : 'Paid renewals are currently unavailable.'} When your trial expires, new sales pause. Existing tickets and check-in stay available.</p>` : ''}
 ${
   settings.error
     ? notice(settings.error)
     : !settings.signup
       ? notice('Registration is closed. Existing staff can still open their cinema.')
       : ready
         ? `<form id="new-cinema"><p>You’ll be the owner as <strong>${esc(u.email)}</strong>. Staff access requires an authenticator.</p>
 ${field('name', 'Cinema name', '', 'required maxlength="60" minlength="2" placeholder="Ocean Cinema"')}
 ${field('slug', 'Short link', '', 'required maxlength="48" minlength="3" pattern="[a-z0-9]+(\\x2d[a-z0-9]+)*" placeholder="ocean-cinema"')}
 <small id="link-preview"></small><p>Your link works immediately. After approval you can list the cinema in the directory.</p>
 ${submitButton('Create cinema')}<p role="status"></p></form>`
         : '<p>Sign in with a verified email to create a cinema.</p><a id="start-signin" class="button main" href="/account">Sign in to get started</a>'
 }
 <a href="/cinemas">My cinemas ${icon('arrow')}</a></div>`,
  );
  if (q('#start-signin'))
    q('#start-signin').onclick = () => sessionStorage.setItem('start-cinema', 'yes');
  if (!ready) return;
  const form = q('#new-cinema'),
    slug = form.elements.slug;
  let manual = false;
  const preview = () =>
    (q('#link-preview').textContent =
      location.origin + '/?cinema=' + (slug.value || 'your-cinema'));
  slug.oninput = () => {
    manual = true;
    preview();
  };
  form.elements.name.oninput = (e) => {
    if (!manual)
      slug.value = e.target.value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 48)
        .replace(/^-|-$/g, '');
    preview();
  };
  preview();
  onSubmit(app, '#new-cinema', async (values) => {
    const r = await api('/api/cinemas', values);
    if (r.error) return r.error;
    const link = (path) => esc(cinemaPath(path, r.slug));
    staticPage(
      'Cinema created',
      `<div class="business"><h2>${esc(values.name)}</h2><p>Sign in as staff with Google or your password. If you used an email code, choose the password setup option at staff sign-in. You’ll then connect an authenticator.</p><div class="venue-actions"><a class="button main" data-global href="${link('/admin/subscription')}">Continue to setup</a><a data-global href="${link('/')}">Preview cinema</a></div></div>`,
    );
  });
}

function billingFields(name = '', phone = '') {
  const [first, ...rest] = String(name || '')
    .trim()
    .split(/\s+/);
  return `<div class="payer-fields">${field('first_name', 'First name', first, 'required autocomplete="given-name" maxlength="60"')}
 ${field('last_name', 'Last name', rest.join(' '), 'required autocomplete="family-name" maxlength="60"')}
 ${field('phone', 'Phone', phone, 'required type="tel" autocomplete="tel" maxlength="24"')}
 ${field('city', 'City', '', 'required autocomplete="address-level2" maxlength="80"')}
 ${field('address', 'Billing address in Sri Lanka', '', 'required autocomplete="street-address" maxlength="100"')}</div>`;
}
async function payWithGateway(values) {
  const result = await api('/api/payhere/checkout', values);
  if (result.error) return result.error;
  if (
    !['https://sandbox.payhere.lk/pay/checkout', 'https://www.payhere.lk/pay/checkout'].includes(
      result.action,
    )
  )
    return 'Payment service unavailable.';
  const redirect = document.createElement('form');
  redirect.method = 'post';
  redirect.action = result.action;
  for (const [name, value] of Object.entries(result.fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    redirect.append(input);
  }
  document.body.append(redirect);
  redirect.submit();
  redirect.remove();
}
staffPages['/admin/subscription'] = (root, info, access, reload) => {
  const { trial, paidUntil, mode, monthly, gateway } = info;
  const blocked = info.archived || info.suspended || info.review === 'rejected';
  const status = blocked
    ? 'Sales paused'
    : info.status === 'Manual'
      ? 'Manual access'
      : info.status === 'Complimentary'
        ? 'Complimentary access'
        : !trial
          ? 'Original plan'
          : mode === 'expired'
            ? 'Expired'
            : paidUntil
              ? 'Active'
              : 'Free trial';
  const tasks = [
    ['halls', 'Build a hall', info.hasHall],
    ['films', 'Add a film', info.hasFilm],
    ['shows', 'Schedule a screening', info.hasShow],
  ];
  const site = location.origin + cinemaPath('/', info.slug);
  root.innerHTML = `<div class="business">
 <section class="plan-banner"><div><span class="biz-kicker">Cinema plan</span><h2>${status}</h2>
 <p>${trial ? (mode === 'expired' || blocked ? 'Existing tickets and check-in remain available.' : 'Access through ' + businessDate(info.deadline || paidUntil || trial)) : 'Existing access continues without a subscription.'}</p></div>
 <div><strong>${trial && monthly ? money(monthly) + ' / month' : 'No automatic charges'}</strong><p>Online sales · ${esc({ demo: 'Test bookings', sandbox: 'PayHere test', live: 'PayHere', off: 'Paused', expired: 'Paused' }[mode] || 'Paused')}</p><a href="/admin/billing">Billing history ${icon('right')}</a></div></section>
 ${info.platform ? '<a data-global href="/super-admin">Open super admin dashboard →</a>' : ''}
 ${info.limits ? `<p>${esc(info.package)} · ${info.limits.halls || 'Unlimited'} halls · ${info.limits.staff || 'Unlimited'} staff</p>` : ''}
 ${trial && !blocked && mode !== 'expired' && Date.parse(info.deadline) - Date.now() < 604800000 ? notice('Access ends soon. Contact CineSeat to arrange an extension.') : ''}
 <div><h2>Set up your cinema</h2><div class="setup-tasks">${tasks.map(([id, title, done]) => `<a href="/admin/${id}">${icon(done ? 'check' : sectionIcon[id])}<span>${title}</span><small>${done ? 'Done' : 'Open'} ${icon('right')}</small></a>`).join('')}</div></div>
 <section class="biz-block"><h2>Public link</h2><a target="_blank" rel="noopener" href="${esc(site)}">${esc(site)}</a>
 <button id="copy-site">Copy link</button>
 ${
   trial
     ? info.archived || info.review === 'rejected'
       ? notice('Directory access is paused. Contact CineSeat.')
       : info.review === 'pending'
         ? notice('Directory approval pending. Your direct link works now.')
         : `<p>${info.listed ? 'Listed in the cinema directory.' : 'Anyone with the link can visit. Your cinema is unlisted.'}</p>
 <button id="listing">${info.listed ? 'Remove from directory' : 'List in directory'}</button><p role="status"></p>`
     : ''
 }</section>
 ${
   trial
     ? `<section class="biz-block"><h2>${monthly && gateway ? 'Renew for one month' : 'Renewals'}</h2>
 ${
   monthly && gateway
     ? `<p>One payment of ${money(monthly)}. Your month starts when current access ends or today if expired.</p>
 ${gateway === 'sandbox' ? notice('Test mode. No charge or extension of access.') : ''}
 <form id="renew-plan">${billingFields()}${submitButton((gateway === 'sandbox' ? 'Test renewal' : 'Pay ' + money(monthly)) + ' with PayHere')}<p role="status"></p></form>`
     : '<p>Paid renewals are currently unavailable. When access expires, new sales pause. Existing tickets and check-in stay available.</p>'
 }</section>`
     : ''
 }</div>`;
  const copy = root.querySelector('#copy-site');
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(site);
      copy.textContent = 'Link copied';
    } catch {
      copy.textContent = 'Select the link above to copy it';
    }
  };
  const listing = root.querySelector('#listing');
  if (listing)
    listing.onclick = async () => {
      listing.disabled = true;
      const r = await adminApi('subscription', { listed: !info.listed });
      if (r.error) {
        listing.disabled = false;
        listing.nextElementSibling.textContent = r.error;
      } else reload('Directory updated.');
    };
  onSubmit(root, '#renew-plan', (values) =>
    payWithGateway({ ...values, kind: 'subscription', expected: monthly }),
  );
};
staffPages['/admin/billing'] = (root, info) => {
  const rows = info.orders || [];
  root.innerHTML = `<div class="business"><div class="business-title"><p>Latest 100 PayHere orders · Colombo time</p><a href="/admin/subscription">View plan ${icon('right')}</a></div>
 ${rows.some((row) => ['review', 'disputed'].includes(row.state)) ? notice('Check flagged orders in PayHere before arranging a refund. Seats are never reassigned automatically.') : ''}
 <div class="order-history">${
   rows
     .map(
       (r) => `<article>
 <div><b>${r.purpose === 'tickets' ? 'Ticket sale' : 'Monthly plan'}${r.environment === 'sandbox' ? ' · Test' : ''}</b><small>${businessDate(r.created)}</small></div>
 <strong>${money(r.amount)}</strong><span class="order-state" data-state="${esc(r.state)}">${esc(r.state)}</span>
 <details><summary>Reference</summary><small>${esc(r.id)}${r.payment_ref ? ' · PayHere ' + esc(r.payment_ref) : ''}${r.extra_ref ? ' · Additional reference ' + esc(r.extra_ref) : ''}</small></details></article>`,
     )
     .join('') || notice('No PayHere orders yet. Counter and simulated sales are in Reports.')
 }</div></div>`;
};
async function paymentResult(path) {
  const order = new URLSearchParams(location.search).get('order') || '';
  staticPage('Checking payment', '<p role="status">Waiting for confirmation from PayHere…</p>');
  const panel = q('.static-page');
  for (let attempt = 0; attempt < 9 && panel.isConnected; attempt++) {
    const r = await api('/api/payhere/status?order=' + encodeURIComponent(order));
    if (!panel.isConnected || routePath() !== path) return;
    if (r.error)
      return staticPage(
        'Cannot check payment',
        `<p role="alert">${esc(r.error)}</p><a href="/account">Open account</a>`,
      );
    if (['paid', 'tested'].includes(r.state) && r.code) {
      sessionStorage.setItem(cinemaKey('booking-result'), r.code);
      S = null;
      save();
      history.replaceState({}, '', cinemaPath('/booking/result'));
      return ticketPage(true);
    }
    if (path !== '/payment/cancel' && r.state === 'pending' && attempt < 8) {
      await new Promise((done) => setTimeout(done, 2000));
      continue;
    }
    const message = {
      paid: [
        'Subscription renewed',
        'Your payment was received. Open your plan for the new end date.',
      ],
      tested: ['Test complete', 'No money was taken. Your plan dates are unchanged.'],
      pending: [
        'Payment pending',
        path === '/payment/cancel'
          ? 'You left PayHere. We’re waiting for confirmation. Check the status before paying again.'
          : 'Check this order again before starting a new payment.',
      ],
      expired: ['Order expired', 'If you were charged, contact support with the reference below.'],
      failed: ['Payment failed', 'No ticket or subscription was issued.'],
      cancelled: ['Payment cancelled', 'No ticket or subscription was issued.'],
      disputed: ['Payment disputed', 'Contact support with this reference.'],
      review: [
        'Payment needs review',
        'Please contact support with this reference. Do not pay again.',
      ],
    }[r.state] || ['Check your order', 'Please contact support.'];
    return staticPage(
      message[0],
      `<div class="business"><p>${message[1]}</p><strong>${money(r.amount)}</strong><small>Order ${esc(order)}</small>
 ${r.state === 'pending' ? '<button onclick="route()">Check again</button>' : ''}
 ${r.purpose === 'subscription' ? '<a href="/admin/subscription">View plan</a>' : '<a href="/account#my-bookings">My bookings</a>'}</div>`,
    );
  }
}
