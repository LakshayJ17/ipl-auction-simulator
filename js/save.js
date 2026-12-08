/* =====================================================================
   SAVE / LOAD: keeps the game in localStorage so it survives a reload
   ===================================================================== */
// The game state is a web of plain objects, arrays, Maps and Sets in which the
// same object is reachable from several places (a player's sale sits in a squad
// and in the auction's sales list) and the code compares objects by identity.
// Plain JSON would duplicate those objects, so each one is written once and
// every other place refers to it by number. Players and teams from data.js never
// change during a game, so they are written as ids and come back as the very
// same objects.
const Save = (() => {
  const _isNode = typeof module !== 'undefined' && typeof window === 'undefined';
  const D = _isNode ? require('./data.js') : { TEAMS, PLAYERS };
  const VERSION = 1; // bump when the shape of the game state changes, so older saves are refused cleanly
  // Each game mode ('real', 'fantasy') has its own save, so starting one never wipes the other.
  const KEY = 'ipl-auction-save', INFO = 'ipl-auction-save-info'; // + '-' + mode; without it, the old single save
  const SLOTS = ['real', 'fantasy'];
  const PBY = new Map(D.PLAYERS.map(p => [p.id, p])), TBY = new Map(D.TEAMS.map(t => [t.id, t]));

  // The ball-by-ball commentary of an innings (about 45 KB) is only needed while
  // that match is watched live. A saved match keeps what its scorecard's Manhattan
  // chart reads: the last ball of each over and every wicket ball. This cuts a
  // full season's save from about 7 MB to well under 1 MB.
  function slim(v) {
    if (!Array.isArray(v.log) || !v.bat || !v.bowl) return v;
    const log = v.log.filter((l, i) => l.ev === 'W' || i === v.log.length - 1 || v.log[i + 1].ov !== l.ov)
      .map(l => ({ ov: l.ov, runs: l.runs, ev: l.ev }));
    return { ...v, log };
  }

  // value -> JSON-safe form. Objects become {r: n} (n-th stored object), players {p: id},
  // teams {t: id}; NaN/Infinity {n: '...'}; undefined in an array {u: 1}.
  function encode(root) {
    const ids = new Map(), nodes = [];
    const enc = v => {
      if (typeof v === 'number') return Number.isFinite(v) ? v : { n: String(v) };
      if (v === undefined || typeof v === 'function') return { u: 1 };
      if (v === null || typeof v !== 'object') return v;
      if (PBY.get(v.id) === v) return { p: v.id };
      if (TBY.get(v.id) === v) return { t: v.id };
      let i = ids.get(v);
      if (i !== undefined) return { r: i };
      i = nodes.length; ids.set(v, i); nodes.push(null);
      if (Array.isArray(v)) nodes[i] = { a: v.map(enc) };
      else if (v instanceof Map) nodes[i] = { m: [...v].map(([k, x]) => [enc(k), enc(x)]) };
      else if (v instanceof Set) nodes[i] = { s: [...v].map(enc) };
      else {
        const proto = Object.getPrototypeOf(v);
        if (proto !== Object.prototype && proto !== null) throw new Error('cannot save a ' + (v.constructor && v.constructor.name));
        const o = {}, s = slim(v);
        for (const k of Object.keys(s)) if (s[k] !== undefined && typeof s[k] !== 'function') o[k] = enc(s[k]);
        nodes[i] = { o };
      }
      return { r: i };
    };
    const top = enc(root);
    return { top, nodes };
  }

  function decode({ top, nodes }) {
    const objs = nodes.map(n => n.a ? [] : n.m ? new Map() : n.s ? new Set() : {});
    const dec = v => {
      if (v === null || typeof v !== 'object') return v;
      if ('r' in v) { if (!(v.r in objs)) throw new Error('broken save'); return objs[v.r]; }
      if ('p' in v) { const p = PBY.get(v.p); if (!p) throw new Error('unknown player ' + v.p); return p; }
      if ('t' in v) { const t = TBY.get(v.t); if (!t) throw new Error('unknown team ' + v.t); return t; }
      if ('n' in v) return Number(v.n);
      if ('u' in v) return undefined;
      throw new Error('broken save');
    };
    nodes.forEach((n, i) => {
      const x = objs[i];
      if (n.a) n.a.forEach((v, j) => { x[j] = dec(v); });
      else if (n.m) for (const [k, v] of n.m) x.set(dec(k), dec(v));
      else if (n.s) for (const v of n.s) x.add(dec(v));
      else for (const k of Object.keys(n.o)) if (k !== '__proto__') x[k] = dec(n.o[k]);
    });
    return dec(top);
  }

  const store = () => { try { return window.localStorage; } catch { return null; } }; // blocked storage throws

  const slot = mode => { if (!SLOTS.includes(mode)) throw new Error('unknown game mode ' + mode); return '-' + mode; };

  // Before there were two saves there was one: move it to its mode's slot (a Real IPL game's summary
  // starts "Real IPL"), unless that slot already holds a game.
  function migrate() {
    const ls = store(); if (!ls) return;
    try {
      const game = ls.getItem(KEY), inf = ls.getItem(INFO); if (game === null) { if (inf !== null) ls.removeItem(INFO); return; }
      let i = null; try { i = JSON.parse(inf); } catch { }
      const s = slot(i && /^Real IPL/.test(i.where || '') ? 'real' : 'fantasy');
      if (ls.getItem(KEY + s) === null) { ls.setItem(KEY + s, game); if (inf !== null) ls.setItem(INFO + s, inf); }
      ls.removeItem(KEY); ls.removeItem(INFO);
    } catch { }
  }

  // info: a small summary shown on the home screen, stored apart so it can be read without the game
  function write(mode, state, info) {
    const ls = store(); if (!ls) return false; const s = slot(mode);
    ls.setItem(KEY + s, JSON.stringify({ v: VERSION, game: encode(state) })); // throws when storage is full
    ls.setItem(INFO + s, JSON.stringify({ v: VERSION, at: Date.now(), ...info }));
    return true;
  }
  // the summary, or null when there is no save; {..., old: true} when this version can't load it
  function info(mode) {
    const ls = store(); if (!ls) return null; const s = slot(mode);
    try {
      const i = JSON.parse(ls.getItem(INFO + s)); if (!i || !ls.getItem(KEY + s)) return null;
      return i.v === VERSION ? i : { ...i, old: true };
    } catch { return { old: true }; }
  }
  function read(mode) {
    const s = JSON.parse(store().getItem(KEY + slot(mode)));
    if (!s || s.v !== VERSION) throw new Error('this save is from another version of the game');
    return decode(s.game);
  }
  function clear(mode) { const ls = store(), s = slot(mode); if (ls) { ls.removeItem(KEY + s); ls.removeItem(INFO + s); } }

  return { encode, decode, migrate, write, info, read, clear, SLOTS, VERSION };
})();

if (typeof module !== 'undefined' && typeof window === 'undefined') module.exports = Save;
