// Re-encode raster uploads on-device. Only bounded WebP bytes reach the API.
async function prepareBanner(file, portrait) {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw Error('Choose a PNG, JPEG or WebP under 10 MB.');
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, (portrait ? 1200 : 1920) / Math.max(image.width, image.height));
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.88, 0.76, 0.6, 0.45, 0.32]) {
      const url = canvas.toDataURL('image/webp', quality);
      if (url.startsWith('data:image/webp;base64,') && url.length < (portrait ? 260000 : 440000))
        return url.split(',')[1];
    }
    throw Error('Try a smaller image or a browser with WebP support.');
  } finally {
    image.close();
  }
}
staffPages['/admin/banners'] = (root, { items, today }, access, reload) => {
  if (!items.length) {
    root.innerHTML = notice('Publish a film to create a banner.');
    return;
  }
  const sides = ['desktop', 'mobile'];
  root.innerHTML =
    notice(
      'Lower numbers appear first. Dates include the final day in Colombo. Smart adds bookable movies after staff picks. Automatic uses bookable movies. Manual shows staff picks only.',
    ) +
    selectField(
      'feature',
      'Featured movie',
      items.map((f, i) => [
        String(i),
        f.title +
          ' · ' +
          (f.enabled == null
            ? 'Automatic'
            : !f.enabled
              ? 'Disabled'
              : f.ends && f.ends < today
                ? 'Expired'
                : f.starts > today
                  ? 'Scheduled'
                  : 'Active'),
      ]),
    ) +
    '<div class="editor"></div>';
  const select = root.querySelector('select'),
    editor = root.querySelector('.editor');
  const modes = document.createElement('div');
  modes.className = 'mode-line';
  modes.innerHTML =
    selectField('rotation', 'Homepage rotation', ['Smart', 'Automatic', 'Manual']) +
    '<button type="button" disabled>Save mode</button><small role="status"></small>';
  root.prepend(modes);
  const choice = modes.querySelector('select'),
    submitMode = modes.querySelector('button'),
    message = modes.querySelector('small');
  choice.disabled = true;
  adminApi('banner-mode').then((r) => {
    if (!r.mode) {
      message.textContent = r.error || 'Mode unavailable';
      return;
    }
    choice.value = r.mode;
    choice.disabled = submitMode.disabled = false;
  });
  submitMode.onclick = async () => {
    choice.disabled = submitMode.disabled = true;
    const r = await adminApi('banner-mode', { mode: choice.value });
    message.textContent = r.mode ? r.mode + ' mode saved' : r.error || 'Unable to save';
    choice.disabled = submitMode.disabled = false;
  };
  const requested = new URLSearchParams(location.search).get('film');
  const initial = items.findIndex((f) => f.id === requested);
  if (initial >= 0) select.selectedIndex = initial;
  let version = 0;
  select.onchange = async () => {
    const f = items[select.selectedIndex],
      current = ++version;
    editor.innerHTML = notice('Loading preview…');
    const existing =
      f.enabled == null ? {} : await adminApi('banners?id=' + encodeURIComponent(f.id));
    await catalogReady.catch(() => {});
    if (version !== current || !root.isConnected) return;
    if (existing.error) {
      editor.innerHTML = notice(existing.error);
      return;
    }
    const movie = C.films.find((x) => x.id === f.id) || filmMedia(f, 0);
    editor.innerHTML = staffForm(
      'feature-form',
      `<div class="desk-fields">
   ${selectField(
     'enabled',
     'Visibility',
     [
       ['yes', 'Enabled'],
       ['no', 'Disabled'],
     ],
     f.enabled === false ? 'no' : 'yes',
   )}
   ${field('priority', 'Priority', f.priority || 10, 'type="number" required min="1" max="999"')}
   ${field('seconds', 'Seconds per slide', f.seconds || 6, 'type="number" required min="5" max="20"')}
   ${field('starts', 'Start date', f.starts || today, 'type="date" required')}
   ${field('ends', 'End date (optional)', f.ends, 'type="date"')}</div>
   <div class="previews">${sides
     .map(
       (side) => `<div>
    <label>${side === 'desktop' ? 'Desktop artwork · wide' : 'Mobile artwork · portrait'}<input type="file" accept="image/png,image/jpeg,image/webp" data-upload="${side}"></label>
    <div class="sample ${side}"><img data-preview="${side}" data-fallback="${esc(movie.fallback)}" alt=""><strong>${esc(movie.title)}</strong></div>
    <button type="button" class="link" data-reset="${side}">Use default artwork</button></div>`,
     )
     .join('')}</div>`,
      'Save banner',
    );
    const changes = {},
      form = editor.querySelector('form'),
      status = form.querySelector('[role=status]');
    const preview = () => {
      const source = (side) => (Object.hasOwn(changes, side) ? changes[side] : existing[side]);
      for (const side of sides) {
        const bytes = source(side) || source('desktop');
        form.querySelector('[data-preview=' + side + ']').src = bytes
          ? 'data:image/webp;base64,' + bytes
          : movie.image;
      }
    };
    preview();
    for (const side of sides) {
      const input = form.querySelector('[data-upload=' + side + ']');
      form.querySelector('[data-reset=' + side + ']').onclick = () => {
        changes[side] = '';
        input.value = '';
        preview();
      };
      input.onchange = async () => {
        if (!input.files[0]) return;
        const controls = form.querySelectorAll('button,input[type=file]');
        form.dataset.busy = '1';
        controls.forEach((x) => (x.disabled = true));
        status.textContent = 'Preparing artwork…';
        try {
          changes[side] = await prepareBanner(input.files[0], side === 'mobile');
          preview();
          status.textContent = '';
        } catch (e) {
          input.value = '';
          status.textContent = e.message;
        } finally {
          delete form.dataset.busy;
          controls.forEach((x) => (x.disabled = false));
        }
      };
    }
    onSubmit(editor, 'form', async (values) => {
      if (values.ends && values.ends < values.starts)
        return 'Choose an end date on or after the start date.';
      if (f.enabled && values.enabled === 'no' && !confirm('Disable this banner?')) return '';
      select.disabled = true;
      try {
        const r = await adminApi('banners', {
          ...values,
          enabled: values.enabled === 'yes',
          id: f.id,
          ...changes,
        });
        if (r.error) return r.error;
        reload('Banner saved.');
      } finally {
        select.disabled = false;
      }
    });
  };
  select.onchange();
};
