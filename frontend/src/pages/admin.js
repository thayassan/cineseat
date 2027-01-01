let adminIdle;
let activityCheck = 0;
async function adminApi(path, body) {
  const url = '/api/admin/' + path;
  const result = await api(url, body);
  if (result.step === 'reauth' && body) {
    const current = routePath();
    if ((await confirmOwnerAction()) && current === routePath()) return api(url, body);
    return { error: 'Action cancelled.' };
  }
  if (
    body &&
    !result.error &&
    !result.step &&
    ['banner-mode', 'banners', 'films', 'halls', 'shows', 'pricing'].includes(path)
  ) {
    catalogReady = loadCatalogue();
    await catalogReady.catch(() => {});
  }
  if (path !== 'access' && result.step && routePath().startsWith('/admin')) staffNext(result);
  return result;
}
// One route list drives both navigation and access checks.
const sharedStaff = ['/admin', '/admin/bookings', '/admin/check-in'];
const managementPages = [
  ...sharedStaff,
  '/admin/films',
  '/admin/banners',
  '/admin/halls',
  '/admin/shows',
  '/admin/pricing',
  '/admin/customers',
  '/admin/reports',
  '/admin/audit-logs',
];
const deferred = ['/admin/integrations', '/admin/delete-organization'];
const ADMIN_PERMISSIONS = {
  counter: ['/admin', '/admin/sales', ...sharedStaff.slice(1)],
  manager: managementPages,
  owner: [
    ...managementPages,
    '/admin/staff',
    '/admin/settings',
    '/admin/branding',
    '/admin/security',
    '/admin/data-export',
    '/admin/subscription',
    '/admin/billing',
    ...deferred,
  ],
};
const staffPages = {};
const sectionIcon = {
  billing: 'ticket',
  subscription: 'calendar',
  sales: 'ticket',
  bookings: 'ticket',
  'check-in': 'check',
  films: 'movies',
  banners: 'image',
  halls: 'grid',
  shows: 'calendar',
  pricing: 'settings',
  customers: 'account',
  reports: 'chart',
  'audit-logs': 'list',
  staff: 'account',
  settings: 'settings',
  branding: 'image',
  security: 'shield',
  'data-export': 'export',
};
const staffLabel = (path) =>
  path === '/admin'
    ? 'Dashboard'
    : path === '/admin/banners'
      ? 'Homepage banners'
      : path === '/admin/check-in'
        ? 'Check-in'
        : path
            .slice(7)
            .replaceAll('-', ' ')
            .replace(/^./, (c) => c.toUpperCase());
const money = (n) => 'LKR ' + Number(n).toLocaleString('en-US');
const notice = (t) => `<p class="desk-note">${esc(t)}</p>`;
const metrics = (items) =>
  `<div class="desk-metrics">${items.map(([label, value]) => `<article><span>${esc(label)}</span><strong>${esc(String(value))}</strong></article>`).join('')}</div>`;
const cards = (items, render, empty) =>
  items.length
    ? `<div class="desk-list">${items.map((item, i) => `<article>${render(item, i)}</article>`).join('')}</div>`
    : notice(empty);
const field = (name, label, value = '', attrs = 'required') =>
  `<label>${esc(label)}<input name="${name}" value="${esc(String(value ?? ''))}" ${attrs}></label>`;
