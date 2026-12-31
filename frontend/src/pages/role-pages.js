const staticPage = (title, body) => {
  nav(routePath().startsWith('/ticket/') || routePath() === '/booking/result' ? 'ticket' : '');
  app.innerHTML = `<section class="panel static-page"><p class="eyebrow" data-cinema>${esc(C.cinema || 'CineSeat')}</p><h1>${title}</h1>${body}</section>`;
};
function customerMovieDetails() {
  const id = decodeURIComponent(location.pathname.split('/').pop());
  if (!C.films.some((f) => f.id === id))
    return staticPage('Film unavailable', '<a href="/movies">Browse films</a>');
  film(id);
}
async function checkoutPage(choose = false) {
  const show = C.shows.find((s) => s.id === S?.show && (!s.film || s.film === S.film));
  if (!show && S?.film) return closedCheckout();
  if (
    !show ||
    !C.halls[show.hall] ||
    !C.films.some((f) => f.id === S.film) ||
    (!choose && !S?.seats?.length)
  ) {
    history.replaceState({}, '', cinemaPath('/movies'));
    return movies();
  }
  const path = routePath(),
    selected = S;
  if (choose && S.hold) {
    await api('/api/hold', { release: true, show: S.show, hold: S.hold });
    if (path !== routePath() || selected !== S) return;
    delete S.hold;
    delete S.expires;
    save();
  }
  const r = await api('/api/taken?show=' + encodeURIComponent(S.show));
  if (path !== routePath() || selected !== S) return;
  if (r.error)
    return staticPage('Could not load seats', '<button onclick="route()">Try again</button>');
  if (r.open === false) return closedCheckout();
  S.deadline = r.deadline;
  if (!choose && S.hold && S.seats.length === S.adult + S.child) {
    if (Date.parse(S.expires) <= Date.parse(r.now)) return closedCheckout(true);
    return details();
  }
  S.taken = unavailableSeats(r);
  S.seats = S.seats.filter(
    (id) => !S.taken.includes(id) && C.seats(show.hall).some((s) => s.id === id),
  );
  if (choose || S.seats.length !== S.adult + S.child) {
    if (!choose) history.replaceState({}, '', cinemaPath('/movies/' + encodeURIComponent(S.film)));
    view = { v: 'draw' };
    draw();
    if (!choose)
      q('.counts').insertAdjacentHTML(
        'beforebegin',
        '<p role="alert">Some seats were taken. Please choose replacements.</p>',
      );
  } else details();
}
async function ticketPage(result = false) {
  const path = routePath();
  const code = result
    ? sessionStorage.getItem(cinemaKey('booking-result'))
    : decodeURIComponent(path.split('/').pop());
  if (!code)
    return staticPage(
      'Booking result',
      '<p>No recent booking in this tab.</p><a href="/account">My tickets</a>',
    );
  staticPage('Ticket', '<p role="status">Loading ticket…</p>');
  const r = await api('/api/ticket/' + encodeURIComponent(code));
  if (routePath() !== path) return;
  if (r.error)
    return staticPage(
      esc(r.error),
      '<p>Only the booking owner or staff for that cinema can view this ticket.</p><a href="/account">Account</a>',
    );
  await catalogReady.catch(() => {});
  if (routePath() === path) showPass(r, result);
}
function customerHelp() {
  staticPage(
    'Help',
    `<p class="note">DRAFT FOR REVIEW</p>
 <div class="row"><a class="button" href="/showtimes">Find a show</a><a class="button" href="/account#my-bookings">My bookings</a></div><h2>Find a screening</h2><p>Open Movies and select a film to see available dates and times. Select the number of adults and children, then choose adult seats first. Grey seats are already reserved.</p>
 <h2>Finish a booking</h2><p>Select Continue and confirm. Sign in with Google or enter the latest code sent to your email. Seats are checked again before confirmation. If one was taken, choose a replacement.</p>
 <h2>Find a ticket</h2><p>Sign in to <a href="/account">Account</a> with the email used for booking. Select View ticket and show it to staff. For a counter purchase, bring your printed ticket.</p>
 <h2>Change a booking</h2><p>Open your ticket in My bookings. Available options depend on the cinema’s rules and how soon your film starts. Review the new time and seats before you confirm.</p>
 <h2>Need support?</h2><p>Ask the cinema staff for help with your booking reference and screening date. Keep your sign-in code private.</p>
 <p><a href="/terms">Terms</a> · <a href="/privacy">Privacy</a> · <a href="/refund-policy">Refund policy</a></p>`,
  );
}
function customerPolicy(title) {
  const text = {
    'Terms of service': `<h2>Using CineSeat</h2><p>Keep your email sign-in code private. Check the film, screening time, seats and total before confirming a booking. A selection alone does not reserve seats.</p>
 <h2>Admission</h2><p>Present your ticket for the cinema and date shown. A checked-in ticket cannot be used for a second entry. Check whether your cinema offers test or live checkout before confirming.</p>
 <p>[Add cinema operator details, conditions of entry and approved terms.]</p>`,
    'Privacy policy': `<h2>Information used</h2><p>CineSeat uses your email for sign-in and ticket retrieval. Your profile can include a name and mobile number. Counter bookings may include a name and phone number.</p>
 <h2>Where it goes</h2><p>Supabase provides authentication and booking storage. For PayHere payments, billing contact and order details are shared with PayHere. Brevo delivers sign-in emails. When enabled, Resend delivers ticket emails and reminders. If you choose Google, Google verifies your account and shares your email and basic profile with Supabase. Cinema staff can look up bookings for their cinema. Your current seat selection and saved list are stored in this browser tab.</p>
 <p>[Add retention periods, privacy contact and the procedure for data requests.]</p>`,
    'Refund policy': `<h2>Check your booking</h2><p>Open Account and review your ticket status. For a counter sale, keep the printed ticket. The counter records whether payment was cash or card. CineSeat does not process card charges or issue automatic refunds.</p>
 <h2>Request a review</h2><p>Contact the cinema with the screening date and booking reference. Never share your sign-in code or card details.</p>
 <p>[Add support contact, eligibility, deadlines, exceptions and processing times once approved.]</p>`,
  };
  staticPage(
    title,
    '<p class="note">DRAFT FOR REVIEW</p>' +
      text[title] +
      '<p><a href="/help">Booking help</a></p>',
  );
}
