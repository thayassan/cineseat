staffPages['/admin/films'] = (root, { items }, access, reload) => {
  const state = (f) => (f.draft ? 'Draft' : f.active && !f.hidden ? 'Published' : 'Archived');
  const source = (f) => String(f.tmdb_id || (/^tm\d+$/.test(f.id) ? f.id.slice(2) : ''));
  const library = items.map(filmMedia);
  root.className = 'studio';
  root.innerHTML = `<div class="fs-tools"><input type="search" aria-label="Search library" placeholder="Search film library…">
 <select aria-label="Publication status"><option value="">All statuses</option><option>Published</option><option>Draft</option><option>Archived</option></select>
 <select aria-label="Filter language"><option value="">All languages</option>${[
   ...new Set(items.map((f) => part(f, 1)).filter(Boolean)),
 ]
   .sort()
   .map((l) => `<option>${esc(l)}</option>`)
   .join('')}</select>
 <button class="play" id="new-film">＋ Add film</button></div>
 <div class="fs-line"><strong aria-live="polite"></strong><button id="layout" aria-pressed="false">List view</button></div>
 <div class="fs-grid"></div><dialog aria-labelledby="fs-heading"></dialog>`;
  const find = (s) => root.querySelector(s),
    grid = find('.fs-grid'),
    dialog = find('dialog');
  const [query, status, language] = root.querySelectorAll('.fs-tools > :is(input,select)');
  function render() {
    const visible = library.filter(
      (f) =>
        (!status.value || state(f) === status.value) &&
        (!language.value || part(f, 1) === language.value) &&
        [f.title, f.original_title, f.meta, f.director]
          .join(' ')
          .toLowerCase()
          .includes(query.value.trim().toLowerCase()),
    );
    find('.fs-line strong').textContent =
      visible.length + ' film' + (visible.length === 1 ? '' : 's');
    grid.innerHTML =
      visible
        .map(
          (f) => `<article>
 <button class="fs-card" data-edit="${esc(f.id)}" aria-label="Edit ${esc(f.title)}">
 <span class="fs-cover"><img ${imageAttrs(f)}><span class="fs-badge ${state(f)}">${state(f)}</span></span>
 <span class="fs-caption"><strong>${esc(f.title)}</strong><small>${esc([part(f, 0), part(f, 1), f.runtime].filter(Boolean).join(' · '))}</small></span></button>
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
  query.oninput = status.onchange = language.onchange = render;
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
  function open(f) {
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
 <div class="fs-pair">${field('language', 'Language', part(f, 1) || 'English', 'required maxlength="40"')}${field('runtime', 'Runtime (min)', minutes || '', 'type="number" min="1" max="999" required')}
 ${field('genre', 'Genres', part(f, 2), 'required maxlength="120"')}${field('released', legacyDate ? 'Release date · ' + f.released : 'Release date', legacyDate ? '' : f.released, 'type="date"')}</div>
 <label>Synopsis<textarea name="about" maxlength="1200" rows="4">${esc(f.about)}</textarea></label>
 <div class="fs-pair">${optional('director', 'Director', 180)}${optional('certificate', 'Local age rating', 30)}</div>
 ${optional('cast', 'Cast', 500)}${optional('original_title', 'Original title', 180)}${optional('trailer', 'YouTube trailer ID', 11)}
 </div><div class="fs-art"><div class="fs-preview"></div><div class="fs-wide"></div>
 <div class="fs-line"><b>Artwork</b><button type="button" id="fs-load">Load choices</button></div>
 <div class="fs-gallery" data-gallery="poster"></div><div class="fs-gallery" data-gallery="image"></div>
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
    function preview() {
      const data = Object.fromEntries(new FormData(form));
      for (const k of ['image', 'poster']) {
        if (!/^https:\/\/image\.tmdb\.org\/[a-zA-Z0-9_./-]+$/.test(data[k])) data[k] = '';
      }
      const media = filmMedia({ ...data, id: f.id }, 0);
      find('.fs-wide').innerHTML = data.image
        ? '<img alt="Backdrop preview" src="' + esc(data.image) + '">'
        : '';
      find('.fs-preview').innerHTML =
        `<img ${imageAttrs(media)}><div><strong>${esc(data.title || 'Film preview')}</strong><small>${esc([data.released.slice(0, 4), data.language, data.runtime && data.runtime + ' min'].filter(Boolean).join(' · '))}</small><small>${esc(data.genre)}</small></div>`;
      find('#fs-load').hidden = !data.tmdb_id;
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
      if (!artOnly) {
        if (
          (imported || dirtyDetails) &&
          !confirm('Replace the current film details and artwork with this match?')
        ) {
          help.textContent = 'Your details were kept.';
          return;
        }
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
    find('#fs-load').onclick = () => lookup(el('tmdb_id').value, true);
    let dirtyDetails = false;
    form.oninput = (e) => {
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
    dialog.showModal();
    dialog.scrollTop = 0;
    title.focus();
  }
};
