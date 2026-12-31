staffPages['/admin/films'] = (root, { items }, access, reload) => {
  const state = (f) => (f.draft ? 'Draft' : f.active && !f.hidden ? 'Published' : 'Archived');
  const source = (f) => String(f.tmdb_id || (/^tm\d+$/.test(f.id) ? f.id.slice(2) : ''));
  const library = items.map(filmMedia);
  root.className = 'studio';
  root.innerHTML = `<div class="fs-tools"><div class="fs-search"><input type="search" role="combobox" aria-label="Search library and TMDB" aria-controls="fs-results" aria-expanded="false" aria-autocomplete="list" autocomplete="off" maxlength="120" placeholder="Search library and TMDB…"><div id="fs-results" role="listbox" hidden></div></div>
 <select aria-label="Publication status"><option value="">All statuses</option><option>Published</option><option>Draft</option><option>Archived</option><option>Missing details</option><option>On sale</option></select>
 <select aria-label="Filter language"><option value="">All languages</option>${[
   ...new Set(items.map((f) => part(f, 1)).filter(Boolean)),
 ]
   .sort()
   .map((l) => `<option>${esc(l)}</option>`)
   .join('')}</select>
 <button class="play" id="new-film">＋ Add film</button></div>
 <div class="fs-tabs"><button data-section="library" aria-pressed="true">My library</button><button data-section="discover">Discover</button><button data-section="trending">Trending</button><button data-section="upcoming">Upcoming</button></div>
 <div class="fs-shelf" hidden></div>
 <div class="fs-line"><strong aria-live="polite"></strong><select id="film-sort" aria-label="Sort films"><option>Library order</option><option>Title</option><option>Release date</option><option>Most screenings</option></select><button id="layout" aria-pressed="false">List view</button></div>
 <div class="fs-grid"></div><small class="fs-credit">This product uses the TMDB API but is not endorsed or certified by TMDB.</small><dialog aria-labelledby="fs-heading"></dialog>`;
  const find = (s) => root.querySelector(s),
    grid = find('.fs-grid'),
    dialog = find('dialog');
  const [query, status, language] = root.querySelectorAll('.fs-tools :is(input,select)');
  const sort = find('#film-sort');
  sort.onchange = render;
  const missing = (f) => !parseInt(f.runtime) || !part(f, 1) || f.poster === f.fallback;
  catalogReady
    .then(() => {
      if (root.contains(grid)) render();
    })
    .catch(() => {});
  function render() {
    const visible = library.filter(
      (f) =>
        (!status.value ||
          state(f) === status.value ||
          (status.value === 'Missing details' && missing(f)) ||
          (status.value === 'On sale' && showsFor(f).length)) &&
        (!language.value || part(f, 1) === language.value) &&
        [f.title, f.original_title, f.meta, f.director]
          .join(' ')
          .toLowerCase()
          .includes(query.value.trim().toLowerCase()),
    );
    if (sort.selectedIndex)
      visible.sort((a, b) =>
        sort.selectedIndex === 1
          ? a.title.localeCompare(b.title)
          : sort.selectedIndex === 2
            ? String(b.released || '').localeCompare(a.released || '')
            : showsFor(b).length - showsFor(a).length,
      );
    find('.fs-line strong').textContent =
      visible.length + ' film' + (visible.length === 1 ? '' : 's');
    grid.innerHTML =
      visible
        .map(
          (f) => `<article>
 <button class="fs-card" data-edit="${esc(f.id)}" aria-label="Edit ${esc(f.title)}">
 <span class="fs-cover"><img ${imageAttrs(f)}><span class="fs-badge ${state(f)}">${state(f)}</span></span>
 <span class="fs-caption"><strong>${esc(f.title)}</strong><small>${esc([part(f, 0), part(f, 1), parseInt(f.runtime) ? f.runtime : 'Runtime missing'].filter(Boolean).join(' · '))}</small><small>${showsFor(f).length ? showsFor(f).length + ' on sale · ' + showLabel(showsFor(f)[0]) : /^\d{4}-\d{2}-\d{2}$/.test(f.released) && f.released > C.today() ? 'Coming soon' : 'No shows on sale'}</small></span></button>
 <div class="fs-links">${state(f) === 'Published' ? `<a href="/admin/shows?film=${encodeURIComponent(f.id)}">Schedule</a><a href="/admin/banners?film=${encodeURIComponent(f.id)}">Banner</a>` : ''}
 <button data-edit="${esc(f.id)}">Edit</button></div></article>`,
        )
        .join('') ||
      notice(
        items.length
          ? 'No matching films. Try another title or filter.'
          : 'Your library is empty. Add your first film.',
      );
  }
  const tabs = find('.fs-tabs'),
    panel = find('#fs-results'),
    shelf = find('.fs-shelf');
  const feeds = new Map();
  const recentKey = 'film-search:' + access.organization_id + ':' + access.user_id;
  let searches = [];
  try {
    const saved = JSON.parse(sessionStorage.getItem(recentKey));
    if (Array.isArray(saved)) searches = saved.filter((s) => typeof s === 'string').slice(0, 5);
  } catch {}
  function remember(text) {
    searches = [text, ...searches.filter((s) => s !== text)].filter(Boolean).slice(0, 5);
    try {
      sessionStorage.setItem(recentKey, JSON.stringify(searches));
    } catch {}
  }
  const normalized = (t) =>
    String(t || '')
      .normalize('NFC')
      .trim()
      .toLowerCase();
  function match(m) {
    return (
      items.find((f) => source(f) === String(m.id)) ||
      items.find(
        (f) =>
          !source(f) &&
          m.year &&
          part(f, 0) === m.year &&
          normalized(f.title) === normalized(m.title),
      )
    );
  }
  function feed(name) {
    if (!feeds.has(name))
      feeds.set(
        name,
        adminApi('tmdb?feed=' + name).then((data) => {
          if (data.error) feeds.delete(name);
          return data;
        }),
      );
    return feeds.get(name);
  }
  let generation = 0,
    timer,
    selected = -1,
    section = 'library';
  function dismiss() {
    clearTimeout(timer);
    generation++;
    selected = -1;
    panel.hidden = true;
    query.setAttribute('aria-expanded', 'false');
    query.removeAttribute('aria-activedescendant');
  }
  function row(m, local = false) {
    const film = local ? m : match(m);
    const meta = local
      ? [part(m, 0), part(m, 1), m.runtime, state(m)]
      : [m.year, m.language, m.original !== m.title && m.original];
    return `<button type="button" role="option" tabindex="-1" aria-selected="false" ${film ? 'data-local="' + esc(film.id) + '"' : 'data-import="' + esc(String(m.id)) + '"'}><img src="${esc(m.poster || '/src/art/scene-0.svg')}" data-fallback="/src/art/scene-0.svg" alt=""><span>${esc(m.title)}<small>${esc(meta.filter(Boolean).join(' · '))}</small></span><b>${film ? 'Edit' : '+ Import'}</b></button>`;
  }
  function options(local, remote) {
    const previous = panel.querySelector('[aria-selected=true]');
    const previousId = previous?.dataset.local;
    panel.innerHTML =
      local + remote + '<button role="option" tabindex="-1" data-manual>＋ Add manually</button>';
    const buttons = panel.querySelectorAll('button');
    buttons.forEach((b, i) => {
      b.id = 'fs-result-' + i;
      b.setAttribute('aria-selected', 'false');
    });
    selected = -1;
    query.removeAttribute('aria-activedescendant');
    if (previousId) {
      selected = Array.from(buttons).findIndex((b) => b.dataset.local === previousId);
      if (selected >= 0) {
        buttons[selected].setAttribute('aria-selected', 'true');
        query.setAttribute('aria-activedescendant', buttons[selected].id);
      }
    }
    panel.hidden = false;
    query.setAttribute('aria-expanded', 'true');
  }
  function lookupMain() {
    dismiss();
    const text = query.value.trim(),
      seq = generation;
    if (text.length === 1) return;
    const hits = text
      ? library
          .filter((f) =>
            normalized([f.title, f.original_title, f.meta, f.director].join(' ')).includes(
              normalized(text),
            ),
          )
          .slice(0, 5)
      : [];
    const local = text
      ? '<small>In your library</small>' +
        (hits.map((f) => row(f, true)).join('') || '<small>No saved matches</small>')
      : searches.length
        ? '<small>Recent searches</small>' +
          searches
            .map((s) => `<button role="option" data-recent="${esc(s)}">${esc(s)}</button>`)
            .join('')
        : '';
    const heading = text ? 'Online · TMDB' : 'Trending this week';
    options(local, '<small>Loading ' + heading + '…</small>');
    timer = setTimeout(
      async () => {
        const data = await (text
          ? adminApi('tmdb?q=' + encodeURIComponent(text))
          : feed('trending'));
        if (seq !== generation || !root.isConnected) return;
        const results = (data.items || [])
          .filter((m) => !hits.some((f) => f.id === match(m)?.id))
          .slice(0, text ? 8 : 4);
        options(
          local,
          '<small>' +
            heading +
            '</small>' +
            (results.map((m) => row(m)).join('') ||
              '<small>' + esc(data.error || 'No additional matches') + '</small>'),
        );
      },
      text ? 300 : 0,
    );
  }
  function showLibrary() {
    section = 'library';
    grid.hidden = false;
    shelf.hidden = true;
    find('.fs-line').hidden = false;
    status.disabled = language.disabled = false;
    tabs
      .querySelectorAll('button')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.section === section));
    render();
  }
  query.oninput = () => {
    showLibrary();
    lookupMain();
  };
  query.onfocus = () => {
    if (!dialog.open && dialog.dataset.returning !== 'yes') lookupMain();
  };
  dialog.onclose = () => {
    dismiss();
    delete dialog.dataset.returning;
  };
  query.onclick = () => {
    if (panel.hidden) lookupMain();
  };
  query.onblur = () =>
    setTimeout(() => {
      if (!panel.contains(document.activeElement) && document.activeElement !== query) dismiss();
    }, 120);
  query.onkeydown = (e) => {
    if (e.key === 'Escape') {
      dismiss();
      return;
    }
    if (panel.hidden) return;
    const choices = panel.querySelectorAll('button');
    if (e.key === 'Enter') {
      e.preventDefault();
      choices[selected]?.click();
      return;
    }
    if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    selected =
      (selected + (e.key === 'ArrowDown' ? 1 : selected < 0 ? 0 : -1) + choices.length) %
      choices.length;
    choices.forEach((b, i) => b.setAttribute('aria-selected', i === selected));
    query.setAttribute('aria-activedescendant', choices[selected].id);
    choices[selected].scrollIntoView({ block: 'nearest' });
  };
  panel.onmousedown = (e) => e.preventDefault();
  panel.onclick = shelf.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.recent) {
      query.value = b.dataset.recent;
      query.focus();
      query.oninput();
      return;
    }
    dismiss();
    if (query.value.trim()) remember(query.value.trim());
    if (b.dataset.local) open(items.find((f) => f.id === b.dataset.local));
    else if (b.dataset.import) open({}, b.dataset.import);
    else if (b.hasAttribute('data-manual')) open({ title: query.value.trim() });
  };
  async function browse(name) {
    dismiss();
    query.value = '';
    showLibrary();
    if (name === 'library') return;
    section = name;
    tabs
      .querySelectorAll('button')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.section === name));
    grid.hidden = true;
    shelf.hidden = false;
    find('.fs-line').hidden = true;
    status.disabled = language.disabled = true;
    const showing = library.filter(
      (f) => state(f) === 'Published' && C.shows.some((s) => s.film === f.id),
    );
    const groups =
      name === 'discover'
        ? [
            ['popular', 'Popular movies'],
            ['tamil', 'Popular Tamil movies'],
            ['trending', 'Trending this week'],
            ['upcoming', 'Coming soon'],
          ]
        : [
            [
              name,
              name === 'upcoming' ? 'Upcoming releases · next 120 days' : 'Trending this week',
            ],
          ];
    shelf.innerHTML = groups
      .map(
        ([key, label]) =>
          `<section><h2>${label}</h2><div data-feed="${key}" class="fs-grid ${name === 'discover' ? 'fs-rail' : ''}"><small>Loading movies…</small></div></section>`,
      )
      .join('');
    if (name === 'discover' && showing.length) {
      shelf.insertAdjacentHTML(
        'afterbegin',
        '<section><h2>Scheduled at your cinema</h2><div class="fs-grid fs-rail">' +
          showing
            .map(
              (f) =>
                `<article><button class="fs-card" data-local="${esc(f.id)}"><span class="fs-cover"><img ${imageAttrs(f)}></span><span class="fs-caption"><strong>${esc(f.title)}</strong><small>${esc(part(f, 1))}</small><b>Edit film</b></span></button></article>`,
            )
            .join('') +
          '</div></section>',
      );
    }
    await Promise.all(
      groups.map(async ([key]) => {
        const area = shelf.querySelector('[data-feed="' + key + '"]');
        const data = await feed(key);
        area.innerHTML =
          (data.items || [])
            .map((m) => {
              const f = match(m);
              return `<article><button class="fs-card" ${f ? 'data-local="' + esc(f.id) + '"' : 'data-import="' + esc(String(m.id)) + '"'}><span class="fs-cover"><img loading="lazy" alt="" data-fallback="/src/art/scene-0.svg" src="${esc(m.poster || '/src/art/scene-0.svg')}"><span class="fs-badge ${f ? 'Published' : ''}">${f ? 'In library' : esc(m.language)}</span></span><span class="fs-caption"><strong>${esc(m.title)}</strong><small>${esc([m.released, m.language].filter(Boolean).join(' · '))}</small><b>${f ? 'Edit film' : '＋ Import'}</b></span></button></article>`;
            })
            .join('') || notice(data.error || 'No films available right now.');
      }),
    );
  }
  tabs.onclick = (e) => {
    const b = e.target.closest('button');
    if (b) browse(b.dataset.section);
  };
  status.onchange = language.onchange = render;

  find('#layout').onclick = (e) => {
    const list = grid.classList.toggle('fs-list');
    e.currentTarget.textContent = list ? 'Grid view' : 'List view';
    e.currentTarget.setAttribute('aria-pressed', list);
  };
  render();
  grid.onclick = (e) => {
    const btn = e.target.closest('[data-edit]');
    if (btn) open(items.find((f) => f.id === btn.dataset.edit));
  };
  find('#new-film').onclick = () => open({});
  function open(f, importId) {
    const minutes =
      (Number(f.runtime?.match(/(\d+)\s*h/)?.[1]) || 0) * 60 +
      (Number(f.runtime?.match(/(\d+)\s*m/)?.[1]) || 0);
    const legacyDate = f.released && !/^\d{4}-\d{2}-\d{2}$/.test(f.released);
    const archived = f.id && state(f) === 'Archived';
    const optional = (name, label, max) => field(name, label, f[name], `maxlength="${max}"`);
    dialog.innerHTML = `<form>
 <div class="fs-head"><div><small>FILM LIBRARY</small><h2 id="fs-heading">${f.id ? 'Edit film' : 'Add a film'}</h2></div><button type="button" aria-label="Close editor" id="fs-close">✕</button></div>
 <div class="fs-body"><div class="fs-details">
 <input type="hidden" name="tmdb_id" value="${esc(source(f))}">
 <div class="fs-lookup">${field('title', 'Title', f.title, 'required maxlength="120" placeholder="Search TMDB or enter a title…" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="fs-options" autocomplete="off"')}
 <div id="fs-options" role="listbox" hidden></div></div>
 <small aria-live="polite" id="fs-help">Search by title or fill in the details manually.</small>
 <button type="button" id="fs-refresh">Refresh from TMDB</button><div id="fs-changes" hidden></div>
 <div class="fs-pair">${field('language', 'Language', part(f, 1) || 'English', 'required maxlength="40"')}${field('runtime', 'Runtime (min)', minutes || '', 'type="number" min="1" max="999" required')}
 ${field('genre', 'Genres', part(f, 2), 'required maxlength="120"')}${field('released', legacyDate ? 'Release date · ' + f.released : 'Release date', legacyDate ? '' : f.released, 'type="date"')}</div>
 <label>Synopsis<textarea name="about" maxlength="1200" rows="4">${esc(f.about)}</textarea></label>
 <div class="fs-pair">${optional('director', 'Director', 180)}${optional('certificate', 'Local age rating', 30)}</div>
 ${optional('cast', 'Cast', 500)}${optional('original_title', 'Original title', 180)}${optional('trailer', 'YouTube trailer ID', 11)}
 </div><div class="fs-art"><div class="fs-preview"></div><button type="button" id="frame-poster">Rotate & crop poster</button><div class="fs-wide"></div>
 <div class="fs-line"><b>Artwork</b><button type="button" id="fs-load">Load choices</button></div>
 <div class="fs-gallery" data-gallery="poster"></div><div class="fs-gallery" data-gallery="image"></div>
 <details><summary>Upload custom artwork</summary>
 <label>Poster<input type="file" data-slot="poster" accept="image/png,image/jpeg,image/webp"></label>
 <label>Backdrop<input type="file" data-slot="image" accept="image/png,image/jpeg,image/webp"></label></details>
 <small id="fs-missing" aria-live="polite"></small>
 <details><summary>Artwork URLs</summary>${optional('poster', 'TMDB poster URL', 275)}${optional('image', 'TMDB backdrop URL', 275)}</details>
 <small>This product uses the TMDB API but is not endorsed or certified by TMDB.</small></div></div>
 <div class="fs-foot"><p role="alert"></p><div class="fs-actions">
 ${f.id && !archived ? '<button type="button" id="fs-archive">Archive</button>' : ''}
 ${archived ? '<button value="archived">Save changes</button>' : '<button value="draft" formnovalidate>Save draft</button>'}
 <button class="play" value="published">${archived ? 'Restore & publish' : f.id && !f.draft ? 'Save film' : 'Publish film'}</button></div></div></form>`;
    const form = dialog.querySelector('form'),
      el = (name) => form.elements.namedItem(name),
      title = el('title'),
      options = find('#fs-options'),
      help = find('#fs-help'),
      alert = form.querySelector('[role=alert]');
    let timer,
      replaced = false,
      version = 0,
      dirty = false,
      busy = false,
      active = -1,
      results = [],
      imported = !!f.id;
    const close = () => {
      if (!busy && (!dirty || confirm('Discard unsaved film changes?'))) {
        clearTimeout(timer);
        version++;
        dialog.close();
      }
    };
    dialog.oncancel = (e) => {
      e.preventDefault();
      close();
    };
    find('#fs-close').onclick = close;
    const existing = (id) => items.find((x) => source(x) === String(id) && x.id !== f.id);
    const uploads = {},
      changes = find('#fs-changes');
    find('#frame-poster').onclick = () =>
      framePoster(find('.fs-preview img').src, (data) => {
        uploads.poster = data;
        el('poster').value = '';
        dirty = dirtyDetails = true;
        preview();
      });
    let processing = 0;
    form.querySelectorAll('[data-slot]').forEach((input) => {
      input.onchange = async () => {
        const file = input.files[0],
          key = input.dataset.slot;
        if (!file) return;
        processing++;
        input.disabled = true;
        try {
          uploads[key] = await prepareBanner(file, key === 'poster');
          el(key).value = '';
          dirty = dirtyDetails = true;
          preview();
        } catch (err) {
          alert.textContent = err.message;
        } finally {
          processing--;
          input.disabled = false;
          input.value = '';
        }
      };
    });
    function preview() {
      const data = Object.fromEntries(new FormData(form));
      for (const k of ['image', 'poster']) {
        if (uploads[k]) data[k] = 'data:image/webp;base64,' + uploads[k];
        else if (/^\/api\/film-art\/[a-f0-9-]{36}$/.test(data[k]))
          data[k] = API + cinemaPath(data[k]);
        else if (!/^https:\/\/image\.tmdb\.org\/[a-zA-Z0-9_./-]+$/.test(data[k])) data[k] = '';
      }
      const media = filmMedia({ ...data, id: f.id }, 0);
      find('.fs-wide').innerHTML = data.image
        ? '<img alt="Backdrop preview" src="' + esc(data.image) + '">'
        : '';
      find('.fs-preview').innerHTML =
        `<img ${imageAttrs(media)}><div><strong>${esc(data.title || 'Film preview')}</strong><small>${esc([data.released.slice(0, 4), data.language, data.runtime && data.runtime + ' min'].filter(Boolean).join(' · '))}</small><small>${esc(data.genre)}</small></div>`;
      find('#fs-refresh').hidden = find('#fs-load').hidden = !data.tmdb_id;
      const missing = [
        'title',
        'language',
        'runtime',
        'genre',
        'about',
        'poster',
        'released',
        'trailer',
      ].filter((k) => !data[k]?.trim());
      find('#fs-missing').textContent = missing.length
        ? 'Missing details · ' +
          missing.map((k) => ({ about: 'synopsis', released: 'release date' })[k] || k).join(', ')
        : 'Film details complete';

      form
        .querySelectorAll('[data-art]')
        .forEach((b) => b.setAttribute('aria-pressed', el(b.dataset.art).value === b.dataset.url));
    }
    function hide() {
      clearTimeout(timer);
      timer = null;
      version++;
      active = -1;
      options.hidden = true;
      title.setAttribute('aria-expanded', 'false');
      title.removeAttribute('aria-activedescendant');
    }
    async function lookup(id, artOnly = false) {
      hide();
      const match = existing(id);
      if (match) {
        help.textContent = match.title + ' is already in your library. Edit the existing film.';
        return;
      }
      const request = version;
      help.textContent = 'Loading from TMDB…';
      const data = await adminApi('tmdb?id=' + encodeURIComponent(id));
      if (request !== version || !dialog.open) return;
      if (!data.film) {
        help.textContent = data.error || 'No details available. Continue manually.';
        return;
      }
      if (artOnly === 'refresh') {
        const fields = Object.entries(data.film).filter(
          ([key, val]) => key !== 'tmdb_id' && val && String(val) !== el(key).value,
        );
        changes.hidden = !fields.length;
        changes.innerHTML =
          fields
            .map(
              ([key, val], i) =>
                `<label><input type="checkbox" value="${i}" ${!el(key).value && !uploads[key] && !(key === 'released' && legacyDate) ? 'checked' : ''}><span>${esc(key.replace('_', ' '))}<small>${esc(String(val))}</small></span></label>`,
            )
            .join('') + '<button type="button">Apply selected</button>';
        help.textContent = fields.length
          ? 'Choose updates. Existing values are unchecked.'
          : 'No new details available.';
        changes.querySelector('button').onclick = () => {
          changes.querySelectorAll('input:checked').forEach((b) => {
            const [key, val] = fields[Number(b.value)],
              input = el(key);
            delete uploads[key];
            input.value = String(val)
              .replace(/[<>]/g, '')
              .slice(0, input.maxLength > 0 ? input.maxLength : undefined);
            dirty = dirtyDetails = true;
          });
          changes.hidden = true;
          changes.replaceChildren();
          preview();
          help.textContent = 'Review your changes before saving.';
        };
        return;
      }
      if (!artOnly) {
        if (
          (imported || dirtyDetails) &&
          !confirm('Replace the current film details and artwork with this match?')
        ) {
          help.textContent = 'Your details were kept.';
          return;
        }
        changes.hidden = true;
        changes.replaceChildren();
        delete uploads.poster;
        delete uploads.image;
        for (const [key, val] of Object.entries(data.film)) {
          const input = el(key);
          if (input)
            input.value = String(val ?? '')
              .replace(/[<>]/g, '')
              .slice(0, input.maxLength > 0 ? input.maxLength : undefined);
        }
        replaced = dirty = imported = true;
        dirtyDetails = false;
      }
      for (const [key, urls] of [
        ['poster', data.posters],
        ['image', data.backdrops],
      ]) {
        const label = key === 'poster' ? 'Poster' : 'Backdrop';
        const area = find('[data-gallery="' + key + '"]');
        area.innerHTML = `<small>${label} · ${urls.length}</small><div>${urls.map((url, i) => `<button type="button" aria-label="${label} ${i + 1}" data-art="${key}" data-url="${esc(url)}"><img alt="" loading="lazy" src="${esc(url.replace(/\/w(500|1280)\//, key === 'poster' ? '/w342/' : '/w300/'))}"></button>`).join('')}</div>`;
        area.onclick = (e) => {
          const b = e.target.closest('[data-art]');
          if (b) {
            delete uploads[key];
            el(key).value = b.dataset.url;
            dirty = dirtyDetails = true;
            preview();
          }
        };
      }
      help.textContent = artOnly
        ? 'Choose artwork below.'
        : 'Imported from TMDB. Review and edit any field.';
      preview();
    }
    find('#fs-refresh').onclick = () => lookup(el('tmdb_id').value, 'refresh');
    find('#fs-load').onclick = () => lookup(el('tmdb_id').value, true);
    let dirtyDetails = false;
    form.oninput = (e) => {
      if (changes.contains(e.target)) return;
      if (e.target.name === 'poster' || e.target.name === 'image') delete uploads[e.target.name];
      changes.hidden = true;
      changes.replaceChildren();
      dirty = true;
      alert.textContent = '';
      preview();
      if (e.target !== title) {
        dirtyDetails = true;
        hide();
        help.textContent = 'Changes will be saved with this film.';
        return;
      }
      hide();
      const text = title.value.trim(),
        request = version;
      if (text.length < 2) {
        help.textContent = 'Type at least two characters to search.';
        return;
      }
      help.textContent = 'Searching TMDB…';
      timer = setTimeout(async () => {
        timer = null;
        const data = await adminApi('tmdb?q=' + encodeURIComponent(text));
        if (request !== version || !dialog.open || document.activeElement !== title) return;
        results = data.items || [];
        help.textContent =
          data.error ||
          (!results.length ? 'No matches. Continue manually.' : 'Select a match or keep typing.');
        if (!results.length) return;
        options.innerHTML = results
          .map(
            (m, i) =>
              `<div role="option" aria-selected="false" id="fs-opt-${i}" data-index="${i}">${m.poster ? `<img src="${esc(m.poster)}" alt="">` : ''}<span><b>${esc(m.title)}</b><small>${esc([m.year, m.language, m.original !== m.title && m.original, existing(m.id) && 'Already added'].filter(Boolean).join(' · '))}</small></span></div>`,
          )
          .join('');
        options.hidden = false;
        title.setAttribute('aria-expanded', 'true');
      }, 300);
    };
    options.onmousedown = (e) => e.preventDefault();
    options.onclick = (e) => {
      const row = e.target.closest('[data-index]');
      if (row) lookup(results[row.dataset.index].id);
    };
    title.onkeydown = (e) => {
      if (options.hidden) {
        if (e.key === 'Enter') e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        hide();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (active >= 0) lookup(results[active].id);
        return;
      }
      if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      active =
        (active + (e.key === 'ArrowDown' ? 1 : active < 0 ? 0 : -1) + results.length) %
        results.length;
      Array.from(options.children).forEach((o, i) => o.setAttribute('aria-selected', i === active));
      const row = options.children[active];
      title.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({ block: 'nearest' });
    };
    form.onfocusin = (e) => {
      if (e.target !== title && (timer || !options.hidden)) {
        hide();
        help.textContent = 'Enter film details manually or search by title.';
      }
    };
    form.onpointerdown = (e) => {
      if (!e.target.closest('.fs-lookup') && !options.hidden) hide();
    };
    async function save(args) {
      if (busy) return;
      hide();
      busy = true;
      alert.textContent = 'Saving…';
      form.querySelectorAll('button,input,textarea').forEach((b) => (b.disabled = true));
      const result = await adminApi('films', { ...args, ...(f.id ? { id: f.id } : {}) });
      busy = false;
      if (result.error) {
        alert.textContent = result.error;
        form.querySelectorAll('button,input,textarea').forEach((b) => (b.disabled = false));
        return;
      }
      dialog.close();
      reload('Changes saved.');
    }
    if (find('#fs-archive'))
      find('#fs-archive').onclick = () => {
        if (confirm('Archive this film and discard unsaved edits?')) save({ action: 'archive' });
      };
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!title.value.trim()) {
        title.focus();
        alert.textContent = 'Give your draft a title.';
        return;
      }
      const data = Object.fromEntries(new FormData(form));
      if (processing) {
        alert.textContent = 'Please wait for artwork processing.';
        return;
      }
      for (const [slot, value] of Object.entries(uploads)) data[slot + '_upload'] = value;
      if (legacyDate && !data.released && !replaced) delete data.released;
      const similar = items.find(
        (x) => x.id !== f.id && x.title.trim().toLowerCase() === data.title.trim().toLowerCase(),
      );
      if (
        f.id &&
        state(f) === 'Published' &&
        e.submitter?.value === 'draft' &&
        !confirm('Remove this film from the public library and save as a draft?')
      )
        return;
      if (similar && !confirm('A film with this title already exists. Save another version?'))
        return;
      save({ ...data, action: 'save', publication: e.submitter?.value || 'draft' });
    };
    preview();
    dialog.dataset.returning = 'yes';
    dialog.showModal();
    dialog.scrollTop = 0;
    if (importId) {
      const actions = form.querySelectorAll('.fs-actions button');
      actions.forEach((b) => (b.disabled = true));
      lookup(importId).finally(() => actions.forEach((b) => (b.disabled = false)));
    } else title.focus();
  }
};
