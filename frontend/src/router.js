const routePath = () => location.pathname.replace(/\/+$/, '') || '/';
async function route() {
  const p = routePath();
  if (p === '/super-admin') return platformConsole();
  if (p === '/cinemas') return cinemaDirectory();
  if (p === '/business') return startCinema();
  if (p === '/payment/return' || p === '/payment/cancel') return paymentResult(p);
  if (p === '/auth/callback') return finishGoogle();
  if (p === '/admin' || p.startsWith('/admin/')) return admin();
  if (p === '/booking/result') return ticketPage(true);
  if (/^\/ticket\/[^/]+$/.test(p)) return ticketPage();
  if (p === '/help') return customerHelp();
  if (p === '/terms') return customerPolicy('Terms of service');
  if (p === '/privacy') return customerPolicy('Privacy policy');
  if (p === '/refund-policy') return customerPolicy('Refund policy');
  if (p === '/account') return account();
  catalogueLoading();
  try {
    await catalogReady;
  } catch {
    return staticPage(
      'Catalogue unavailable',
      '<a href="/cinemas">Choose cinema</a> · <a href="/">Try again</a>',
    );
  }
  if (routePath() !== p) return;
  if (p === '/checkout') return checkoutPage();
  if (/^\/movies\/[^/]+$/.test(p)) {
    if (history.state?.v === 'draw' && S && p === '/movies/' + encodeURIComponent(S.film))
      return checkoutPage(true);
    return customerMovieDetails();
  }
  if (p === '/showtimes') return showtimePage();
  if (p === '/movies') return movies();
  if (p === '/my-list') return myList();
  if (p === '/') return home();
  return staticPage('Page not found', '<a href="/">Home</a>');
}
addEventListener('popstate', route);
route();
