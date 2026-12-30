async function nextTicket(anchor) {
  const user = await call('me');
  if (!anchor.isConnected) return;
  const b = user.bookings
    ?.filter((b) => ['paid', 'confirmed'].includes(b.status) && ticketDate(b) > Date.now())
    .sort((a, b) => ticketDate(a) - ticketDate(b))[0];
  if (!b) return;
  const link = document.createElement('a');
  link.className = 'next-ticket glass';
  link.href = '/ticket/' + encodeURIComponent(b.code);
  link.innerHTML = `${icon('ticket')}<span>Your next ticket · ${esc(b.film)}<small>${showLabel(b)} · Seats ${esc(b.seats.join(', '))}</small></span>${icon('right')}`;
  anchor.after(link);
}
async function accountMenu() {
  bodyPop.innerHTML = '<h2 id="pop-title">Account</h2><div class="account-actions">Loading…</div>';
  const target = bodyPop.lastElementChild;
  pop.showModal();
  const user = await call('me');
  if (!target.isConnected || !pop.open) return;
  if (!user.email) {
    pop.close();
    return account();
  }
  target.innerHTML = `<small>${esc(user.name || user.email)}</small><a href="/account#my-bookings">${icon('ticket')}My bookings</a><a href="/my-list">${icon('list')}My list</a><button>${icon('bell')}Notifications</button><a href="/account">${icon('settings')}Profile settings</a><button>Sign out</button>`;
  target.querySelector('button').onclick = () => {
    pop.close();
    document.querySelector('#open-news').click();
  };
  const logout = target.lastElementChild;
  logout.onclick = () => {
    pop.close();
    leave('logout').then(() => location.assign('/account'));
  };
  const staff = await adminApi('access');
  if (staff.role && !staff.step && !staff.error)
    logout.insertAdjacentHTML(
      'beforebegin',
      '<a href="/admin">' + icon('grid') + 'Staff dashboard</a>',
    );
}

// Preserve the native select as the form control and keyboard fallback.
function chooseOption(select) {
  const sheet = document.createElement('dialog');
  sheet.className = 'choice-sheet';
  const title =
    select.getAttribute('aria-label') ||
    select.labels?.[0]?.firstChild?.textContent.trim() ||
    'Choose an option';
  sheet.setAttribute('aria-label', title);
  sheet.innerHTML = `<div class="pick-heading"><strong>${esc(title)}</strong><button>Close</button></div><input type="search" aria-label="Search options" placeholder="Search…"><div class="choices"></div>`;
  document.body.append(sheet);
  const input = sheet.querySelector('input'),
    list = sheet.lastElementChild;
  function draw() {
    list.replaceChildren();
    for (const option of select.options) {
      if (option.hidden || !option.text.toLowerCase().includes(input.value.trim().toLowerCase()))
        continue;
      const btn = document.createElement('button');
      btn.disabled = option.matches(':disabled');
      btn.setAttribute('aria-pressed', option.selected);
      const f = C.films.find((f) => f.title === option.text);
      btn.innerHTML =
        (f ? ' <img ' + imageAttrs(f) + '>' : '') +
        '<span>' +
        esc(option.text) +
        '</span>' +
        (option.selected ? icon('check') : '');
      btn.onclick = () => {
        if (select.isConnected && option.isConnected && !select.disabled) {
          select.selectedIndex = option.index;
          for (const event of ['input', 'change'])
            select.dispatchEvent(new Event(event, { bubbles: true }));
        }
        sheet.close();
      };
      list.append(btn);
    }
    if (!list.children.length) list.textContent = 'No matches';
  }
  input.oninput = draw;
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault();
      list.querySelector('button:enabled')?.focus();
    }
  };
  list.onkeydown = (e) => {
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const rows = [...list.querySelectorAll('button:enabled')];
      rows[rows.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
    }
  };
  sheet.querySelector('button').onclick = () => sheet.close();
  sheet.onclick = (e) => {
    const r = sheet.getBoundingClientRect();
    if (
      e.target === sheet &&
      (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    )
      sheet.close();
  };
  sheet.onclose = () => {
    sheet.remove();
    select.focus({ preventScroll: true });
  };
  draw();
  sheet.showModal();
  if (innerWidth > 700) {
    sheet.style.maxHeight =
      Math.max(
        180,
        Math.max(
          select.getBoundingClientRect().top,
          innerHeight - select.getBoundingClientRect().bottom,
        ) - 14,
      ) + 'px';
    const rect = select.getBoundingClientRect();
    sheet.style.width = Math.max(320, rect.width) + 'px';
    sheet.style.left = Math.max(8, Math.min(rect.left, innerWidth - sheet.offsetWidth - 8)) + 'px';
    sheet.style.top =
      Math.max(
        8,
        rect.bottom + sheet.offsetHeight < innerHeight
          ? rect.bottom + 4
          : rect.top - sheet.offsetHeight - 4,
      ) + 'px';
    input.focus();
  }
}
document.addEventListener('pointerdown', (e) => {
  const field = e.target.closest('select:not([multiple]):enabled');
  if (
    e.button !== 0 ||
    !field ||
    field.size > 1 ||
    !(field.id === 'qfilm' || field.options.length >= 8)
  )
    return;
  e.preventDefault();
  chooseOption(field);
});

