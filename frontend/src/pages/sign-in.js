// Customer and employee entry points share a Google redirect, never a role selector.
const googleButton = `<button type="button" class="main google-login" id="google-login">
  <svg aria-hidden="true" viewBox="0 0 18 18" width="20" height="20">
    <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.252-.164-1.841H9v3.482h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.909c1.702-1.567 2.683-3.875 2.683-6.616z"/>
    <path fill="#34A853" d="M9 18c2.43 0 4.468-.806 5.957-2.184l-2.909-2.259c-.806.54-1.837.859-3.048.859-2.344 0-4.329-1.584-5.036-3.711H.957v2.332A9 9 0 0 0 9 18z"/>
    <path fill="#FBBC05" d="M3.964 10.705A5.41 5.41 0 0 1 3.682 9c0-.592.102-1.169.282-1.705V4.963H.957A9 9 0 0 0 0 9c0 1.452.348 2.827.957 4.037l3.007-2.332z"/>
    <path fill="#EA4335" d="M9 3.584c1.321 0 2.507.454 3.44 1.345l2.581-2.581C13.464.896 11.426 0 9 0A9 9 0 0 0 .957 4.963l3.007 2.332C4.671 5.168 6.656 3.584 9 3.584z"/>
  </svg>Continue with Google</button>`;
const emailField = (staff, email = '') =>
  `<label>Email address<input required type="email" name="email" id="${staff ? 'admin-email' : 'em'}" autocomplete="${staff ? 'username' : 'email'}" value="${esc(email)}" placeholder="you@example.com" maxlength="254"></label>`;
const digitsField = (label, name = 'code', optional = false) =>
  `<label>${label}<input id="${name === 'code' ? 'otp' : name}" name="${name}" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="${optional ? 'off' : 'one-time-code'}" placeholder="6-digit code" ${optional ? '' : 'required'}></label>`;
