const adminApi = (path, body) => api('/api/admin/' + path, body);
let adminIdle;
let adminOtpTimer;
function adminAuthError(e) {
  const s = String(e || '');
  if (/rate|too many/i.test(s)) return 'Too many requests. Please wait and try again.';
  if (/expired|invalid|token|code/i.test(s)) return 'Wrong or expired code. Request a new code.';
  if (/reach|network|fetch/i.test(s)) return 'Server unreachable. Check your connection and try again.';
  if (/send|smtp|email/i.test(s)) return 'Email could not be sent. Try again later.';
  return s || 'Something went wrong. Please try again.';
}
function adminLogin() {
  history.replaceState({ v: 'admin-login' }, '', '/admin/login');
  app.innerHTML =
    '<section class="admin-shell"><div class="admin-card admin-auth"><p class="eyebrow">CINEMA STAFF</p><h1>Staff sign in</h1><p>Use your invited CineSeat staff email. We will send a secure one-time code.</p><form id="admin-email-step" onsubmit="adminSendCode();return false"><label>Email<input id="admin-email" type="email" autocomplete="email" required></label><button id="admin-send" class="play" type="submit">Send code</button></form><div id="admin-code-step" hidden></div><p id="admin-msg" role="status" aria-live="polite"></p><p class="admin-login-note">Customers should use the normal Account sign-in.</p><a class="link" href="/">Back to CineSeat</a></div></section>';
}
function adminCodeStep() {
  q('#admin-email-step').hidden = true;
  q('#admin-code-step').hidden = false;
  q('#admin-code-step').innerHTML =
    '<p>Code sent to <b>' +
    esc(q('#admin-email').value) +
    '</b></p><div class="row"><input id="admin-code" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" maxlength="6" aria-label="6-digit code" placeholder="6-digit code"><button id="admin-verify" class="play" onclick="adminVerify()">Sign in</button></div><div class="row"><a href="#" class="link" id="admin-resend" onclick="adminResend();return false">Resend code in 60s</a><a href="#" class="link" onclick="adminChangeEmail();return false">Change email</a></div>';
  q('#admin-code').focus();
  q('#admin-code').oninput = () =>
    (q('#admin-code').value = q('#admin-code').value.replace(/\D/g, '').slice(0, 6));
  q('#admin-code').onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      adminVerify();
    }
  };
  let n = 60;
  clearInterval(adminOtpTimer);
  adminOtpTimer = setInterval(() => {
    const link = q('#admin-resend');
    if (!link) return clearInterval(adminOtpTimer);
    link.textContent = n > 0 ? 'Resend code in ' + n + 's' : 'Resend code';
    link.onclick = n > 0 ? null : adminResend;
    if (n <= 0) clearInterval(adminOtpTimer);
    n--;
  }, 1000);
}
function adminChangeEmail() {
  clearInterval(adminOtpTimer);
  q('#admin-email-step').hidden = false;
  q('#admin-code-step').hidden = true;
  q('#admin-email').disabled = false;
  q('#admin-send').disabled = false;
  q('#admin-send').textContent = 'Send code';
  q('#admin-email').focus();
}
async function adminSendCode() {
  const email = q('#admin-email').value.trim(),
    btn = q('#admin-send');
  if (!/^\S+@\S+\.\S+$/.test(email))
    return (q('#admin-msg').textContent = 'Enter a valid email address.');
  btn.disabled = true;
  btn.textContent = 'Sending…';
  const r = await api('/api/account/code', { email, staff: true });
  if (r.error) {
    btn.disabled = false;
    btn.textContent = 'Send code';
    return (q('#admin-msg').textContent = adminAuthError(r.error));
  }
  q('#admin-msg').textContent = '';
  adminCodeStep();
}
async function adminResend() {
  const link = q('#admin-resend');
  if (!link || !link.textContent.endsWith('code')) return;
  link.onclick = null;
  const r = await api('/api/account/code', { email: q('#admin-email').value.trim(), staff: true });
  if (r.error) return (q('#admin-msg').textContent = adminAuthError(r.error));
  adminCodeStep();
}
async function adminVerify() {
  const btn = q('#admin-verify'),
    code = q('#admin-code').value;
  if (!/^\d{6}$/.test(code)) return (q('#admin-msg').textContent = 'Enter the 6-digit code.');
  btn.disabled = true;
  btn.textContent = 'Signing in…';
  const r = await api('/api/account/verify', { email: q('#admin-email').value, code });
  if (r.error) {
    btn.disabled = false;
    btn.textContent = 'Sign in';
    return (q('#admin-msg').textContent = adminAuthError(r.error));
  }
  admin();
}