function framePoster(src, onApply) {
  const editor = document.createElement('dialog');
  editor.className = 'poster-frame';
  editor.setAttribute('aria-label', 'Adjust poster');
  editor.innerHTML = `<div class="pick-heading"><strong>Adjust poster</strong><button>Close</button></div>
 <canvas width="720" height="1080"></canvas><p role="status">Loading artwork…</p>
 <button disabled>Rotate 90°</button>
 <label>Zoom<input type="range" min="1" max="3" value="1" step=".05"></label>
 <label>Horizontal<input type="range" min="0" max="1" step=".01" value=".5"></label>
 <label>Vertical<input type="range" min="0" max="1" step=".01" value=".5"></label>
 <button class="play" disabled>Use poster</button>`;
  document.body.append(editor);
  const [cancel, rotate, apply] = editor.querySelectorAll('button'),
    [zoom, x, y] = editor.querySelectorAll('input'),
    canvas = editor.querySelector('canvas'),
    ctx = canvas.getContext('2d'),
    msg = editor.querySelector('p');
  let turns = 0;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  function draw() {
    if (!img.naturalWidth) return;
    const w = turns % 2 ? img.naturalHeight : img.naturalWidth,
      h = turns % 2 ? img.naturalWidth : img.naturalHeight;
    const scale = Math.max(720 / w, 1080 / h) * zoom.value;
    ctx.resetTransform();
    ctx.clearRect(0, 0, 720, 1080);
    ctx.translate(
      (720 - w * scale) * x.value + (w * scale) / 2,
      (1080 - h * scale) * y.value + (h * scale) / 2,
    );
    ctx.rotate((turns * Math.PI) / 2);
    ctx.scale(scale, scale);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  }
  img.onload = () => {
    draw();
    msg.textContent = 'Changes apply when you save the film.';
    rotate.disabled = apply.disabled = false;
  };
  img.onerror = () => {
    msg.textContent = 'Upload the original poster first to edit this artwork.';
  };
  editor.oninput = draw;
  rotate.onclick = () => {
    turns = (turns + 1) % 4;
    draw();
  };
  cancel.onclick = () => editor.close();
  apply.onclick = () => {
    for (const quality of [0.9, 0.78, 0.65, 0.52, 0.4]) {
      const data = canvas.toDataURL('image/webp', quality);
      if (data.startsWith('data:image/webp;') && data.length < 260000) {
        onApply(data.split(',')[1]);
        editor.close();
        return;
      }
    }
    msg.textContent = 'Unable to save this crop. Try a smaller upload.';
  };
  editor.onclose = () => editor.remove();
  editor.showModal();
  img.src = src;
}
