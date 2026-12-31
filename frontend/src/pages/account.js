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
  nav(location.hash === '#my-bookings' ? 'ticket' : 'account');
  panel('Loading…</h2>');
  const u = await accountSummary();
  if (routePath() !== '/account') return;
  if (u.error && u.status !== 401)
    return panel(
      'Account unavailable</h2><p role="alert">' +
        esc(u.error) +
        '</p><button onclick="account()">Retry</button>',
    );
  u.email ? profile(u) : signIn();
}
async function leave(a, everywhere = false) {
  const r = await call(a, { everywhere });
  if (r.error && r.status !== 401) return notify(r.error);
  for (const key of Object.keys(sessionStorage)) {
    if (
      /^(cs2|booking-result|continue-checkout|cs-party|cinema-movie-filters|resume-setup)(:|$)/.test(
        key,
      )
    )
      sessionStorage.removeItem(key);
  }
  sessionStorage.removeItem('start-cinema');
  sessionStorage.removeItem('google-cinema');
  sessionStorage.removeItem('google-entry');
  last = '';
  S = null;
  list.clear();
  reminders.clear();
  view = { v: 'account' };
  save(true);
  updateIdentity(null);
  location.replace(cinemaPath('/account'));
}

function profile(u) {
  const p = { ...u.preferences };
  const choices = (entries, current) =>
    entries.map((x) => `<option ${current === x ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const languages = ['English', 'Tamil', 'Sinhala', 'Hindi'];
  const check = (name, label, value, checked, disabled = false) =>
    `<label class="pref-check"><input type="checkbox" name="${name}" value="${value}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}>${label}</label>`;
  app.innerHTML = `<div class="profile-page">
 <div class="profile-heading"><div><small>MY ACCOUNT</small><h1>Welcome, <span id="welcome">${esc(accountName(u).split(' ')[0])}</span></h1></div><button id="logout">${icon('exit')} Sign out</button></div>
 <div class="profile-links">${[
   ['my-bookings', 'My bookings'],
   ['personal', 'Profile'],
   ['preferences', 'Preferences'],
   ['security', 'Security'],
   ['privacy', 'Privacy'],
 ]
   .map(([id, label]) => `<a href="#${id}">${label}</a>`)
   .join('')}</div>
 <section id="my-bookings"><h2>My bookings</h2><p><span data-cinema>${esc(C.cinema || 'CineSeat')}</span> · <a href="/cinemas">Switch cinema</a></p><div id="booking-list"></div></section>
 <form id="profile-form" class="profile-grid">
 <section class="glass" id="personal"><h2>Personal details</h2>
 <div class="photo-editor"><div id="photo">${portrait(u)}</div><button type="button" id="upload-photo">Choose photo</button><button type="button" id="remove-photo" ${p.avatar ? '' : 'hidden'}>Remove</button><input type="file" hidden accept="image/jpeg,image/webp,image/png" id="photo-file"></div>
 <small>JPG, PNG or WebP up to 10 MB</small>
 <label>Full name<input name="name" id="nm" maxlength="60" autocomplete="name" value="${esc(u.name)}"></label>
 <label>Email ${u.verified ? '· Verified' : ''}<input readonly value="${esc(u.email)}"></label>
 <label>Mobile number<input name="mobile" type="tel" autocomplete="tel" maxlength="15" id="mb" value="${esc(u.mobile)}"></label></section>
 <section class="glass" id="preferences"><h2>Preferences</h2>
 <label>Account menu language<select name="language">${choices(languages.slice(0, 3), p.language)}</select></label>
 <label>Preferred seats for automatic selection<select name="seat"><option value="">Any category</option>${choices(['Standard', 'Premium', 'Recliner', 'VIP'], p.seat)}</select></label>
 <fieldset><legend>Favourite movie languages</legend>${languages.map((x) => check('movies', x, x, p.movies?.includes(x))).join('')}</fieldset>
 ${check('reminders', 'Email reminders for new bookings', 'yes', p.reminders, !u.emailEnabled)}
 ${!u.emailEnabled ? '<small>Reminder delivery is currently unavailable.</small>' : ''}
 ${check('promotions', 'Allow promotional updates', 'yes', p.promotions)}</section>
 <div class="profile-save"><span id="msg" role="status"></span><button class="play">Save changes</button></div></form>
 <div class="profile-grid"><section class="glass" id="security"><h2>Sign-in & security</h2>
 <p>Customer sign-in uses Google or an email code.</p>
 <p>${u.authenticator ? 'Authenticator connected' : 'Staff password and authenticator settings are available through staff sign-in.'}</p>
 <div id="staff-security"><a href="/admin/login">Staff sign-in</a></div>
 <h3>Sessions</h3><div id="sessions">Checking sessions…</div>
 <button id="all-logout">Sign out on all devices</button></section>
 <section class="glass" id="privacy"><h2>Privacy</h2><p>Download your profile, preferences and booking history. Keep the file private.</p>
 <button id="download-profile">${icon('export')} Download my data</button>
 <details><summary>Request account deletion</summary><p>The cinema owner reviews requests to protect active tickets and booking records. Your account stays open until review.</p>
 <div id="request-status"></div></details><a href="/help">Help & support</a></section></div></div>`;
  bookingList(u.bookings || []);
  const root = q('.profile-page'),
    form = q('#profile-form'),
    photo = q('#photo-file');
  function setPhoto(avatar) {
    p.avatar = avatar;
    q('#photo').innerHTML = portrait({ ...u, preferences: p });
    q('#remove-photo').hidden = !avatar;
    msg('Save changes to update your photo.');
  }
  q('#upload-photo').onclick = () => photo.click();
  q('#remove-photo').onclick = () => setPhoto('');
  photo.onchange = () => {
    const file = photo.files[0];
    photo.value = '';
    if (!file) return;
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 10 * 1024 * 1024
    )
      return notify('Choose a JPG, PNG or WebP under 10 MB.');
    framePoster(
      URL.createObjectURL(file),
      (bytes) => {
        if (root.isConnected) setPhoto('data:image/webp;base64,' + bytes);
      },
      true,
    );
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const values = {
      name: data.get('name').trim(),
      mobile: data.get('mobile').trim(),
      preferences: {
        avatar: p.avatar || '',
        language: data.get('language'),
        movies: data.getAll('movies'),
        seat: data.get('seat'),
        promotions: data.has('promotions'),
        reminders: u.emailEnabled ? data.has('reminders') : !!p.reminders,
      },
    };
    form.inert = true;
    const result = await call('update', { ...values, expectedEmail: u.email });
    form.inert = false;
    if (!root.isConnected) return;
    if (result.error) return msg(result.error);
    Object.assign(u, values);
    updateIdentity(u);
    q('#welcome').textContent = accountName(u).split(' ')[0];
    msg('Changes saved.');
  };
  q('#logout').onclick = () => leave('logout');
  q('#all-logout').onclick = () => {
    if (confirm('Sign out on every device including this one?')) leave('logout', true);
  };
  q('#download-profile').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob(
        [JSON.stringify({ ...u, myList: [...list], movieReminders: [...reminders] }, null, 2)],
        { type: 'application/json' },
      ),
    );
    a.download = 'cineseat-account.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  async function options(op = 'read', confirmation) {
    const result = await call('options', { op, expectedEmail: u.email, confirm: confirmation });
    if (!root.isConnected) return;
    const target = q('#request-status');
    if (result.error) {
      if (op === 'read') q('#sessions').textContent = 'Session information is unavailable.';
      target.textContent = result.error;
      return;
    }
    q('#sessions').innerHTML =
      result.sessions
        ?.map(
          (s) =>
            `<p>${s.current ? 'This session' : 'Other session'} ${s.created ? '· ' + esc(new Date(s.created).toLocaleDateString('en-GB')) : ''}</p>`,
        )
        .join('') || 'No session details available.';
    target.innerHTML = result.requested
      ? '<p>Pending review</p><button>Withdraw request</button>'
      : '<label>Type DELETE to request review<input autocomplete="off"></label><button disabled>Submit request</button>';
    const input = target.querySelector('input'),
      button = target.querySelector('button');
    if (input) input.oninput = () => (button.disabled = input.value !== 'DELETE');
    button.onclick = () => {
      button.disabled = true;
      options(input ? 'request' : 'withdraw', input?.value);
    };
  }
  options();
  adminApi('access').then((access) => {
    if (!root.isConnected || !access.role || access.step || access.error) return;
    q('#staff-security').innerHTML =
      '<a href="/admin">Staff dashboard</a> · <button>Reset staff password</button>';
    q('#staff-security button').onclick = () => recoveryForm(u.email);
  });
  if (
    ['#personal', '#security', '#privacy', '#preferences', '#my-bookings'].includes(location.hash)
  )
    q(location.hash).scrollIntoView();
}