// One route list drives both navigation and access checks.
const sharedStaff = ['/admin', '/admin/bookings', '/admin/check-in'];
const managementPages = [
  ...sharedStaff,
  '/admin/films',
  '/admin/halls',
  '/admin/shows',
  '/admin/pricing',
  '/admin/customers',
  '/admin/reports',
  '/admin/audit-logs',
];
const deferred = [
  '/admin/billing',
  '/admin/subscription',
  '/admin/integrations',
  '/admin/delete-organization',
];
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
    ...deferred,
  ],
};
const staffPages = {};
const staffLabel = (path) =>
  path === '/admin'
    ? 'Dashboard'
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
      const buttons = [...form.querySelectorAll('button:not(:disabled),select,input,textarea')].filter(
        (x) => !x.disabled,
      );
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
function adminDenied() {
  app.innerHTML = `<section class="admin-shell"><div class="admin-card"><h1>Access denied</h1><p>Your role cannot use this page.</p><a href="/account">Account</a> · <a href="/admin">Dashboard</a></div></section>`;
}
let adminVersion = 0;
async function admin() {
  const version = ++adminVersion;
  clearTimeout(adminIdle);
  clearInterval(adminOtpTimer);
  nav('');
  const path = routePath();
  app.innerHTML = '<section class="admin-shell" role="status">Checking staff access…</section>';
  const access = await adminApi('access');
  if (version !== adminVersion || routePath() !== path) return;
  if (access.status === 401 || access.signedOut) return adminLogin();
  if (access.status === 403) return adminDenied();
  if (access.error) {
    app.innerHTML = `<section class="admin-shell"><p role="alert">${esc(access.error)}</p><button onclick="admin()">Retry</button></section>`;
    return;
  }
  if (path === '/admin/login') history.replaceState({}, '', '/admin');
  const page = routePath(),
    links = ADMIN_PERMISSIONS[access.role] || [];
  if (!links.includes(page)) return adminDenied();
  app.innerHTML = `<section class="admin-shell desk"><aside>
 <p class="eyebrow">${esc(access.role)}</p>
 <div class="desk-links">${links.map((url) => `<a href="${url}" ${url === page ? 'aria-current="page"' : ''}>${staffLabel(url)}${deferred.includes(url) ? '<small>Coming soon</small>' : ''}</a>`).join('')}</div>
 <button id="staff-exit">Sign out</button></aside>
 <section class="admin-card"><div class="desk-heading"><h1>${staffLabel(page)}</h1><button id="reload-desk">Refresh</button></div>
 <div id="admin-content"></div></section></section>`;
  q('#staff-exit').onclick = async () => {
    const result = await api('/api/account/logout', {});
    if (!result.error || result.status === 401) location.replace('/admin/login');
    else alert(result.error);
  };
  q('#reload-desk').onclick = () => loadDesk(access);
  q('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  resetStaffIdle();
  await loadDesk(access);
}
function resetStaffIdle() {
  clearTimeout(adminIdle);
  const exit = q('#staff-exit');
  if (exit)
    adminIdle = setTimeout(() => {
      if (exit.isConnected) exit.click();
    }, 1800000);
}
for (const event of ['pointerdown', 'keydown', 'input']) app.addEventListener(event, resetStaffIdle);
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
    if (data.status === 403) return adminDenied();
    if (data.status === 401) return adminLogin();
    if (data.error) {
      content.innerHTML = `<p role="alert">${esc(data.error)}</p>`;
      return;
    }
    render(content, data, access, (text) => content.isConnected && loadDesk(access, text));
    if (message) content.insertAdjacentHTML('afterbegin', `<p role="status">${esc(message)}</p>`);
  } catch {
    content.innerHTML = '<p role="alert">Unable to display this page. Refresh to try again.</p>';
  }
}
