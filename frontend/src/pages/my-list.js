raw.myList = () => {
  nav('list');
  const films = C.films.filter((f) => list.has(f.id));
  app.innerHTML =
    '<div class="head"><h1>My List</h1><a href="/movies">Browse movies ' +
    icon('arrow') +
    '</a></div>' +
    (films.length
      ? '<div class="cards"></div>'
      : '<section class="empty glass"><h2>Save a film for later</h2><p>Use the bookmark on a film to keep it in this tab.</p><button class="main" onclick="movies()">Browse movies</button></section>');
  if (films.length) renderCards(q('.cards'), films);
  scrollTo(0, 0);
};
const send_ = window.pay;
window.pay = async () => {
  const b = q('.bar .main');
  if (b?.disabled) return;
  if (b) {
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    b.textContent = 'Confirming…';
  }
  try {
    await send_();
  } finally {
    if (b?.isConnected) {
      b.disabled = false;
      b.removeAttribute('aria-busy');
      b.textContent = 'Confirm (test booking)';
    }
  }
};
