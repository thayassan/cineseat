// Current films and posters from TMDB. Set TMDB_KEY to your v3 API key.
const API = 'https://api.themoviedb.org/3',
  IMG = 'https://image.tmdb.org/t/p/';
const clean = (t) => String(t || '').replace(/[<>"'`$\\]/g, (c) => (c == "'" ? '’' : ''));
async function get(path, key) {
  const r = await fetch(
    API + path + (path.includes('?') ? '&' : '?') + 'api_key=' + encodeURIComponent(key),
    { signal: AbortSignal.timeout(8000) },
  );
  if (!r.ok) throw new Error('TMDB replied ' + r.status);
  return r.json();
}
module.exports = async (key) => {
  const list = (await get('/movie/now_playing?language=en-US&page=1', key)).results
    .filter(
      (m) => m.poster_path && m.backdrop_path && ['en', 'ta', 'si'].includes(m.original_language),
    )
    .slice(0, 8);
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  return Promise.all(
    list.map(async (m, i) => {
      const d = await get('/movie/' + m.id + '?append_to_response=credits,videos', key);
      const run = d.runtime
        ? Math.floor(d.runtime / 60) + 'h ' + String(d.runtime % 60).padStart(2, '0') + 'm'
        : 'Not listed';
      return {
        id: 'tm' + m.id,
        title: clean(d.title),
        about: clean(d.overview),
        hue: (i * 47) % 360,
        runtime: run,
        cast:
          clean(
            (d.credits?.cast || [])
              .slice(0, 3)
              .map((c) => c.name)
              .join(', '),
          ) || 'Not listed',
        meta: [
          String(d.release_date || '').slice(0, 4),
          names.of(d.original_language),
          clean(d.genres?.[0]?.name || 'Film'),
          run,
        ].join(' • '),
        score: Math.round((d.vote_average || 0) * 10),
        trailer:
          (d.videos?.results || []).find(
            (v) => v.site == 'YouTube' && v.type == 'Trailer' && /^[\w-]+$/.test(v.key),
          )?.key || '',
        image: IMG + 'w1280' + d.backdrop_path,
        poster: IMG + 'w500' + d.poster_path,
      };
    }),
  );
};

const languages = new Intl.DisplayNames(['en'], { type: 'language' });
const languageOf = (m) =>
  /^[a-z]{2}$/.test(m.original_language) ? languages.of(m.original_language) : '';
function artwork(path, size = 'w500') {
  return /^\/[\w-]+\.(jpg|png|webp)$/i.test(path) ? IMG + size + path : '';
}
module.exports.lookup = async (key, { q, id }) => {
  if (!id) {
    const { results } = await get(
      '/search/movie?include_adult=false&query=' + encodeURIComponent(q.trim()),
      key,
    );
    return {
      items: results
        .filter((m) => !m.adult)
        .slice(0, 8)
        .map((m) => ({
          id: m.id,
          title: m.title,
          original: m.original_title,
          language: languageOf(m),
          year: m.release_date?.slice(0, 4),
          poster: artwork(m.poster_path, 'w92'),
        })),
    };
  }
  const m = await get('/movie/' + id + '?append_to_response=credits,videos,images', key);
  if (m.adult) throw Error('Unavailable');
  const gallery = (path, images = [], size) =>
    [
      ...new Set(
        [path, ...images.map((i) => i.file_path)].map((p) => artwork(p, size)).filter(Boolean),
      ),
    ].slice(0, 16);
  const posters = gallery(m.poster_path, m.images?.posters, 'w500');
  const backdrops = gallery(m.backdrop_path, m.images?.backdrops, 'w1280');
  return {
    posters,
    backdrops,
    film: {
      tmdb_id: String(m.id),
      title: m.title,
      original_title: m.original_title,
      language: languageOf(m),
      genre: m.genres.map((g) => g.name).join(', '),
      runtime: m.runtime || '',
      about: m.overview,
      released: m.release_date,
      poster: posters[0] || '',
      image: backdrops[0] || '',
      director: m.credits?.crew
        .filter((c) => c.job === 'Director')
        .map((c) => c.name)
        .join(', '),
      cast: m.credits?.cast
        .slice(0, 6)
        .map((c) => c.name)
        .join(', '),
      trailer:
        m.videos?.results.find(
          (v) => v.site === 'YouTube' && v.type === 'Trailer' && /^[\w-]{11}$/.test(v.key),
        )?.key || '',
    },
  };
};
