// Public display data only. The backend checks prices and seats again.
(function (x) {
  const films = [
    {
      id: 'doomsday',
      title: 'Avengers: Doomsday',
      meta: '2026 • English • Superhero • Runtime not listed',
      runtime: 'Not listed',
      cast: 'Robert Downey Jr., Chris Evans, Chris Hemsworth',
      released: '18 December 2026',
      about: 'Marvel’s heroes come together to face Doctor Doom.',
      hue: 135,
    },
    {
      id: 'dune3',
      title: 'Dune: Part Three',
      meta: '2026 • English • Sci-fi • 2h 30m',
      runtime: '2h 30m',
      cast: 'Timothée Chalamet, Zendaya, Florence Pugh',
      released: '18 December 2026',
      about: 'Now Emperor, Paul Atreides must face the cost of his rule.',
      hue: 28,
    },
    {
      id: 'jumanji',
      title: 'Jumanji: Open World',
      meta: '2026 • English • Adventure • 2h 01m',
      runtime: '2h 01m',
      cast: 'Dwayne Johnson, Kevin Hart, Jack Black, Karen Gillan',
      released: '25 December 2026',
      about: 'The game breaks loose and brings its chaos into the real world.',
      hue: 175,
    },
    {
      id: 'king',
      title: 'King',
      meta: '2026 • Hindi • Action • 3h 17m',
      runtime: '3h 17m',
      cast: 'Shah Rukh Khan, Suhana Khan',
      released: 'December 2026',
      about: 'An action thriller led by Shah Rukh Khan.',
      hue: 350,
    },
  ];
  const halls = {
    small: ['SSS..SSS', 'SSSSSSSS', 'SSSSSSSS', 'PPP..PPP'],
    large: [
      'SSSSSS..SSSSSS',
      'SSSSSS..SSSSSS',
      'SSSSSS..SSSSSS',
      'SSSSSS..SSSSSS',
      'PPPPPP..PPPPPP',
      'PPPPPP..PPPPPP',
    ],
  };
  const shows = [
    { id: '1830', time: '6:30 PM', hall: 'small' },
    { id: '2115', time: '9:15 PM', hall: 'large' },
  ];
  const prices = { S: { adult: 1400, child: 1100 }, P: { adult: 1800, child: 1500 } };
  const layout = (rows, specs = {}) =>
    rows.flatMap((r, i) => {
      let n = 0,
        pairs = 0;
      const count = r.replace(/[.E]/g, '').length;
      return [...r]
        .map((type, col) => {
          if (type === '.' || type === 'E') return null;
          const index = specs.reverse ? count - n : n + 1;
          n++;
          const id = (specs.letters?.[i] || String.fromCharCode(65 + i)) + index;
          const pair = type === 'C' ? i + '-' + Math.floor(pairs++ / 2) : null;
          return { id, row: i, col, type, pair };
        })
        .filter(Boolean);
    });
  const group = (map, id) => {
    const seat = map.find((x) => x.id === id);
    return seat?.pair ? map.filter((x) => x.pair === seat.pair).map((x) => x.id) : [id];
  };
  const today = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());
  x.core = {
    today,
    films,
    shows,
    halls,
    prices,
    layout,
    rates: {},
    group,
    seats: (h) => layout(halls[h], x.core.specs?.[h]),
  };
})(window);
