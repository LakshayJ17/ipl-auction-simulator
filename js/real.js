'use strict';
/* =====================================================================
   REAL IPL MODE: the actual calendar, from the real IPL 2027 retentions
   - 2027: every club's real retained squad and purse (retentions of Nov 2026),
     then the mini-auction (16 Dec 2026, Goa) for the released players.
   - 2028: mega auction. Each club retains under the rules (up to 6, at fixed
     prices), everyone else goes back into the pool, and RTM cards come back.
   - 2029, 2030: mini-auctions. Clubs release players and buy in a smaller auction.
   - 2031: mega again (every three years), and so on.
   Rules for 2028 onwards hadn't been announced (as of Nov 2026), so the
   2025–27 cycle's rules are assumed. Money is in lakhs (₹1 Cr = 100).
   ===================================================================== */
const Real = (() => {
  const _isNode = typeof module !== 'undefined' && typeof window === 'undefined';
  const D = _isNode ? require('./data.js') : { TEAMS, PLAYERS, REAL, makeSets };
  const Au = _isNode ? require('./auction.js') : Auction;
  const R = D.REAL;
  const BYNAME = new Map(D.PLAYERS.map(p => [p.name, p]));
  const TBY = Object.fromEntries(D.TEAMS.map(t => [t.id, t]));

  const FIRST_MEGA = 2028, CYCLE = 3;
  const isMega = y => y >= FIRST_MEGA && (y - FIRST_MEGA) % CYCLE === 0;
  const RULES = {
    cap: R.salaryCap, // a club's salaries can't add up to more than this
    mini: { ovsFeeCap: R.ovsFeeCap }, // no RTM in a mini-auction
    // a mega auction: up to 6 retentions and RTMs in all, at most 5 capped and 2 uncapped.
    // Retaining costs a fixed amount: the 1st capped player ₹18 Cr, then 14, 11, 18, 14; uncapped ₹4 Cr each.
    mega: { purse: R.salaryCap, retain: 6, capped: 5, uncapped: 2, cappedCost: [1800, 1400, 1100, 1800, 1400], uncappedCost: 400 },
    assumedFrom: 2028,
  };
  const retired = new Set(R.retired || []);
  const salaryOf = (team, p) => { const b = team.buys && team.buys.find(x => x.p.id === p.id); return b ? b.price : p.base; };
  // what a club expects a player would cost to buy back at auction (the market value, its own taste)
  const worth = (p, t) => Au.baseValue(p) * Au.taste(t, p) * 1.6;
  // sets and base prices for an auction's pool: marquee sets of the biggest names in a mega auction
  function setsFor(pool, kind) {
    const marquee = kind === 'mega' ? pool.slice().sort((a, b) => b.ovr - a.ovr).slice(0, 16).map(p => p.name) : [];
    return D.makeSets(pool, marquee);
  }

  /* ---------------- 2027: the real starting point ---------------- */
  function start() {
    const Y = R.y2027, teams = {}, kept = new Set();
    for (const t of D.TEAMS) {
      const r = Y.teams[t.id];
      const squad = r.retained.map(name => {
        const p = BYNAME.get(name); kept.add(p.id);
        return { p, price: R.salary2027[name] != null ? R.salary2027[name] : R.salary2026[name], how: 'retained' };
      });
      teams[t.id] = { squad, purse: r.purse, rtm: 0 };
    }
    const away = new Set(Y.unavailable || []); // withdrew from IPL 2027 only: back in the pool from 2028
    // The official auction list (3 Dec 2026): exactly those players, in the official sets and order, at
    // their registered base prices. Without it, every released player, in sets built here.
    const A = Y.auction;
    const pool = A ? A.players.map(([name]) => BYNAME.get(name))
      : D.PLAYERS.filter(p => !kept.has(p.id) && !retired.has(p.name) && !away.has(p.name) && !p.realOnly);
    const sets = A ? { sets: A.sets, setOf: Object.fromEntries(A.players.map(([n, set]) => [BYNAME.get(n).id, set])),
      base: Object.fromEntries(A.players.map(([n, , b]) => [BYNAME.get(n).id, b])) } : setsFor(pool, 'mini');
    const released = {};
    for (const t of D.TEAMS) released[t.id] = (Y.teams[t.id].released || []).map(n => BYNAME.get(n)).filter(Boolean);
    return { year: 2027, kind: 'mini', when: Y.when, teams, pool, prev: null, ovsFeeCap: RULES.mini.ovsFeeCap, released, real: true, official: !!A, ...sets };
  }

  /* ---------------- later years ---------------- */
  // a mega auction's retention prices: capped players in the order kept (best first), uncapped at the fixed price
  function megaCosts(keep) {
    const m = RULES.mega, costs = new Map(); let c = 0;
    for (const p of keep) costs.set(p.id, p.unc ? m.uncappedCost : m.cappedCost[c++]);
    return costs;
  }
  // can a club keep these players? (null = yes, otherwise why not)
  function checkKeep(kind, team, keep) {
    if (kind === 'mega') {
      const m = RULES.mega, unc = keep.filter(p => p.unc).length, capped = keep.length - unc;
      if (keep.length > m.retain) return `You can retain at most ${m.retain} players.`;
      if (capped > m.capped) return `At most ${m.capped} capped players can be retained.`;
      if (unc > m.uncapped) return `At most ${m.uncapped} uncapped players can be retained.`;
      return null;
    }
    if (keep.length > 25) return 'A squad can have at most 25 players: release some to make room.';
    if (keep.filter(p => p.ovs).length > 8) return 'At most 8 overseas players.';
    const sal = keep.reduce((s, p) => s + salaryOf(team, p), 0);
    if (sal > RULES.cap) return `Those salaries add up to more than the ₹${RULES.cap / 100} Cr cap.`;
    return null;
  }
  // An AI club's mega-auction retentions: its most valuable players, best first, while each is
  // worth about the price of retaining him (loyal clubs keep a little more readily). A retained
  // star is also a sure thing, where buying him back means a bidding war, hence the 0.75.
  // Clubs kept 4.6 players on average before the 2025 mega auction; this gives about the same.
  function aiKeepMega(team) {
    const t = TBY[team.id], m = RULES.mega, loyal = t.persona.rtm;
    const keep = []; let capped = 0, unc = 0;
    for (const p of team.squad.slice().sort((a, b) => worth(b, t) - worth(a, t))) {
      if (keep.length >= m.retain) break;
      if (p.unc) { if (unc < m.uncapped && worth(p, t) * loyal >= m.uncappedCost) { keep.push(p); unc++; } continue; }
      if (capped < m.capped && worth(p, t) * loyal >= m.cappedCost[capped] * 0.75) { keep.push(p); capped++; }
    }
    return keep;
  }
  // An AI club's mini-auction release: keep its XI and players worth their salary, release
  // overpaid and surplus players, and leave room to buy (at most 20 kept: clubs released
  // about 6–7 players each before the 2027 mini-auction).
  function aiKeepMini(team) {
    const t = TBY[team.id], inXI = Au.bestXI(team.squad).used;
    const ranked = team.squad.slice().sort((a, b) => worth(b, t) - worth(a, t));
    const keep = ranked.filter(p => inXI.has(p.id)
      ? salaryOf(team, p) <= worth(p, t) * 3 + 300
      : salaryOf(team, p) <= worth(p, t) * 1.1 && p.ovr >= 66);
    const xi = keep.filter(p => inXI.has(p.id)), rest = keep.filter(p => !inXI.has(p.id));
    let out = xi.concat(rest).slice(0, Math.max(20, xi.length));
    while (checkKeep('mini', team, out)) out = out.slice(0, -1); // the cap and the limits always hold
    return out;
  }
  // the plan for a year's auction, from last season's squads (seasonTeams = G.teams) and the user's choice
  function plan(year, seasonTeams, userId, userKeep) {
    const kind = isMega(year) ? 'mega' : 'mini', teams = {}, prev = {}, released = {}, kept = new Set();
    for (const T of seasonTeams) for (const p of T.squad) prev[p.id] = T.id;
    for (const T of seasonTeams) {
      const keep = (T.id === userId ? userKeep : kind === 'mega' ? aiKeepMega(T) : aiKeepMini(T)).filter(p => !retired.has(p.name));
      keep.forEach(p => kept.add(p.id));
      released[T.id] = T.squad.filter(p => !keep.includes(p));
      if (kind === 'mega') {
        const costs = megaCosts(keep), unc = keep.filter(p => p.unc).length;
        const squad = keep.map(p => ({ p, price: costs.get(p.id), how: 'retained' }));
        teams[T.id] = { squad, purse: RULES.mega.purse - squad.reduce((s, x) => s + x.price, 0),
          rtm: RULES.mega.retain - keep.length, rtmC: keep.length - unc, rtmU: unc };
      } else {
        const squad = keep.map(p => ({ p, price: salaryOf(T, p), how: 'retained' }));
        teams[T.id] = { squad, purse: RULES.cap - squad.reduce((s, x) => s + x.price, 0), rtm: 0 };
      }
    }
    const pool = D.PLAYERS.filter(p => !kept.has(p.id) && !retired.has(p.name));
    return { year, kind, teams, pool, prev: kind === 'mega' ? prev : null, ovsFeeCap: kind === 'mini' ? RULES.mini.ovsFeeCap : null, released, assumed: year >= RULES.assumedFrom, ...setsFor(pool, kind) };
  }

  return { start, plan, isMega, RULES, checkKeep, megaCosts, aiKeepMega, aiKeepMini, salaryOf, worth };
})();

if (typeof module !== 'undefined' && typeof window === 'undefined') module.exports = Real;