let cooldown;
function authCard(title, body, staff = true, message = '') {
  clearInterval(cooldown);
  app.innerHTML = `<section class="admin-shell auth-shell"><div class="admin-card auth-card">
    <p class="eyebrow">${staff ? 'CINEMA STAFF' : 'MY ACCOUNT'}</p>
    <h1>${title}</h1>${body}
    <p class="auth-msg" role="status" aria-live="polite">${esc(message)}</p>
    <div class="auth-foot">${staff ? '<a href="/account">Customer sign in</a>' : '<a href="/admin/login">Staff sign in</a>'}</div>
  </div></section>`;
  return q('.auth-card');
}
// Disable every control during submission, including alternate sign-in paths.
async function authAction(card, action) {
  if (card.dataset.busy) return;
  card.dataset.busy = '1';
  const status = card.querySelector('[role=status]');
  const controls = [...card.querySelectorAll('input,button,select')].filter((el) => !el.disabled);
  controls.forEach((el) => (el.disabled = true));
  status.textContent = 'Please wait…';
  try {
    const r = await action();
    if (card.isConnected) status.textContent = r?.error || '';
  } catch {
    status.textContent = 'Unable to finish. Please try again.';
  } finally {
    if (card.isConnected && status.textContent)
      motion(
        card,
        [
          { transform: 'translateX(-4px)' },
          { transform: 'translateX(4px)' },
          { transform: 'translateX(0)' },
        ],
        180,
      );
    delete card.dataset.busy;
    controls.forEach((el) => (el.disabled = false));
  }
}
function authForm(card, action) {
  card.querySelector('form').onsubmit = (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    authAction(card, () => action(values));
  };
}
function connectGoogle(card, staff) {
  card.querySelector('#google-login').onclick = () =>
    authAction(card, async () => {
      const r = await call('google', { staff });
      if (r.error) return r;
      sessionStorage.setItem('google-cinema', cinemaSlug);
      sessionStorage.setItem(
        'google-entry',
        staff ? (routePath() === '/super-admin' ? 'platform' : 'staff') : 'customer',
      );
      save();
      location.assign(r.url);
    });
}
async function finishGoogle() {
  const params = new URLSearchParams(location.search);
  const platform = sessionStorage.getItem('google-entry') === 'platform';
  const staff = platform || sessionStorage.getItem('google-entry') === 'staff';
  sessionStorage.removeItem('google-entry');
  sessionStorage.removeItem('google-cinema');
  history.replaceState({}, '', cinemaPath(staff ? '/admin/login' : '/account'));
  app.innerHTML = '<p role="status">Completing Google sign-in…</p>';
  const r = await call('google-return', { code: params.get('code') });
  if (r.error) {
    const error = params.has('error') ? 'Google sign-in cancelled. You can try again.' : r.error;
    if (platform) return location.replace('/super-admin?cancelled');
    return staff ? adminLogin(error) : signIn(error);
  }
  if (r.staff && platform) return location.replace('/super-admin');
  if (r.staff) return location.replace(cinemaPath('/admin/login'));
  customerSignedIn();
}
function customerSignedIn() {
  if (sessionStorage.getItem('start-cinema')) {
    sessionStorage.removeItem('start-cinema');
    return location.replace('/business');
  }
  if (sessionStorage.getItem(cinemaKey('continue-checkout')) && S?.seats?.length) {
    sessionStorage.removeItem(cinemaKey('continue-checkout'));
    return location.replace(cinemaPath('/checkout'));
  }
  account();
}
function signIn(message = '', email = '') {
  const card = authCard(
    'Sign in',
    `
    <p>${sessionStorage.getItem(cinemaKey('continue-checkout')) ? 'Continue to checkout with your selected seats.' : 'Find your tickets and manage your bookings.'}</p>
    ${googleButton}
    <div class="auth-or">or use email</div>
    <form method="post">${emailField(false, email)}
    <button class="play" id="send">Send code</button></form>
    <small>We’ll email you a six-digit sign-in code.</small>`,
    false,
    message,
  );
  connectGoogle(card, false);
  authForm(card, async ({ email }) => {
    const r = await call('code', { email });
    if (r.error || !card.isConnected) return r;
    codeForm(email, false);
  });
}
function adminLogin(message = '', email = '') {
  if (routePath() === '/admin/subscription') sessionStorage.setItem(cinemaKey('resume-setup'), '1');
  history.replaceState({ v: 'admin-login' }, '', cinemaPath('/admin/login'));
  const card = authCard(
    'Staff sign in',
    `
    <p>Use your invited cinema account. <a href="/cinemas">Switch cinema</a></p>
    <form method="post">${emailField(true, email)}
    <label>Password<input name="password" type="password" required maxlength="128" autocomplete="current-password"></label>
    <button class="play">Sign in</button></form>
    <button class="link" id="recover">Set or reset password</button>
    <div class="auth-or">owners can also use</div>${googleButton}`,
    true,
    message,
  );
  connectGoogle(card, true);
  q('#recover').onclick = () => recoveryForm(q('#admin-email').value);
  authForm(card, async (values) => {
    const r = await call('password', values);
    if (r.error || !card.isConnected) return r;
    admin();
  });
}
function recoveryForm(email) {
  const card = authCard(
    'Set a password',
    `
    <p>For new invitations and forgotten passwords. Enter the address your cinema invited.</p>
    <form method="post">${emailField(true, email)}<button class="play">Send recovery code</button></form>
    <button class="link" id="back-login">Back to sign in</button>`,
  );
  q('#back-login').onclick = () => adminLogin();
  authForm(card, async ({ email }) => {
    const r = await call('recovery', { email });
    if (r.error || !card.isConnected) return r;
    codeForm(email, true);
  });
}
function codeForm(email, staff) {
  const card = authCard(
    staff ? 'Set a password' : 'Check your email',
    `
    <p>${staff ? 'If this address has active staff access, a recovery code will arrive at' : 'Enter the code sent to'} <b>${esc(email)}</b>.</p>
    <form method="post">${digitsField(staff ? 'Recovery code' : 'Email code')}
    ${
      staff
        ? `<input type="hidden" autocomplete="username" value="${esc(email)}">
      ${digitsField('Authenticator code (if already set up)', 'authenticator', true)}
      <label>New password<input type="password" name="password" minlength="12" maxlength="128" required autocomplete="new-password" placeholder="At least 12 characters"></label>
      <label>Confirm password<input type="password" name="confirm" required autocomplete="new-password"></label>`
        : ''
    }
    <button class="play">${staff ? 'Save password' : 'Sign in'}</button></form>
    <div class="auth-actions"><button id="resend" class="link" disabled>Resend code in 60s</button>
    <button class="link" id="change-email">Change email</button></div>`,
    staff,
  );
  const link = q('#resend');
  const startTimer = () => {
    const until = Date.now() + 60000;
    clearInterval(cooldown);
    link.disabled = true;
    link.textContent = 'Resend code in 60s';
    cooldown = setInterval(() => {
      if (!card.isConnected) return clearInterval(cooldown);
      const left = Math.ceil((until - Date.now()) / 1000);
      if (left > 0) return (link.textContent = 'Resend code in ' + left + 's');
      clearInterval(cooldown);
      link.textContent = 'Resend code';
      link.disabled = false;
    }, 1000);
  };
  startTimer();
  link.onclick = async () => {
    if (link.disabled || card.dataset.busy) return;
    let sent = false;
    await authAction(card, async () => {
      const r = await call(staff ? 'recovery' : 'code', { email });
      sent = !r.error;
      return r;
    });
    if (sent && card.isConnected) {
      q('#otp').value = '';
      startTimer();
      q('#otp').focus();
    }
  };
  q('#change-email').onclick = () => (staff ? recoveryForm(email) : signIn('', email));
  q('#otp').focus();
  authForm(card, async ({ code, password, confirm, authenticator }) => {
    if (staff && password !== confirm) return { error: 'Passwords must match.' };
    const r = staff
      ? await call('reset', { email, code, password, authenticator })
      : await call('verify', { email, code });
    if (r.error || !card.isConnected) return r;
    if (staff) adminLogin('Password saved. Sign in with your new password.', email);
    else customerSignedIn();
  });
}
function staffNext(result) {
  if (result.step === 'mfa') return staffMfa();
  adminLogin(
    result.step === 'expired'
      ? 'Your staff session expired. Sign in again.'
      : 'Use your staff credentials to continue.',
  );
}
async function configureFactor(card, complete) {
  const box = card.querySelector('.factor');
  const r = await call('mfa');
  if (!card.isConnected) return;
  if (r.error) {
    box.textContent = r.error;
    const retry = document.createElement('button');
    retry.className = 'link';
    retry.textContent = 'Try again';
    retry.onclick = () => {
      box.textContent = 'Checking authenticator…';
      configureFactor(card, complete);
    };
    box.append(retry);
    return;
  }
  box.innerHTML = `${r.qr ? '<p>Scan this QR code with your authenticator app, then enter the code it shows.</p><img alt="Scan in your authenticator app">' : '<p>Enter the current code from your authenticator app.</p>'}
    <form method="post">${
      r.factors.length > 1
        ? selectField(
            'factor',
            'Authenticator',
            r.factors.map((f, i) => [f.id, f.name || 'Device ' + (i + 1)]),
          )
        : ''
    }
    ${digitsField('Authenticator code')}<button class="play">Verify</button></form>`;
  if (r.qr && r.qr.startsWith('data:image/svg+xml;utf-8,')) {
    if (r.uri?.startsWith('otpauth://totp/')) {
      const open = document.createElement('a');
      open.href = r.uri;
      open.textContent = 'Open an authenticator on this device';
      open.rel = 'noreferrer';
      box.querySelector('img').after(open);
    }
    box.querySelector('img').src =
      'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(r.qr.split(',').slice(1).join(','));
  }
  box.querySelector('input').focus();
  authForm(card, async ({ code, factor }) => {
    const done = await call('mfa-verify', { code, factor: factor || r.factors[0].id });
    if (done.error || !card.isConnected) return done;
    complete();
  });
}
function staffMfa() {
  const card = authCard(
    'Verify sign in',
    `<div class="factor">Checking authenticator…</div>
    <button class="link" id="cancel-mfa">Sign out</button>`,
  );
  q('#cancel-mfa').onclick = async () => {
    const r = await call('logout');
    if (!r.error || r.status === 401) adminLogin();
    else card.querySelector('[role=status]').textContent = r.error;
  };
  configureFactor(card, admin);
}
function confirmOwnerAction() {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'auth-card admin-card';
    dialog.innerHTML = `<h2>Confirm it’s you</h2><div class="factor">Checking authenticator…</div>
      <p role="status"></p><button class="link" id="cancel-confirm">Cancel</button>`;
    document.body.append(dialog);
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === 'verified');
    };
    dialog.querySelector('#cancel-confirm').onclick = () => dialog.close();
    dialog.showModal();
    configureFactor(dialog, () => dialog.close('verified'));
  });
}
