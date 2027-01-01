const profileTrigger = mast.querySelector('.profile-link');
const accountSheet = document.createElement('dialog');
accountSheet.className = 'user-sheet';
accountSheet.id = 'account-menu';
accountSheet.setAttribute('aria-label', 'Account');
document.body.append(accountSheet);
const accountTriggers = mast.querySelectorAll('[data-n=account]');
for (const el of accountTriggers) {
  el.setAttribute('aria-controls', accountSheet.id);
  el.setAttribute('aria-expanded', 'false');
  el.setAttribute('aria-haspopup', 'dialog');
}
const accountName = (u) => u.name?.trim() || u.email.split('@')[0];
function portrait(u) {
  const initials = accountName(u)
    .split(/[ ._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((t) => Array.from(t)[0])
    .join('')
    .toUpperCase();
  const src = u.preferences?.avatar;
  return `<span aria-hidden="true" class="user-photo">${src?.startsWith('data:image/webp;base64,') ? '<img src="' + esc(src) + '" alt="">' : esc(initials)}</span>`;
}
const noticeCount = () =>
  C.films.filter((f) => list.has(f.id) && showsFor(f).length).length + reminders.size;
let currentAccount, summaryPending;
function updateIdentity(u) {
  currentAccount = u?.email ? u : null;
  profileTrigger.innerHTML = currentAccount
    ? portrait(u) + '<span>' + esc(accountName(u).split(' ')[0]) + '</span>' + icon('right')
    : icon('account') + 'Sign in';
  profileTrigger.setAttribute(
    'aria-label',
    currentAccount ? 'Account for ' + accountName(u) : 'Sign in to your account',
  );
  const bell = document.getElementById('open-news');
  bell.classList.toggle('has-news', noticeCount() > 0);
}
async function accountSummary() {
  if (!summaryPending)
    summaryPending = call('me').finally(() => {
      summaryPending = null;
    });
  const user = await summaryPending;
  if (user.email || user.status === 401) updateIdentity(user);
  return user;
}
const menuLabels = {
  English: [
    'My bookings',
    'My list',
    'Notifications',
    'Profile settings',
    'Preferences',
    'Security',
    'Help & support',
    'Sign out',
    'View QR ticket',
  ],
  Tamil: [
    'எனது முன்பதிவுகள்',
    'எனது பட்டியல்',
    'அறிவிப்புகள்',
    'சுயவிவரம்',
    'விருப்பங்கள்',
    'பாதுகாப்பு',
    'உதவி',
    'வெளியேறு',
    'QR டிக்கெட்',
  ],
  Sinhala: [
    'මගේ වෙන්කිරීම්',
    'මගේ ලැයිස්තුව',
    'දැනුම්දීම්',
    'පැතිකඩ',
    'මනාප',
    'ආරක්ෂාව',
    'උදව්',
    'ඉවත් වන්න',
    'QR ටිකට්පත',
  ],
};
function positionMenu() {
  const box = profileTrigger.getBoundingClientRect();
  accountSheet.style.setProperty('--anchor', Math.max(8, innerWidth - box.right) + 'px');
  accountSheet.style.setProperty('--top', Math.max(12, box.bottom + 10) + 'px');
}
addEventListener('resize', () => {
  if (accountSheet.open) positionMenu();
});
accountSheet.onclose = () => {
  if (accountSheet.open) return;
  for (const el of accountTriggers) el.setAttribute('aria-expanded', 'false');
  accountSheet.replaceChildren();
};
accountSheet.onclick = (e) => {
  const r = accountSheet.getBoundingClientRect();
  if (
    e.target === accountSheet &&
    (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
  )
    accountSheet.close();
};
async function accountMenu() {
  if (accountSheet.open) return accountSheet.close();
  const u = await accountSummary();
  if (!u.email) return account();
  if (accountSheet.open) return;
  positionMenu();
  accountSheet.innerHTML = `<button class="user-handle" aria-label="Close account menu"><i></i></button><div class="user-content"></div>`;
  const handle = accountSheet.firstElementChild,
    target = accountSheet.lastElementChild;
  handle.onclick = () => accountSheet.close();
  let start;
  handle.onpointerdown = (e) => {
    start = e.clientY;
    handle.setPointerCapture(e.pointerId);
  };
  handle.onpointerup = (e) => {
    if (e.clientY - start > 45) accountSheet.close();
  };
  function draw(user) {
    const labels = menuLabels[user.preferences?.language] || menuLabels.English;
    const upcoming = (user.bookings || [])
      .filter((b) => ['confirmed', 'paid'].includes(b.status) && ticketDate(b) > Date.now())
      .sort((a, b) => ticketDate(a) - ticketDate(b));
    const b = upcoming[0],
      f = b && C.films.find((x) => x.title === b.film);
    function row(symbol, text, href, count) {
      const tag = href ? 'a' : 'button';
      return `<${tag} ${href ? 'href="' + href + '"' : 'data-command="' + symbol + '"'}>${icon(symbol)}<span>${esc(text)}</span>${count ? '<b>' + count + '</b>' : ''}${symbol === 'exit' ? '' : icon('right')}</${tag}>`;
    }
    target.innerHTML = `<div class="user-head">${portrait(user)}<div><strong>${esc(accountName(user))}</strong><small>${esc(user.email)}</small>${user.verified ? '<small class="verified">✓ Email verified</small>' : ''}</div></div>
 ${b ? `<a class="user-ticket" href="/ticket/${encodeURIComponent(b.code)}">${f ? '<img ' + imageAttrs(f) + '>' : icon('ticket')}<span><small>YOUR NEXT VISIT</small><strong>${esc(b.film)}</strong>${showLabel(b)}${C.hallNames?.[b.hallId] ? ' · ' + esc(C.hallNames[b.hallId]) : ''} · ${esc(b.seats.join(', '))}<b>${labels[8]} →</b></span></a>` : ''}
 <div class="user-group">${row('ticket', labels[0], '/account#my-bookings', upcoming.length)}${row('grid', 'Switch cinema', '/cinemas')}${row('list', labels[1], '/my-list', list.size)}${row('bell', labels[2], null, noticeCount())}</div>
 <div class="user-group">${row('account', labels[3], '/account#personal')}${row('settings', labels[4], '/account#preferences')}${row('shield', labels[5], '/account#security')}${row('help', labels[6], '/help')}</div>
 <div class="user-group">${row('exit', labels[7])}</div>`;
    target.querySelector('[data-command=bell]').onclick = () => {
      accountSheet.close();
      document.querySelector('#open-news').click();
    };
    target.querySelector('[data-command=exit]').onclick = async () => {
      accountSheet.close();
      await leave('logout');
    };
    target.querySelectorAll('a').forEach((a) => (a.onclick = () => accountSheet.close()));
  }
  draw(u);
  accountSheet.showModal();
  for (const el of accountTriggers) el.setAttribute('aria-expanded', 'true');
  const access = await adminApi('access');
  if (!target.isConnected || !accountSheet.open || currentAccount?.email !== u.email) return;
  const role = { counter: 'Counter', manager: 'Manager', owner: 'Owner' }[access.role];
  if (role && !access.error && !access.step) {
    const link = document.createElement('a');
    link.href = '/admin';
    link.innerHTML = icon('grid') + '<span>' + role + ' dashboard</span>' + icon('right');
    target.lastElementChild.prepend(link);
  }
}
if (
  location.pathname !== '/' &&
  location.pathname !== '/account' &&
  !location.pathname.startsWith('/admin') &&
  !location.pathname.startsWith('/super-admin') &&
  !location.pathname.startsWith('/auth/')
)
  accountSummary();
