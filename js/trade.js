'use strict';
/* =====================================================================
   TRADING WINDOW — player swaps and all-cash deals, IPL style
   - A trade is a player-for-player swap (any number each way) or a one-way all-cash deal.
   - The player moves on his existing salary (his auction price). Purses adjust by the difference:
     the side that takes on more salary pays it out of its purse.
   - Players bought at an auction can't be traded in the window right after that auction, so in this
     game the window opens in the off-season, after the IPL season.
   - Each player can be traded once per window. Squads must stay 18–25 with at most 8 overseas.
   Money is in lakhs, like the rest of the game.
   ===================================================================== */
const Trade = (() => {
  const _isNode = typeof module !== 'undefined' && typeof window === 'undefined';
  const Au = _isNode ? require('./auction.js') : Auction;
  const E = _isNode ? require('./engine.js') : Engine;
  const D = _isNode ? require('./data.js') : { TEAMS };
  const TINFO = Object.fromEntries(D.TEAMS.map(t => [t.id, t]));
  const MAX_SQUAD = 25, MIN_SQUAD = 18, MAX_OVS = 8;
  const rand = Math.random;

  /* ---------------- valuation ---------------- */
  const mv = p => Au.baseValue(p); // market value, the same curve the auction AI starts from
  const salary = (team, p) => { const b = team.buys.find(x => x.p.id === p.id); return b ? b.price : p.base; };
  // how good a squad is: its best XI (+ impact) plus the cover behind it (injuries happen)
  function strength(squad) {
    const x = Au.bestXI(squad);
    const best = {};
    for (const p of squad) if (!x.used.has(p.id)) best[p.cat] = Math.max(best[p.cat] || 0, p.ovr);
    let depth = 0;
    for (const c of ['WK', 'BAT', 'AR', 'PACE', 'SPIN']) depth += Math.max(0, (best[c] || 0) - 60);
    return { score: x.score + 0.15 * depth, used: x.used };
  }
  // Weights of a deal's parts (see utility), in lakh-like points: each point of best-XI score is worth 40,
  // a player's market value counts a quarter (60% of that for a bench player). Salary moving between
  // purses counts little, because a purse has few uses once the mega auction is over: weighted
  // heavily it made every extra player in an offer look like a cost (offering more got a worse answer)
  // and made dumping a star's salary look like a good deal for the user.
  const W = { xi: 40, asset: 0.25, bench: 0.6, surplus: 0.25, cash: 0.2, userCash: 0.05 };
  // squad depth a club wants in each role (as in the auction); bench players beyond it are surplus
  const DEPTH = { WK: 2, BAT: 6, AR: 5, PACE: 7, SPIN: 4 };
  const ROLE = { WK: 'wicketkeeper', BAT: 'batter', AR: 'all-rounder', PACE: 'fast bowler', SPIN: 'spinner' };
  const benchW = (squad, p) => squad.filter(x => x.cat === p.cat).length > DEPTH[p.cat] ? W.surplus : W.bench;
  // a team's view of a deal: it gives `give`, gets `get` from team `from`. What happens to its XI,
  // its squad value and its purse. AI clubs also weigh players by their persona's taste (spin-loving
  // CSK, Moneyball RR…), as in the auction; the user's side is judged on plain value.
  function utility(team, give, get, from, ai) {
    const before = team.squad, after = before.filter(p => !give.includes(p)).concat(get);
    const sb = strength(before), sa = strength(after);
    const t = ai && TINFO[team.id];
    // a starter counts in full; a bench player less, and less still in a role the club is already stacked in
    const w = (p, s, sq) => mv(p) * (t ? Au.taste(t, p) : 1) * (s.used.has(p.id) ? 1 : benchW(sq, p));
    const asset = get.reduce((v, p) => v + w(p, sa, after), 0) - give.reduce((v, p) => v + w(p, sb, before), 0);
    const cash = give.reduce((v, p) => v + salary(team, p), 0) - get.reduce((v, p) => v + salary(from, p), 0);
    return { u: W.xi * (sa.score - sb.score) + W.asset * asset + (ai ? W.cash : W.userCash) * cash, dxi: sa.score - sb.score, cash };
  }
  // what a franchise needs to gain before it says yes; stars and loyal clubs are harder to prise loose
  function threshold(team, give) {
    const top = team.squad.slice().sort((a, b) => b.ovr - a.ovr).slice(0, 3);
    let t = 5 + 0.06 * give.reduce((s, p) => s + mv(p), 0);
    for (const p of give) if (top.includes(p) || p.ovr >= 88) t += 0.2 * mv(p);
    return t * (TINFO[team.id] ? TINFO[team.id].persona.rtm : 1);
  }

  /* ---------------- the window ---------------- */
  function open(teams, userId, year) {
    const win = { year, userId, teams, byId: Object.fromEntries(teams.map(t => [t.id, t])), moved: new Set(), log: [], news: [], offers: [], declined: new Set() };
    aiTrades(win, 2 + Math.floor(rand() * 3));
    win.offers = aiOffers(win, 3);
    return win;
  }
  const ovs = squad => squad.filter(p => p.ovs).length;
  // is the deal allowed? A gives `give` to B and gets `get` back
  function check(win, aId, bId, give, get) {
    const A = win.byId[aId], B = win.byId[bId];
    if (!A || !B || aId === bId) return 'Pick a trade partner.';
    if (!give.length && !get.length) return 'Add at least one player.';
    for (const p of give) if (!A.squad.includes(p)) return `${p.name} isn't in ${A.short}'s squad.`;
    for (const p of get) if (!B.squad.includes(p)) return `${p.name} isn't in ${B.short}'s squad.`;
    for (const p of give.concat(get)) if (win.moved.has(p.id)) return `${p.name} has already been traded in this window.`;
    const aN = A.squad.length - give.length + get.length, bN = B.squad.length - get.length + give.length;
    if (aN > MAX_SQUAD || bN > MAX_SQUAD) return `That takes ${aN > MAX_SQUAD ? A.short : B.short} past 25 players.`;
    if (aN < MIN_SQUAD || bN < MIN_SQUAD) return `That leaves ${aN < MIN_SQUAD ? A.short : B.short} below 18 players.`;
    const aO = ovs(A.squad) - ovs(give) + ovs(get), bO = ovs(B.squad) - ovs(get) + ovs(give);
    if (aO > MAX_OVS || bO > MAX_OVS) return `That gives ${aO > MAX_OVS ? A.short : B.short} more than 8 overseas players.`;
    // a squad without a wicketkeeper can't name a legal XI
    const wk = (sq, out, inn) => sq.filter(p => !out.includes(p)).concat(inn).some(p => p.role === 'WK');
    if (!wk(A.squad, give, get)) return `That leaves ${A.short} without a wicketkeeper.`;
    if (!wk(B.squad, get, give)) return `That leaves ${B.short} without a wicketkeeper.`;
    const out = give.reduce((s, p) => s + salary(A, p), 0), inn = get.reduce((s, p) => s + salary(B, p), 0);
    if (A.purse + out - inn < 0) return `${A.short} can't afford it: ${Au.fmt(inn - out)} more salary than the purse allows.`;
    if (B.purse + inn - out < 0) return `${B.short} can't afford it: ${Au.fmt(out - inn)} more salary than their purse allows.`;
    return null;
  }
  // AI side of a deal where `aId` gives `give` and gets `get` from AI team `bId`
  function judge(win, aId, bId, give, get) {
    const A = win.byId[aId], B = win.byId[bId];
    const v = utility(B, get, give, A, true), need = threshold(B, get);
    return { u: v.u, need, ok: v.u >= need, dxi: v.dxi };
  }
  // the user's side of the same deal (the user gives `give` and gets `get` from team bId)
  const forUser = (win, bId, give, get) => utility(win.byId[win.userId], give, get, win.byId[bId], false);
  function propose(win, aId, bId, give, get) {
    const why = check(win, aId, bId, give, get);
    if (why) return { legal: false, accepted: false, why };
    const B = win.byId[bId], j = judge(win, aId, bId, give, get);
    const top = B.squad.slice().sort((a, b) => b.ovr - a.ovr).slice(0, 3);
    const after = B.squad.filter(p => !get.includes(p)).concat(give), xiAfter = Au.bestXI(after).used, xiNow = Au.bestXI(B.squad).used;
    // a starter they lose with nobody of his kind, close to his level, left behind him
    const hole = get.find(p => xiNow.has(p.id) && !after.some(x => x.cat === p.cat && x.ovr >= p.ovr - 6));
    // a player you add who wouldn't play for them, in a role they already have plenty of
    const spare = give.find(p => !xiAfter.has(p.id) && after.filter(x => x.cat === p.cat).length > DEPTH[p.cat]);
    let why2;
    if (j.ok) why2 = `${B.short} accept!`;
    else if (get.some(p => top.includes(p)) && j.u < j.need * 0.6) why2 = `${get.find(p => top.includes(p)).name} is a core player for ${B.short}. They'd need a lot more.`;
    else if (hole && j.dxi < -2) why2 = `${B.short} have no one to replace ${hole.name} (${ROLE[hole.cat]}). They'd want a ${ROLE[hole.cat]} back.`;
    else if (spare && j.u < j.need) why2 = `${B.short} already have plenty of ${ROLE[spare.cat]}s, so ${spare.name} adds little for them.`;
    else if (j.dxi < -2) why2 = `${B.short} say it weakens their XI too much.`;
    else if (j.u > j.need * 0.6) why2 = `Close. ${B.short} want a little more.`;
    else why2 = `${B.short} aren't interested at that price.`;
    return { legal: true, accepted: j.ok, why: why2, interest: Math.max(0, Math.min(1, j.u / j.need)) };
  }
  function execute(win, aId, bId, give, get, quiet) {
    const A = win.byId[aId], B = win.byId[bId];
    const move = (from, to, p) => {
      const b = from.buys.find(x => x.p.id === p.id), price = b ? b.price : p.base;
      from.squad = from.squad.filter(x => x !== p); from.buys = from.buys.filter(x => x.p.id !== p.id);
      to.squad = to.squad.concat([p]); to.buys = to.buys.concat([{ p, price, how: 'trade', from: from.id }]);
      from.purse += price; to.purse -= price;
      win.moved.add(p.id);
    };
    give.forEach(p => move(A, B, p)); get.forEach(p => move(B, A, p));
    for (const T of [A, B]) fixSel(T, T.id !== win.userId);
    const entry = { a: aId, b: bId, give: give.slice(), get: get.slice(), cash: get.reduce((s, p) => s + salary(A, p), 0) - give.reduce((s, p) => s + salary(B, p), 0) };
    win.log.push(entry);
    if (!quiet) win.offers = aiOffers(win, 3, win.offers); // clubs react to the new squads
    return entry;
  }
  // keep a selection valid after players leave (AI teams simply re-pick)
  function fixSel(T, ai) {
    const has = p => T.squad.includes(p);
    const s = T.sel;
    if (ai || !s) { T.sel = E.autoSelect(T.squad); return; }
    if (s.batOrder) s.batOrder = s.batOrder.filter(id => T.squad.some(p => p.id === id));
    if (s.bowlPlan) s.bowlPlan = s.bowlPlan.map(id => T.squad.some(p => p.id === id) ? id : null);
    if (!s.xi.every(has) || (s.impact && !has(s.impact))) {
      // the user's XI: a like-for-like replacement for whoever left, the rest of the picks stay
      // (the plan is patched separately: overs of anyone no longer in the 12 go back to auto)
      const Se = _isNode ? require('./season.js') : Season;
      const p = Se.patchSel({ ...s, bowlPlan: null }, T.squad);
      if (p && s.bowlPlan) { const twelve = new Set([...p.xi, p.impact].filter(Boolean).map(x => x.id)); p.bowlPlan = s.bowlPlan.map(id => twelve.has(id) ? id : null); }
      T.sel = p || E.autoSelect(T.squad);
    }
  }

  // mid-season loans: will an AI club lend this player out for the rest of the season?
  // Only if he isn't in their plans and they keep enough cover without him.
  function lendJudge(teamId, squad, p, form) {
    // the XI their coach would pick today (form counts, as in the season)
    const bonus = {}; if (form) for (const x of squad) bonus[x.id] = (form[x.id] || 0) * 0.9;
    const sel = E.autoSelect(squad, bonus);
    if (sel.xi.includes(p) || sel.impact === p) return { ok: false, why: `${p.name} is in their XI plans, so they want him for the run-in.` };
    const loss = strength(squad).score - strength(squad.filter(x => x !== p)).score;
    const mood = TINFO[teamId] ? TINFO[teamId].persona.rtm : 1;
    if (loss > 1.2 / mood) return { ok: false, why: `They need ${p.name} as cover for their ${p.cat === 'PACE' ? 'pace attack' : p.cat === 'SPIN' ? 'spinners' : p.cat === 'WK' ? 'keeper' : p.cat === 'AR' ? 'all-rounders' : 'batting'}.` };
    return { ok: true, why: `${TINFO[teamId] ? TINFO[teamId].short : teamId} agree to the loan.` };
  }

  /* ---------------- deal finding ---------------- */
  const free = (win, T) => T.squad.filter(p => !win.moved.has(p.id));
  const pairs = a => { const r = []; for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) r.push([a[i], a[j]]); return r; };
  const ids = ps => ps.map(p => p.id).sort((a, b) => a - b).join(',');
  const offerKey = (from, give, get) => `${from}|${ids(give)}|${ids(get)}`;
  // the user's players a club likes most (what it would pay for each on its own)
  const likedBy = (win, bId, ps) => ps.map(p => ({ p, v: judge(win, win.userId, bId, [p], []).u })).sort((a, b) => b.v - a.v).map(x => x.p);
  const xiScore = squad => Au.bestXI(squad).score;
  const value = ps => ps.reduce((v, p) => v + mv(p), 0);
  // Of the deals the club would accept, the best one for the user. A deal where the user hands over
  // far more than they get (a 90 for a 70) is never suggested, even when it's the only one the club
  // would take: the refusal message explains what they need instead.
  function bestFor(win, bId, gives, gets) {
    let best = null;
    for (const give of gives) for (const get of gets) {
      if ((!give.length && !get.length) || (get.length && value(give) > 2.5 * value(get) + 100)) continue;
      if (check(win, win.userId, bId, give, get) || !judge(win, win.userId, bId, give, get).ok) continue;
      const v = forUser(win, bId, give, get).u;
      if (!best || v > best.v) best = { give, get, v };
    }
    return best;
  }
  // The user wants `want` from team bId: what would the club take for it? Nothing (cash), one or two
  // of the user's players, or, after a refusal, what the user offered (`seed`) plus one more player.
  function suggest(win, bId, want, seed = []) {
    const mine = free(win, win.byId[win.userId]).filter(p => !want.includes(p));
    const gives = [[], ...mine.map(p => [p]), ...pairs(likedBy(win, bId, mine).slice(0, 14))];
    if (seed.length) gives.push(seed, ...mine.filter(p => !seed.includes(p)).map(p => seed.concat([p])));
    return bestFor(win, bId, gives, [want]);
  }
  // The user offers `give` to team bId: the best the club would hand back (cash, one or two players).
  function bestReturn(win, bId, give) {
    const theirs = free(win, win.byId[bId]).filter(p => !give.includes(p));
    const helpful = theirs.map(p => ({ p, v: forUser(win, bId, give, [p]).u })).sort((a, b) => b.v - a.v).slice(0, 10).map(x => x.p);
    return bestFor(win, bId, [give], [[], ...theirs.map(p => [p]), ...pairs(helpful)]);
  }
  // Offers the AI clubs bring to the user, topping `have` up to n. Each must help the club and must
  // make the user's XI better (an offer that only adds bench depth isn't worth reading): a straight
  // swap, two of yours for one better player of theirs, or a cash bid for a player outside your XI.
  // One offer per club, each of your players in at most one offer, and never one you've declined.
  function aiOffers(win, n, have = []) {
    const U = win.byId[win.userId];
    win.declined = win.declined || new Set();
    const mine = free(win, U), myXI = xiScore(U.squad);
    const gain = (give, get) => xiScore(U.squad.filter(p => !give.includes(p)).concat(get)) - myXI;
    // earlier offers stay only if they're still legal, still wanted by the club, and still help the
    // user's XI as it is now (a deal the user made since may have filled that hole)
    const out = have.filter(o => o.give.concat(o.get).every(p => !win.moved.has(p.id))
      && !check(win, win.userId, o.from, o.give, o.get) && judge(win, win.userId, o.from, o.give, o.get).ok
      && (o.get.length ? gain(o.give, o.get) >= 1 : gain(o.give, o.get) >= 0));
    const taken = new Set(out.flatMap(o => o.give.map(p => p.id))), busy = new Set(out.map(o => o.from));
    for (const T of shuffle(win.teams.filter(t => t.id !== win.userId && !busy.has(t.id)))) {
      if (out.length >= n) break;
      let best = null;
      const consider = (give, get) => {
        if (give.some(p => taken.has(p.id)) || win.declined.has(offerKey(T.id, give, get))) return;
        const g = gain(give, get);
        if (get.length ? g < 1 : g < 0) return;
        if (check(win, win.userId, T.id, give, get)) return;
        const j = judge(win, win.userId, T.id, give, get); if (!j.ok) return;
        const me = forUser(win, T.id, give, get); if (me.u < 0) return;
        const sc = Math.min(j.u - j.need, me.u) + 6 * g + rand() * 10;
        if (!best || sc > best.sc) best = { sc, give, get };
      };
      // their players who would get into your XI, and the players of yours they like most
      const theirs = free(win, T).map(p => ({ p, g: gain([], [p]) })).filter(x => x.g >= 1).sort((a, b) => b.g - a.g).slice(0, 6).map(x => x.p);
      const liked = theirs.length ? pairs(likedBy(win, T.id, mine).slice(0, 8)) : [];
      for (const tp of theirs) {
        for (const up of mine) consider([up], [tp]);
        for (const two of liked) consider(two, [tp]);
      }
      if (!best && T.purse > 100) for (const up of mine) consider([up], []);
      if (best) { out.push({ from: T.id, give: best.give, get: best.get }); best.give.forEach(p => taken.add(p.id)); }
    }
    return out;
  }
  // The user's scout: across every club, deals they would accept that make the user's XI better
  // without overpaying. It looks both ways:
  //  - buying: each of a club's players who'd get into the user's XI, for the cheapest package the
  //    club would take (cash, or one or two of the user's players: see suggest);
  //  - selling: each of the user's spare players (outside the XI), for the best the club would give back.
  // A deal must lift the XI and mustn't hand over far more market value than it brings in (no 83 for
  // a 73). Ranked by overall value to the user (XI, players' worth and money together); one deal per
  // club player, and none of the user's players in two deals.
  function scout(win, n = 6) {
    const U = win.byId[win.userId], myXI = xiScore(U.squad), inXI = Au.bestXI(U.squad).used, found = [];
    const add = (from, d) => {
      if (!d || !d.get.length) return;
      const gain = xiScore(U.squad.filter(x => !d.give.includes(x)).concat(d.get)) - myXI;
      if (gain < 1 || value(d.give) > 1.5 * value(d.get) + 100) return;
      found.push({ from, give: d.give, get: d.get, gain, v: d.v });
    };
    const spare = free(win, U).filter(p => !inXI.has(p.id));
    for (const T of win.teams) {
      if (T.id === win.userId) continue;
      const targets = free(win, T).map(p => ({ p, g: xiScore(U.squad.concat([p])) - myXI }))
        .filter(x => x.g >= 1).sort((a, b) => b.g - a.g).slice(0, 8);
      for (const { p } of targets) add(T.id, suggest(win, T.id, [p]));
      for (const x of spare) add(T.id, bestReturn(win, T.id, [x]));
    }
    found.sort((a, b) => b.v - a.v);
    const usedMine = new Set(), usedTheirs = new Set(), out = [];
    for (const d of found) {
      if (out.length >= n) break;
      if (d.give.some(p => usedMine.has(p.id)) || d.get.some(p => usedTheirs.has(p.id))) continue;
      out.push(d); d.give.forEach(p => usedMine.add(p.id)); d.get.forEach(p => usedTheirs.add(p.id));
    }
    return out;
  }
  // the user turns an offer down: it goes, and that club won't make the same offer again this window
  function decline(win, k) {
    const o = win.offers[k]; if (!o) return;
    (win.declined = win.declined || new Set()).add(offerKey(o.from, o.give, o.get));
    win.offers.splice(k, 1);
  }
  // trades between the AI franchises, for the news ticker: like-for-like swaps that leave both XIs at least as good
  function aiTrades(win, n) {
    const ai = win.teams.filter(t => t.id !== win.userId);
    for (let k = 0; k < 14 && win.log.length < n; k++) {
      const [A, B] = shuffle(ai.slice()).slice(0, 2);
      let best = null;
      for (const ap of shuffle(free(win, A)).slice(0, 14)) for (const bp of shuffle(free(win, B)).slice(0, 14)) {
        if (Math.abs(ap.ovr - bp.ovr) > 5 || Math.min(ap.ovr, bp.ovr) < 68 || check(win, A.id, B.id, [ap], [bp])) continue;
        const jb = judge(win, A.id, B.id, [ap], [bp]); if (!jb.ok || jb.dxi < 0) continue;
        const ja = judge(win, B.id, A.id, [bp], [ap]); if (!ja.ok || ja.dxi < 0) continue;
        const sc = Math.min(ja.u - ja.need, jb.u - jb.need) + (ap.ovr + bp.ovr) * 0.5;
        if (!best || sc > best.sc) best = { sc, ap, bp };
      }
      if (best) {
        const e = execute(win, A.id, B.id, [best.ap], [best.bp], true);
        win.news.push(e);
      }
    }
  }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  return { open, check, propose, execute, suggest, bestReturn, scout, aiOffers, decline, lendJudge, salary, strength, mv, fixSel, W, judge, consts: { MAX_SQUAD, MIN_SQUAD, MAX_OVS } };
})();

if (typeof module !== 'undefined' && typeof window === 'undefined') module.exports = Trade;
