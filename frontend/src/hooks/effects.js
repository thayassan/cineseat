const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const motion = (el, frames, duration = 240, delay = 0) => {
  if (el && !motionPreference.matches)
    return el.animate(frames, {
      duration,
      delay,
      fill: 'backwards',
      easing: 'cubic-bezier(.2,.75,.25,1)',
    });
};
const rise = (el, delay) =>
  motion(
    el,
    [
      { opacity: 0, transform: 'translateY(10px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ],
    320,
    delay,
  );
let endFeature;
new MutationObserver(() => {
  endFeature?.();
  if (!q('.map,.bar,#hall3d')) rise(app.firstElementChild);
}).observe(app, { childList: true });
function rotateFeatures(el, films) {
  endFeature?.();
  const photos = el.querySelectorAll('.scene'),
    bars = el.querySelectorAll('.track i'),
    control = el.querySelector('.rotate');
  const listeners = new AbortController(),
    events = { signal: listeners.signal };
  let index = 0,
    paused = motionPreference.matches,
    hover = false,
    drag,
    frame,
    progress = 0,
    last = performance.now(),
    visible = true;
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  });
  observer.observe(el);
  endFeature = () => {
    if (el.isConnected) return;
    cancelAnimationFrame(frame);
    listeners.abort();
    observer.disconnect();
    endFeature = null;
  };
  function updatePlay() {
    control.setAttribute('aria-label', paused ? 'Play slideshow' : 'Pause slideshow');
    control.innerHTML = icon(paused ? 'play' : 'pause');
  }
  function render(manual = false) {
    const f = films[index],
      b = f.banner || {};
    photos.forEach((photo, i) => photo.classList.toggle('active', index === i));
    bars.forEach((bar, i) => {
      bar.classList.toggle('current', i === index);
      bar.firstChild.style.transform = 'scaleX(' + (i < index ? 1 : 0) + ')';
    });
    el.querySelectorAll('[data-slide]').forEach((btn, i) =>
      btn.setAttribute('aria-pressed', index === i),
    );
    const scene = photos[index];
    if (!scene.firstChild) scene.innerHTML = artwork(f, b, true);
    const next = (index + 1) % films.length;
    if (!photos[next].firstChild) photos[next].innerHTML = artwork(films[next], films[next].banner);
    const label = el.querySelector('.feature-copy'),
      actions = el.querySelector('.feature-actions');
    const scheduled = showsFor(f)[0];
    label.innerHTML = `<div class="eyebrow slash">${scheduled ? 'Now showing' : 'Featured film'}</div><h1 class="${f.title.length > 25 ? 'long' : ''}">${esc(f.title)}</h1>${metadata(f)}<p>${esc(f.about)}</p>${scheduled ? `<div class="feature-next">${icon('calendar')}Next · ${showLabel(scheduled)}${scheduled.format ? ' · ' + esc(scheduled.format) : ''}</div>` : ''}`;
    actions.innerHTML = `<button class="play" data-film="${esc(f.id)}">${icon('ticket')}${scheduled ? 'Book tickets' : 'View details'}</button>${trailerButton(f)}${saveButton(f, true)}`;
    el.querySelector('.number').textContent = String(index + 1).padStart(2, '0');
    if (manual) el.querySelector('.announcement').textContent = f.title;
    rise(label.querySelector('h1'));
    rise(label.querySelector('.meta'), 60);
    rise(label.querySelector('p'), 95);
    rise(actions, 115);
    progress = 0;
    last = performance.now();
    scene.style.transform = 'scale(1)';
  }
  function change(delta) {
    index = (index + delta + films.length) % films.length;
    render(true);
  }
  render();
  if (films.length < 2) return;
  updatePlay();
  el.querySelectorAll('[data-slide]').forEach((btn, i) => (btn.onclick = () => change(i - index)));
  control.onclick = () => {
    paused = !paused;
    updatePlay();
  };
  el.querySelector('.prev').onclick = () => change(-1);
  el.querySelector('.next').onclick = () => change(1);
  el.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const focused = e.target.closest('.feature-actions button');
    change(e.key === 'ArrowLeft' ? -1 : 1);
    if (focused) el.querySelector('.feature-actions button').focus({ preventScroll: true });
  };
  el.onpointerdown = (e) => {
    if (e.pointerType === 'touch' && !e.target.closest('button,a')) drag = [e.clientX, e.clientY];
  };
  el.onpointerup = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag[0],
      dy = e.clientY - drag[1];
    drag = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) change(dx < 0 ? 1 : -1);
  };
  el.onpointercancel = () => {
    drag = null;
  };
  el.querySelector('.feature-actions').onpointerenter = (e) => {
    hover = e.pointerType === 'mouse';
  };
  el.querySelector('.feature-actions').onpointerleave = () => {
    hover = false;
  };
  motionPreference.addEventListener(
    'change',
    () => {
      if (motionPreference.matches) {
        paused = true;
        photos[index].style.transform = 'none';
        updatePlay();
      }
    },
    events,
  );
  function tick(now) {
    if (!el.isConnected) return endFeature?.();
    const dt = Math.max(0, Math.min(now - last, 120));
    last = now;
    if (
      !paused &&
      !hover &&
      visible &&
      !drag &&
      !document.hidden &&
      !pop.open &&
      !el.querySelector(':focus-visible:not(.rotate)')
    ) {
      progress += dt / ((films[index].banner?.seconds || 6) * 1000);
      if (progress >= 1) {
        index = (index + 1) % films.length;
        render();
      } else {
        bars[index].firstChild.style.transform = 'scaleX(' + progress + ')';
        if (!motionPreference.matches)
          photos[index].style.transform = 'scale(' + (1 + progress * 0.04) + ')';
      }
    }
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
}
