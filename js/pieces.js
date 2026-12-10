/* Векторные фигуры для доски. Собственный минималистичный набор, без внешних файлов. */
(function () {
  const wrap = (inner, color) => {
    const fill = color === 'w' ? '#f2f5ee' : '#26362a';
    const stroke = color === 'w' ? '#26362a' : '#0c130d';
    const shine = color === 'w' ? '#ffffff' : '#4d6b52';
    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <g stroke="${stroke}" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round" fill="${fill}">
        ${inner}
      </g>
      <g fill="${shine}" opacity="${color === 'w' ? 0.55 : 0.35}">
        <ellipse cx="36" cy="26" rx="7" ry="3" transform="rotate(-35 36 26)"/>
      </g>
    </svg>`;
  };

  const base = '<path d="M24 78 L76 78 L81 88 L19 88 Z"/><path d="M29 70 L71 70 L75 78 L25 78 Z"/>';

  const shapes = {
    p: `<circle cx="50" cy="29" r="12"/>
        <path d="M36 46 Q50 39 64 46 L69 70 L31 70 Z"/>${base}`,
    r: `<path d="M24 22 L35 22 L35 33 L44 33 L44 22 L56 22 L56 33 L65 33 L65 22 L76 22 L76 44 L68 50 L68 70 L76 78 L24 78 L32 70 L32 50 L24 44 Z"/>${base}`,
    n: `<path d="M27 84 L27 72 C27 59 33 51 44 45 L37 35 L47 25 L51 14 L63 29 L76 35 L80 49 L70 57 L67 70 L73 84 Z"/>
        <path d="M51 14 L58 30 L47 25 Z" fill="none"/>
        <circle cx="63" cy="43" r="2.6" fill="#0c130d" stroke="none"/>
        <path d="M40 56 Q52 62 67 56" fill="none" opacity="0.55"/>${base}`,
    b: `<path d="M50 12 C39 25 33 36 33 46 C33 57 41 64 50 68 C59 64 67 57 67 46 C67 36 61 25 50 12 Z"/>
        <path d="M50 28 L57 44 L50 51 L43 44 Z" fill="none"/>
        <path d="M31 68 L69 68 L73 76 L27 76 Z"/>${base}`,
    q: `<path d="M20 30 L33 47 L41 22 L50 44 L59 22 L67 47 L80 30 L73 68 L27 68 Z"/>
        <circle cx="20" cy="27" r="4"/><circle cx="41" cy="19" r="4"/>
        <circle cx="59" cy="19" r="4"/><circle cx="80" cy="27" r="4"/>
        <path d="M28 68 L72 68 L75 76 L25 76 Z"/>${base}`,
    k: `<path d="M46 8 L54 8 L54 20 L63 24 L58 40 L68 50 L72 68 L28 68 L32 50 L42 40 L37 24 L46 20 Z"/>
        <path d="M50 2 L50 16 M43 9 L57 9" fill="none" stroke-width="4"/>
        <path d="M28 68 L72 68 L75 76 L25 76 Z"/>${base}`,
  };

  const out = {};
  for (const c of ['w', 'b']) {
    for (const t of ['p', 'r', 'n', 'b', 'q', 'k']) {
      out[c + t] = wrap(shapes[t], c);
    }
  }
  window.PIECES_SVG = out;
  window.PIECE_NAMES = { p: 'пешка', r: 'ладья', n: 'конь', b: 'слон', q: 'ферзь', k: 'король' };
  window.PIECE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
})();
