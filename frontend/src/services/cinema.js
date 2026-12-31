// A cinema is part of the link, so two tabs can point at different cinemas.
// Only Google sign-in temporarily leaves the site without a cinema parameter.
const cinemaSlug =
  location.pathname === '/auth/callback'
    ? sessionStorage.getItem('google-cinema') || ''
    : new URLSearchParams(location.search).get('cinema') || '';
const cinemaKey = (key) => (cinemaSlug ? key + ':' + cinemaSlug : key);
function cinemaPath(path, slug = cinemaSlug) {
  if (!slug) return path;
  const url = new URL(path, location.origin);
  if (url.origin !== location.origin || url.searchParams.has('cinema')) return path;
  url.searchParams.set('cinema', slug);
  return url.pathname + url.search + url.hash;
}
if (cinemaSlug) {
  const scopeLinks = (root) => {
    for (const link of root.querySelectorAll('a[href^="/"]:not([data-global])')) {
      const path = link.getAttribute('href');
      const scoped = cinemaPath(path);
      if (path !== scoped) link.setAttribute('href', scoped);
    }
  };
  scopeLinks(document);
  new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes)
        if (node.nodeType === 1) {
          if (node.matches('a[href^="/"]:not([data-global])'))
            node.setAttribute('href', cinemaPath(node.getAttribute('href')));
          scopeLinks(node);
        }
  }).observe(document.body, { subtree: true, childList: true });
}
function salesNote() {
  return (
    {
      live: 'Secure checkout with PayHere',
      sandbox: 'Test checkout · No money will be taken',
      off: 'Online booking paused',
      expired: 'Sales paused · Existing tickets are still available',
    }[C.salesMode] || 'Demo cinema · Test payments only'
  );
}
