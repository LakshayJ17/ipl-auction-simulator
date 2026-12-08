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

   The FANTASY mode uses the same machinery after its own 2027 mega auction
   (no retentions): mini-auctions in 2028 and 2029, a mega auction with
   retentions in 2030, and every three years after; ₹120 Cr cap and purse.
   Functions that depend on the mode take it as their last argument
   ('real' by default).
   ===================================================================== */
const Real = (() => {
  const _isNode = typeof module !== 'undefined' && typeof window === 'undefined';
  const D = _isNode ? require('./data.js') : { TEAMS, PLAYERS, REAL, makeSets };
  const Au = _isNode ? require('./auction.js') : Auction;
  const R = D.REAL;
  const BYNAME = new Map(D.PLAYERS.map(p => [p.name, p]));
  const TBY = Object.fromEntries(D.TEAMS.map(t => [t.id, t]));

  const FIRST_MEGA = { real: 2028, fantasy: 2030 }, CYCLE = 3;
  const isMega = (y, mode = 'real') => y >= FIRST_MEGA[mode] && (y - FIRST_MEGA[mode]) % CYCLE === 0;
  const RULES = {
    cap: R.salaryCap, // a club's salaries can't add up to more than this
    mini: { ovsFeeCap: R.ovsFeeCap }, // no RTM in a mini-auction
    // a mega auction: up to 6 retentions and RTMs in all, at most 5 capped and 2 uncapped.
    // Retaining costs a fixed amount: the 1st capped player ₹18 Cr, then 14, 11, 18, 14; uncapped ₹4 Cr each.
    mega: { purse: R.salaryCap, retain: 6, capped: 5, uncapped: 2, cappedCost: [1800, 1400, 1100, 1800, 1400], uncappedCost: 400 },
    assumedFrom: 2028,
  };
  // the fantasy league: the same rules, with the ₹120 Cr purse its 2027 auction started from
  const FRULES = { ...RULES, cap: 12000, mega: { ...RULES.mega, purse: 12000 }, assumedFrom: Infinity };
  const rules = (mode = 'real') => mode === 'fantasy' ? FRULES : RULES;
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
  /* Retention pay. A retained player is paid his own salary, but the purse loses whichever is higher:
     the slab prices added up, or the salaries added up. (The 2025 rule: KKR paid Rinku Singh ₹13 Cr
     in his ₹18 Cr slot and lost ₹69 Cr of purse for ₹57 Cr of salaries; Klaasen's ₹23 Cr in an
     ₹18 Cr slot cost SRH the extra.) So a pay cut doesn't free money for this auction unless it
     offsets a star who asked for more than his slab, but it is his salary from then on, and in
     mini-auction years the purse is the cap minus the salaries kept. */
  const r25 = v => Math.round(v / 25) * 25;
  const market = p => Au.baseValue(p) * 1.6; // what a player expects he'd fetch at the auction
  // a fixed mood per player and year: asking twice, or reloading, gives the same answer
  const mood = (p, year) => { let h = Math.imul(p.id + 1, 2654435761) ^ Math.imul(year, 40503); h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13; return ((h >>> 0) % 1000) / 1000; };
  // what he asks to be paid in a slot with this slab price: the slab, or more if he'd fetch more at the auction
  function demand(p, slab) { const want = r25(market(p) * 0.75); return want > slab ? Math.min(want, r25(slab * 1.4)) : slab; }
  // the club asks him to take less: the lowest he'll accept, or null if he won't move. About half of
  // players just say no (the slot price is theirs by right); loyal clubs (CSK, KKR…) hear yes more often.
  // Those who say yes go down towards what they'd fetch at the auction, but never below 70% of the slot
  // (Rinku Singh took ₹13 Cr in an ₹18 Cr slot in 2025); stars who'd get more at the auction barely move.
  function cutOffer(team, p, year, slab) {
    const now = demand(p, slab), loyal = TBY[team.id].persona.rtm || 1, m = mood(p, year);
    if (m > 0.5 * loyal) return null;
    const floor = Math.max(market(p) * (0.6 + 0.35 * m) / loyal, slab * 0.7);
    const take = r25(Math.min(now, floor));
    return take <= now - 25 ? take : null;
  }
  // the bill for a mega-auction retention: each player's slab and salary (deals: agreed salaries by player id)
  function megaBill(keep, deals = {}) {
    const slabs = megaCosts(keep), pay = new Map();
    for (const p of keep) { const d = demand(p, slabs.get(p.id)); pay.set(p.id, deals[p.id] != null ? Math.min(deals[p.id], d) : d); }
    const add = m => Array.from(m.values()).reduce((a, b) => a + b, 0);
    const slabTotal = add(slabs), payTotal = add(pay);
    return { slabs, pay, slabTotal, payTotal, deduct: Math.max(slabTotal, payTotal) };
  }
  // AI clubs ask the players their slot overpays to take less; whoever agrees, takes less
  function aiDeals(team, keep, year) {
    const slabs = megaCosts(keep), deals = {};
    for (const p of keep) {
      const slab = slabs.get(p.id);
      if (market(p) * 0.75 >= slab * 0.8) continue; // near enough worth his slot: not worth the awkward conversation
      const take = cutOffer(team, p, year, slab);
      if (take != null) deals[p.id] = take;
    }
    return deals;
  }

  // can a club keep these players? (null = yes, otherwise why not)
  function checkKeep(kind, team, keep, mode) {
    const RL = rules(mode);
    if (kind === 'mega') {
      const m = RL.mega, unc = keep.filter(p => p.unc).length, capped = keep.length - unc;
      if (keep.length > m.retain) return `You can retain at most ${m.retain} players.`;
      if (capped > m.capped) return `At most ${m.capped} capped players can be retained.`;
      if (unc > m.uncapped) return `At most ${m.uncapped} uncapped players can be retained.`;
      return null;
    }
    if (keep.length > 25) return 'A squad can have at most 25 players: release some to make room.';
    if (keep.filter(p => p.ovs).length > 8) return 'At most 8 overseas players.';
    const sal = keep.reduce((s, p) => s + salaryOf(team, p), 0);
    if (sal > RL.cap) return `Those salaries add up to more than the ₹${RL.cap / 100} Cr cap.`;
    return null;
  }
  // An AI club's mega-auction retentions: its most valuable players, best first, while each is
  // worth about the price of retaining him (loyal clubs keep a little more readily). A retained
  // star is also a sure thing, where buying him back means a bidding war, hence the 0.75.
  // Clubs kept 4.6 players on average before the 2025 mega auction; this gives about the same.
  function aiKeepMega(team, mode) {
    const t = TBY[team.id], m = rules(mode).mega, loyal = t.persona.rtm;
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
  function aiKeepMini(team, mode) {
    const t = TBY[team.id], inXI = Au.bestXI(team.squad).used;
    const ranked = team.squad.slice().sort((a, b) => worth(b, t) - worth(a, t));
    const keep = ranked.filter(p => inXI.has(p.id)
      ? salaryOf(team, p) <= worth(p, t) * 3 + 300
      : salaryOf(team, p) <= worth(p, t) * 1.1 && p.ovr >= 66);
    const xi = keep.filter(p => inXI.has(p.id)), rest = keep.filter(p => !inXI.has(p.id));
    let out = xi.concat(rest).slice(0, Math.max(20, xi.length));
    while (checkKeep('mini', team, out, mode)) out = out.slice(0, -1); // the cap and the limits always hold
    return out;
  }
  // the plan for a year's auction, from last season's squads (seasonTeams = G.teams) and the user's choice
  function plan(year, seasonTeams, userId, userKeep, userDeals, mode = 'real') {
    const RL = rules(mode), kind = isMega(year, mode) ? 'mega' : 'mini', teams = {}, prev = {}, released = {}, kept = new Set(), cuts = [];
    for (const T of seasonTeams) for (const p of T.squad) prev[p.id] = T.id;
    for (const T of seasonTeams) {
      const keep = (T.id === userId ? userKeep : kind === 'mega' ? aiKeepMega(T, mode) : aiKeepMini(T, mode)).filter(p => !retired.has(p.name));
      keep.forEach(p => kept.add(p.id));
      released[T.id] = T.squad.filter(p => !keep.includes(p));
      if (kind === 'mega') {
        const bill = megaBill(keep, T.id === userId ? userDeals || {} : aiDeals(T, keep, year)), unc = keep.filter(p => p.unc).length;
        const squad = keep.map(p => ({ p, price: bill.pay.get(p.id), how: 'retained' }));
        for (const p of keep) if (bill.pay.get(p.id) < bill.slabs.get(p.id)) cuts.push({ team: T.id, p, slab: bill.slabs.get(p.id), pay: bill.pay.get(p.id) });
        teams[T.id] = { squad, purse: RL.mega.purse - bill.deduct, salaries: bill.payTotal, slabs: bill.slabTotal,
          rtm: RL.mega.retain - keep.length, rtmC: keep.length - unc, rtmU: unc };
      } else {
        const squad = keep.map(p => ({ p, price: salaryOf(T, p), how: 'retained' }));
        teams[T.id] = { squad, purse: RL.cap - squad.reduce((s, x) => s + x.price, 0), rtm: 0 };
      }
    }
    // the fantasy league never had the players only the real 2027 list added
    const pool = D.PLAYERS.filter(p => !kept.has(p.id) && !retired.has(p.name) && !(mode === 'fantasy' && p.realOnly));
    return { year, kind, mode, teams, pool, prev: kind === 'mega' ? prev : null, cuts, ovsFeeCap: kind === 'mini' ? RL.mini.ovsFeeCap : null, released, assumed: year >= RL.assumedFrom, ...setsFor(pool, kind) };
  }

  return { start, plan, isMega, RULES, rules, checkKeep, megaCosts, megaBill, demand, cutOffer, market, aiKeepMega, aiKeepMini, salaryOf, worth };
})();

if (typeof module !== 'undefined' && typeof window === 'undefined') module.exports = Real;
