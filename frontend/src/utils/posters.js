// TMDB artwork for the four original catalogue entries. Uploaded media always wins.
const catalogueMedia = {
  doomsday: [
    'Avengers: Doomsday',
    '9N21RJNwDuYJP5M0Of3mN4xG3IA',
    'bh2OuKvq19jBHsloUVCfPSZZw81',
    'Wb8Tq_HD4E8',
  ],
  dune3: [
    'Dune: Part Three',
    'Ab0xvjvnZIbqKUItfX08jf1qH17',
    'd43fvHQsIMa4kpyhKXw0haEJIvI',
    'uJqaGLmZpGo',
  ],
  jumanji: [
    'Jumanji: Open World',
    'a8xudyesPoFALJ7l56MY27MJivu',
    'qGFuvcXqQdXS5ZNblDlVTOmK6mq',
    'SLiWA0DIMQw',
  ],
  king: ['King', 'tInyP783MTHruydmJMSo7mfag1U', 'mCeqj456ZX9ylpdgOfUAdffF8xM', '6AEju7_sZxg'],
};
function filmMedia(f, index) {
  const resolve = (url) => (url?.startsWith('/api/film-art/') ? API + cinemaPath(url) : url);
  f = { ...f, image: resolve(f.image), poster: resolve(f.poster) };
  const record = catalogueMedia[f.id];
  const [, wide, poster, trailer] = record?.[0] === f.title ? record : [];
  const tmdb = (size, key) =>
    key ? 'https://image.tmdb.org/t/p/' + size + '/' + key + '.jpg' : '';
  const image = f.image || tmdb('w1280', wide);
  const fallback = '/src/art/scene-' + (index % 3) + '.svg';
  return {
    ...f,
    meta: f.meta || '',
    poster: f.poster || tmdb('w500', poster) || image || fallback,
    image: image || f.poster || fallback,
    fallback,
    trailer: /^[\w-]{11}$/.test(f.trailer || trailer) ? f.trailer || trailer : '',
  };
}
const part = (f, i) => String(f.meta || '').split(' • ')[i] || '';
function media(f, b = {}, portrait = false) {
  const kind = portrait && b.mobile ? 'mobile' : 'desktop';
  if (b[kind] && b.revision) return API + cinemaPath('/api/banners/' + b.revision + '/' + kind);
  return f.image;
}
function artwork(f, b = {}, high = false) {
  return `<picture><source media="(max-width:680px)" srcset="${esc(media(f, b, true))}"><img src="${esc(media(f, b))}" data-fallback="${esc(f.fallback)}" alt="" ${high ? 'fetchpriority="high"' : 'loading="lazy"'}></picture>`;
}
const imageAttrs = (f) =>
  `src="${esc(f.poster)}" data-fallback="${esc(f.fallback)}" alt="" loading="lazy"`;
document.addEventListener(
  'error',
  (e) => {
    const el = e.target;
    if (!el.dataset?.fallback) return;
    el.parentElement?.querySelector('source')?.remove();
    el.src = el.dataset.fallback;
    delete el.dataset.fallback;
  },
  true,
);
