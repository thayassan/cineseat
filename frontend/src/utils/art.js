const steps = (n, back) =>
  `<div class="steps"><button onclick="${back}">‹ Back</button>` +
  ['Showtime', 'Seats', 'Details', 'Ticket']
    .map(
      (t, i) =>
        `<span class="${i == n ? 'on' : ''}" ${i == n ? 'aria-current="step"' : ''}>${i + 1}. ${t}</span>`,
    )
    .join('') +
  '</div>';
function best() {
  const need = S.adult + S.child,
    hall = C.shows.find((s) => s.id == S.show).hall,
    map = C.seats(hall),
    mid = (C.halls[hall][0].length - 1) / 2;
  let pickd = null,
    score = 1e9;
  map.forEach((s, i) => {
    const g = map.slice(i, i + need);
    if (
      g.length < need ||
      g.some(
        (x, j) =>
          x.row != s.row ||
          x.col != s.col + j ||
          S.taken.includes(x.id) ||
          ['W', 'X', 'C'].includes(x.type),
      )
    )
      return;
    const preference = currentAccount?.preferences?.seat;
    const penalty = preference && g.some((x) => hallTypes[x.type] !== preference) ? 1000 : 0;
    const v = penalty + Math.abs(s.col + (need - 1) / 2 - mid) + Math.abs(s.row - 1.5) * 2;
    if (v < score) {
      score = v;
      pickd = g;
    }
  });
  if (pickd) {
    S.seats = pickd.map((x) => x.id);
    draw();
  } else notify('No seats together. Please choose them one by one.');
}
function calendarTime(time) {
  const [, h, m, suffix] = /^(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(time) || [];
  if (!h) return '';
  const hours = suffix ? (+h % 12) + (suffix.toUpperCase() === 'PM' ? 12 : 0) : +h;
  return String(hours).padStart(2, '0') + m + '00';
}
function save_(kind, r) {
  const d = r.date.replaceAll('-', ''),
    t = calendarTime(r.time);
  const body =
    kind == 'ics'
      ? [
          'BEGIN:VCALENDAR',
          'VERSION:2.0',
          'PRODID:-//CineSeat//EN',
          'BEGIN:VEVENT',
          'UID:' + r.code + '@cineseat',
          'DTSTAMP:' + d + 'T000000Z',
          'DTSTART;TZID=Asia/Colombo:' + d + 'T' + t,
          'SUMMARY:' + r.film,
          'DESCRIPTION:Seats ' + r.seats.join(' '),
          'END:VEVENT',
          'END:VCALENDAR',
        ].join('\r\n')
      : `CineSeat ticket\n${r.code}\n${r.film}\n${r.date} ${r.time}\nSeats ${r.seats.join(', ')}\nLKR ${r.total}`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body]));
  a.download = r.code + (kind == 'ics' ? '.ics' : '.txt');
  a.click();
}