const selectField = (name, label, options, value) =>
  `<label>${esc(label)}<select required name="${name}">${options
    .map((o) => {
      const [id, title] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(String(id))}" ${id === value ? 'selected' : ''}>${esc(title)}</option>`;
    })
    .join('')}</select></label>`;
const submitButton = (label) => `<button class="play" type="submit">${esc(label)}</button>`;
const staffForm = (id, html, label) =>
  `<form id="${id}">${html}${submitButton(label)}<p role="status"></p></form>`;
function onSubmit(root, selector, action) {
  for (const form of root.querySelectorAll(selector))
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (form.dataset.busy) return;
      const values = Object.fromEntries(new FormData(form));
      const status = form.querySelector('[role=status]');
      form.dataset.busy = '1';
      status.textContent = 'Working…';
      const buttons = [
        ...form.querySelectorAll('button:not(:disabled),select,input,textarea'),
      ].filter((x) => !x.disabled);
      buttons.forEach((x) => (x.disabled = true));
      try {
        const result = await action(values, form);
        status.textContent = result?.error || result || '';
      } catch {
        status.textContent = 'Unable to complete this action. Please try again.';
      } finally {
        delete form.dataset.busy;
        buttons.forEach((x) => (x.disabled = false));
      }
    };
}
const staffGroups = [
  ['Operations', ['', 'sales', 'bookings', 'check-in']],
  ['Cinema', ['films', 'shows', 'halls', 'pricing', 'banners']],
  ['Insights', ['customers', 'reports']],
  ['Business', ['subscription', 'billing']],
  ['Administration', ['staff', 'branding', 'settings', 'security', 'audit-logs', 'data-export']],
];
function staffSidebar(links, page) {
  const link = (url) =>
    `<a href="${url}" ${url === page ? 'aria-current="page"' : ''} aria-label="${staffLabel(url)}" title="${staffLabel(url)}">${icon(sectionIcon[url.slice(7)])}<span>${staffLabel(url)}</span></a>`;
  const rows = staffGroups
    .map(([name, sections]) => {
      const urls = sections
        .map((id) => (id ? '/admin/' + id : '/admin'))
        .filter((url) => links.includes(url));
      return urls.length
        ? `<div class="desk-group-title">${name}</div>${urls.map(link).join('')}`
        : '';
    })
    .join('');
  return rows + (deferred.includes(page) ? link(page) : '');
}
function staffBar(role) {
  return `<div class="staff-bar">
    <a href="/cinemas" aria-label="Switch cinema" class="staff-brand">${icon('ticket')}<strong data-cinema>${esc(C.cinema || 'CineSeat')}</strong>⌄</a>
    <button id="staff-find" aria-label="Find a staff page" aria-haspopup="dialog">${icon('search')}<span>Find a page</span></button>
    <a class="staff-public" href="/" target="_blank" rel="noopener">View site ${icon('arrow')}</a>
    <span class="staff-role">${icon('account')}${esc(role)}</span>
    <dialog class="staff-search" aria-labelledby="staff-search-title">
      <div class="pick-heading"><h2 id="staff-search-title">Find a page</h2><button class="circle" aria-label="Close search">${icon('close')}</button></div>
      <input type="search" aria-label="Search staff pages" placeholder="Search staff pages" autofocus>
      <div class="staff-matches"></div>
    </dialog>
  </div>`;
}
function connectStaffSearch(links) {
  const dialog = q('.staff-search'),
    input = dialog.querySelector('input'),
    results = dialog.lastElementChild;
  input.oninput = () => {
    const term = input.value.trim().toLowerCase();
    results.innerHTML =
      links
        .filter((url) => !deferred.includes(url) && staffLabel(url).toLowerCase().includes(term))
        .map(
          (url) =>
            `<a href="${url}">${icon(sectionIcon[url.slice(7)])}${staffLabel(url)}${icon('right')}</a>`,
        )
        .join('') || '<p>No matching pages</p>';
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') results.querySelector('a')?.click();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      results.querySelector('a')?.focus();
    }
  };
  dialog.querySelector('button').onclick = () => dialog.close();
  q('#staff-find').onclick = () => {
    input.value = '';
    input.oninput();
    dialog.showModal();
  };
}

function ownerAccessNotice(n) {
 if(!n || (!n.paused && n.days>7))return '';
 const description=n.paused?'New sales are paused':n.days<=0?'Access expired':`Access ends in ${n.days} day${n.days===1?'':'s'}`;
 return `<div class="pa-owner-note" role="status">${description}. Existing tickets and check-in stay available. <a href="/admin/subscription">View plan</a></div>`;
}

function adminDenied() {
  app.innerHTML = `<section class="admin-shell"><div class="admin-card"><h1>Access denied</h1><p>Your role cannot use this page.</p><a href="/account">Account</a> · <a href="/admin">Dashboard</a></div></section>`;
}
let adminVersion = 0;
async function admin() {
  const version = ++adminVersion;
  clearTimeout(adminIdle);

  nav('');
  const path = routePath();
  app.innerHTML = '<section class="admin-shell" role="status">Checking staff access…</section>';
  const access = await adminApi('access');
  if (version !== adminVersion || routePath() !== path) return;
  if (access.status === 401 || access.signedOut) return adminLogin();
  if (access.step) return staffNext(access);
  if (access.status === 403) return path === '/admin/login' ? adminLogin() : adminDenied();
  if (access.error) {
    app.innerHTML = `<section class="admin-shell"><p role="alert">${esc(access.error)}</p><button onclick="admin()">Retry</button></section>`;
    return;
  }
  if (path === '/admin/login') {
    const setup = sessionStorage.getItem(cinemaKey('resume-setup'));
    sessionStorage.removeItem(cinemaKey('resume-setup'));
    history.replaceState(
      {},
      '',
      cinemaPath(setup && access.role === 'owner' ? '/admin/subscription' : '/admin'),
    );
  }
  const page = routePath(),
    links = ADMIN_PERMISSIONS[access.role] || [];
  if (!links.includes(page)) return adminDenied();
  app.innerHTML = `${staffBar(access.role)}<section class="admin-shell desk"><aside>
 <div class="desk-tools"><p class="eyebrow">${esc(access.role)}</p><button class="circle" id="toggle-desk" aria-label="Toggle sidebar" aria-controls="staff-pages" aria-expanded="true">${icon('menu')}</button></div>
 <div class="desk-links" id="staff-pages">${access.platform ? '<a href="/super-admin" data-global aria-label="Super admin" title="Super admin">'+icon('shield')+'<span>Super admin</span></a>' : ''}${staffSidebar(links, page)}</div>
 <button id="staff-exit">Sign out</button></aside>
 <section class="admin-card"><div class="desk-heading"><h1>${staffLabel(page)}</h1><button id="reload-desk">${icon('refresh')}Refresh</button></div>
 ${ownerAccessNotice(access.planNotice)}
 <div id="admin-content"></div></section></section>`;
  connectStaffSearch(links);
  q('#toggle-desk').onclick = () => {
    const compact = q('.desk').classList.toggle('compact');
    q('#toggle-desk').setAttribute('aria-expanded', String(!compact));
  };
  if (innerWidth <= 840 && access.role !== 'counter') q('#toggle-desk').click();
  q('#staff-exit').onclick = async () => {
    const result = await api('/api/account/logout', {});
    if (!result.error || result.status === 401) location.replace(cinemaPath('/admin/login'));
    else alert(result.error);
  };
  q('#reload-desk').onclick = () => loadDesk(access);
  const active = q('.desk-links [aria-current]'),
    rail = q('.desk aside');
  if (innerWidth > 840 && active && rail.scrollHeight > rail.clientHeight)
    rail.scrollTop = active.offsetTop - rail.clientHeight / 2;

  activityCheck = Date.now();
  resetStaffIdle();
  await loadDesk(access);
}
function resetStaffIdle() {
  clearTimeout(adminIdle);
  const exit = q('#staff-exit');
  if (!exit) return;
  if (Date.now() - activityCheck >= 5 * 60000) {
    activityCheck = Date.now();
    adminApi('access').then((r) => {
      if (r.error && exit.isConnected) admin();
    });
  }
  adminIdle = setTimeout(() => {
    if (!exit.isConnected) return;
    document.querySelector('dialog.auth-card')?.close();
    adminLogin('Your workstation locked after 30 minutes. Sign in again.');
    call('logout');
  }, 30 * 60000);
}
for (const event of ['pointerdown', 'keydown', 'input'])
  app.addEventListener(event, resetStaffIdle);
addEventListener('pageshow', (e) => {
  if (e.persisted && location.pathname.startsWith('/admin')) admin();
});
async function loadDesk(access, message = '') {
  const page = routePath(),
    root = q('#admin-content');
  if (!root) return;
  const content = document.createElement('div');
  root.replaceChildren(content);
  if (deferred.includes(page)) {
    content.innerHTML = notice('Coming soon');
    return;
  }
  const render = staffPages[page];
  if (!render) {
    content.innerHTML = notice('Not built yet');
    return;
  }
  content.innerHTML = '<p role="status">Loading…</p>';
  try {
    const data = await adminApi(
      page === '/admin' ? 'dashboard' : page === '/admin/check-in' ? 'access' : page.slice(7),
    );
    if (!content.isConnected) return;
    if (data.step) return staffNext(data);
    if (data.status === 403) return adminDenied();
    if (data.status === 401) return adminLogin();
    if (data.error) {
      content.innerHTML = `<p role="alert">${esc(data.error)}</p>`;
      return;
    }
    if (page === '/admin/shows') await catalogReady.catch(() => {});
    if (!content.isConnected) return;
    render(content, data, access, (text) => content.isConnected && loadDesk(access, text));
    rise(content);
    for (const value of content.querySelectorAll('.desk-metrics strong')) {
      if (!/^\d+$/.test(value.textContent) || motionPreference.matches) continue;
      const total = Number(value.textContent),
        start = performance.now();
      function step(now) {
        if (!value.isConnected) return;
        const p = Math.min(1, Math.max(0, (now - start) / 380));
        value.textContent = String(Math.round(total * (1 - (1 - p) ** 3)));
        if (p < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    }
    if (message) content.insertAdjacentHTML('afterbegin', `<p role="status">${esc(message)}</p>`);
  } catch {
    content.innerHTML = '<p role="alert">Unable to display this page. Refresh to try again.</p>';
  }
}
