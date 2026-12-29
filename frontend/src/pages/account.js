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
function signIn() {
  panel(
    `Sign in</h2><p>We send a 6-digit code to your email. No password needed.</p><form id="email-step" onsubmit="sendCode();return false"><div class="row"><input id="em" type="email" aria-label="Email" placeholder="Your email" autocomplete="email" required><button id="send" class="play" type="submit">Send code</button></div></form><div id="code-step" hidden></div><p id="msg" role="status" aria-live="polite"></p><p>Sign in before payment so your booking is securely linked to your account.</p>`,
  );
  guestTicket();
}
function guestTicket() {
  const d = document.createElement('div');
  d.innerHTML = last;
  d.querySelector('.steps')?.remove();
  app.insertAdjacentHTML(
    'beforeend',
    '<h2>My tickets</h2><div>' + (d.innerHTML || '<p>No tickets in this visit.</p>') + '</div>',
  );
}
let otpTimer;
function authError(e) {
  const s = String(e || '');
  if (/rate|too many/i.test(s)) return 'Too many requests. Please wait a few minutes and try again.';
  if (/expired|invalid|token|code/i.test(s))
    return 'Wrong or expired code. Request a new code and try again.';
  if (/reach|network|fetch/i.test(s)) return 'Server unreachable. Check your connection and try again.';
  if (/send|smtp|email/i.test(s))
    return 'Email could not be sent. Check the address or try again later.';
  return s || 'Something went wrong. Please try again.';
}
function showCodeStep() {
  q('#email-step').hidden = true;
  q('#code-step').hidden = false;
  q('#code-step').innerHTML =
    '<p>Code sent to <b>' +
    esc(q('#em').value) +
    '</b></p><div class="row"><input id="otp" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" maxlength="6" aria-label="6-digit code" placeholder="6-digit code"><button id="verify-btn" class="play" onclick="verify()">Sign in</button></div><div class="row"><a href="#" id="resend" class="link" onclick="resendCode();return false">Resend code in 60s</a><a href="#" class="link" onclick="changeEmail();return false">Change email</a></div>';
  q('#otp').focus();
  q('#otp').oninput = () => (q('#otp').value = q('#otp').value.replace(/\D/g, '').slice(0, 6));
  q('#otp').onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      verify();
    }
  };
  let n = 60;
  clearInterval(otpTimer);
  otpTimer = setInterval(() => {
    const link = q('#resend');
    if (!link) return clearInterval(otpTimer);
    link.textContent = n > 0 ? 'Resend code in ' + n + 's' : 'Resend code';
    link.onclick = n > 0 ? null : resendCode;
    if (n <= 0) clearInterval(otpTimer);
    n--;
  }, 1000);
}
function changeEmail() {
  clearInterval(otpTimer);
  q('#email-step').hidden = false;
  q('#code-step').hidden = true;
  q('#em').disabled = false;
  q('#send').disabled = false;
  q('#send').textContent = 'Send code';
  q('#em').focus();
}
async function sendCode() {
  const email = q('#em').value.trim(),
    btn = q('#send');
  if (!/^\S+@\S+\.\S+$/.test(email)) return msg('Enter a valid email address.');
  btn.disabled = true;
  btn.textContent = 'Sending…';
  const r = await call('code', { email });
  if (r.error) {
    btn.disabled = false;
    btn.textContent = 'Send code';
    return msg(authError(r.error));
  }
  msg('');
  showCodeStep();
}
async function resendCode() {
  const link = q('#resend');
  if (!link || !link.textContent.endsWith('code')) return;
  link.onclick = null;
  const r = await call('code', { email: q('#em').value.trim() });
  if (r.error) {
    link.textContent = authError(r.error);
    return;
  }
  showCodeStep();
}
async function verify() {
  const btn = q('#verify-btn'),
    code = q('#otp').value;
  if (!/^\d{6}$/.test(code)) return msg('Enter the 6-digit code.');
  btn.disabled = true;
  btn.textContent = 'Signing in…';
  const r = await call('verify', { email: q('#em').value, code });
  if (r.error) {
    btn.disabled = false;
    btn.textContent = 'Sign in';
    return msg(authError(r.error));
  }
  if (sessionStorage.getItem('continue-checkout') && S?.seats?.length) {
    sessionStorage.removeItem('continue-checkout');
    location.replace('/checkout');
    return;
  }
  account();
}
const tiles = (l) =>
  l.length
    ? '<div class="tiles">' +
      l
        .map(
          (b) =>
            `<article style="--u:45"><b>${esc(b.film)}</b><p>${esc(b.status)} · <a href="/ticket/${encodeURIComponent(b.code)}">View ticket</a></p><p>${esc(b.date)} • ${esc(b.time)}<br>Seats ${esc(b.seats.join(', '))}<br>LKR ${Number(b.total).toLocaleString()} • ${esc(b.code)}</p>${b.canCancel ? `<button data-cancel-test="${esc(b.code)}" onclick="cancelTest(this)">Cancel test booking</button>` : ''}</article>`,
        )
        .join('') +
      '</div>'
    : '<p>None yet.</p>';
function profile(u) {
  panel(
    `My profile</h2><p>${esc(u.email)}</p><div class="row"><input id="nm" aria-label="Name" placeholder="Name" maxlength="60" value="${esc(u.name)}"><input id="mb" type="tel" aria-label="Mobile" placeholder="Mobile number" maxlength="15" value="${esc(u.mobile)}"><button class="play" onclick="saveMe()">Save</button></div><p id="msg" role="status"></p><h2>My tickets</h2><h3>Upcoming</h3>` +
      tiles(u.bookings.filter((b) => b.date >= C.today())) +
      '<h3>Past</h3>' +
      tiles(u.bookings.filter((b) => !(b.date >= C.today()))) +
      `<div class="row"><button onclick="leave('logout')">Log out</button></div>`,
  );
}
async function cancelTest(button) {
  if (!confirm('Cancel this test booking and release the seats?')) return;
  button.disabled = true;
  const result = await call('cancel', { code: button.dataset.cancelTest });
  if (result.error) {
    button.disabled = false;
    return msg(result.error);
  }
  account();
}
async function saveMe() {
  const result = await call('update', { name: q('#nm').value, mobile: q('#mb').value });
  msg(result.error || 'Saved.');
}
async function leave(a) {
  const r = await call(a);
  if (r.error && r.status !== 401) return msg(r.error);
  sessionStorage.removeItem('booking-result');
  sessionStorage.removeItem('continue-checkout');
  last = '';
  S = null;
  list.clear();
  view = { v: 'account' };
  save(true);
  signIn();
}
