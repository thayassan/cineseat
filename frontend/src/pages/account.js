// Sign-in and profile
const esc = (t) => String(t || '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const call = (a, b = {}) => api('/api/account/' + a, b);
const panel = (html) => {
  app.innerHTML = '<h2>' + html;
};
const msg = (t) => {
  const m = q('#msg');
  if (m) m.textContent = t || '';
};
async function account() {
  nav('account');
  panel('Loading…</h2>');
  const u = await call('me');
  if (routePath() !== '/account') return;
  if (u.error && u.status !== 401)
    return panel(
      'Account unavailable</h2><p role="alert">' +
        esc(u.error) +
        '</p><button onclick="account()">Retry</button>',
    );
  u.email ? profile(u) : signIn();
}
function profile(u) {
  panel(
    `My profile</h2><section class="profile glass"><p>${esc(u.email)}</p><div class="row"><label>Name<input id="nm" aria-label="Name" placeholder="Name" maxlength="60" value="${esc(u.name)}"></label><label>Mobile<input id="mb" type="tel" aria-label="Mobile" placeholder="Mobile number" maxlength="15" value="${esc(u.mobile)}"></label><button class="play" onclick="saveMe()">Save</button></div><p id="msg" role="status"></p></section><h2 id="my-bookings">My Bookings</h2><div id="booking-list"></div><div class="row"><button onclick="leave('logout')">Log out</button><a href="/admin/login">Staff sign in</a></div>`,
  );
  bookingList(u.bookings);
}
async function saveMe() {
  const result = await call('update', { name: q('#nm').value, mobile: q('#mb').value });
  msg(result.error || 'Saved.');
}
async function leave(a) {
  const r = await call(a);
  if (r.error && r.status !== 401) return msg(r.error);
  sessionStorage.removeItem('google-entry');
  sessionStorage.removeItem('booking-result');
  sessionStorage.removeItem('continue-checkout');
  last = '';
  S = null;
  list.clear();
  reminders.clear();
  view = { v: 'account' };
  save(true);
  signIn();
}
