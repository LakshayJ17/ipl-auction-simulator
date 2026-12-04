'use strict';
/* =====================================================================
   AUCTION ENGINE — AI franchises, bidding wars, new RTM rule
   All money is in LAKHS (100 L = ₹1 Cr)
   ===================================================================== */
const Auction = (() => {
  const _isNode = typeof module !== 'undefined' && typeof window === 'undefined';
  const D = _isNode ? require('./data.js') : { TEAMS, PLAYERS, SETS };
  const G = _isNode ? require('./engine.js').gauss : Engine.gauss;

  const PURSE = 12000, MAX_SQUAD = 25, MIN_SQUAD = 18, MAX_OVS = 8, RTM_CARDS = 6, RTM_CAPPED = 5, RTM_UNCAPPED = 2;
  const K = 0.75; // valuation scale (tuned by headless sims)
  const rand = Math.random;

  const inc = cur => cur < 100 ? 5 : cur < 200 ? 10 : cur < 300 ? 20 : 25;
  function fmt(l) {
    if (l < 0) return '−' + fmt(-l);
    if (l >= 100) return '₹' + (l / 100).toFixed(2).replace(/\.?0+$/, '') + ' Cr';
    return '₹' + l + ' L';
  }
  // round a lakh amount UP onto the legal bid ladder starting from `from`
  // (targets are capped at ₹1000 Cr so a huge typed amount can't spin this loop for minutes)
  function ladder(from, target) {
    let a = from; target = Math.min(target, 100000);
    while (a < target) a += inc(a);
    return a;
  }
  // the highest amount on the ladder from `from` that doesn't go past `target`
  function ladderDown(from, target) {
    let a = from; target = Math.min(target, 100000);
    while (a + inc(a) <= target) a += inc(a);
    return a;
  }

  const S = {
    teams: {}, order: [], lots: [], idx: 0, unsold: [], sales: [], record: null,
    userId: null, speed: 1, hammer: 2200, tm: null, autopilot: false, paused: false, simSet: null, simAll: false, phase: 'main',
    lot: null, hooks: {}, done: false, started: false,
  };
  let wakeFn = null, resumeFn = null;

  /* ---------------- Setup ---------------- */
  // opts (all optional; without them it's the fantasy mega auction: empty squads, everyone in the pool):
  //   teams: { [id]: { squad: [{ p, price, how }], purse, rtm, rtmC, rtmU } }  squads and purses going in
  //                  (rtmC / rtmU count retentions too: at most 5 capped and 2 uncapped in all)
  //   pool:  [players] up for auction        prev: { [playerId]: teamId } last season's team, for RTM
  //   kind:  'mega' | 'mini'                 ovsFeeCap: lakh, the most an overseas player earns in a mini-auction
  //   sets:  [{ code, name, … }] in auction order, setOf: { [playerId]: code }, base: { [playerId]: lakh }
  //          (this auction's sets and base prices; by default the fantasy sets and each player's base)
  function init(userId, hooks, opts = {}) {
    S.userId = userId; S.hooks = hooks || {};
    S.teams = {}; S.order = [];
    for (const t of D.TEAMS) {
      const o = opts.teams && opts.teams[t.id];
      S.teams[t.id] = o
        ? { id: t.id, t, purse: o.purse, squad: o.squad.slice(), rtm: o.rtm || 0, rtmC: o.rtmC || 0, rtmU: o.rtmU || 0, user: t.id === userId }
        : { id: t.id, t, purse: PURSE, squad: [], rtm: RTM_CARDS, rtmC: 0, rtmU: 0, user: t.id === userId };
      S.order.push(t.id);
    }
    S.kind = opts.kind || 'mega'; S.prev = opts.prev || null; S.ovsFeeCap = opts.ovsFeeCap || null;
    S.sets = opts.sets || D.SETS; S.setOf = opts.setOf || null; S.base = opts.base || null;
    S.autopilot = false; S.simAll = false; S.simSet = null; S.skipSet = null; S.skipAll = false; S.lot = null; S.paused = false; S.lots = buildLots(opts.pool); S.idx = 0; S.unsold = []; S.sales = []; S.record = null; S.done = false; S.phase = 'main';
    for (const id of S.order) if (!S.teams[id].user) S.teams[id].mood = makeMood(S.teams[id]);
  }

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function chunk(a, n) { const r = []; for (let i = 0; i < a.length; i += n) r.push(a.slice(i, i + n)); return r; }

  // IPL-style: sets in auction order, players drawn at random inside each set
  function buildLots(pool = D.PLAYERS.filter(p => !p.realOnly)) {
    const lots = [], sets = S.sets || D.SETS, setOf = p => S.setOf ? S.setOf[p.id] : p.set;
    for (const st of sets) shuffle(pool.filter(p => setOf(p) === st.code)).forEach(p => lots.push({ p, set: st.name }));
    return lots;
  }
  // a player's base price in this auction (real auctions have their own; the fantasy one uses the player's)
  const baseOf = p => S.base && S.base[p.id] != null ? S.base[p.id] : p.base;
  // the team a player played for last season (his RTM team); in the fantasy auction, his 2026 team
  const prevOf = p => S.prev ? S.prev[p.id] || null : p.prev;

  /* ---------------- Team helpers ---------------- */
  const ovsCount = T => T.squad.filter(s => s.p.ovs).length;
  // a squad needs a wicketkeeper to name a legal XI, so the 25th slot is kept for one
  const hasWK = T => T.squad.some(s => s.p.role === 'WK');
  const wkSlotOK = (T, p) => p.role === 'WK' || hasWK(T) || T.squad.length < MAX_SQUAD - 1;
  const canHold = (T, p) => T.squad.length < MAX_SQUAD && (!p.ovs || ovsCount(T) < MAX_OVS) && wkSlotOK(T, p);
  // real rule: 6 RTMs (no retentions), at most 5 on capped and 2 on uncapped players
  const canRTM = (T, p) => T.rtm > 0 && (p.unc ? T.rtmU < RTM_UNCAPPED : T.rtmC < RTM_CAPPED);
  const hardCap = T => T.purse - 30 * Math.max(0, MIN_SQUAD - T.squad.length - 1);

  function baseValue(p) {
    const x = Math.max(0, (p.ovr - 58) / 37);
    let v = 25 + K * 1500 * Math.pow(x, 2.0);
    if (!p.ovs) v *= 1.2;
    if (p.brand) v = Math.max(v, p.brand);
    return v;
  }

  const XI_NEED = { WK: 1, BAT: 4, AR: 2, PACE: 3, SPIN: 2 };
  const DEPTH = { WK: 2, BAT: 6, AR: 5, PACE: 7, SPIN: 4 };
  function needMult(T, p) {
    const c = p.cat;
    const same = T.squad.filter(s => s.p.cat === c).map(s => s.p.ovr).sort((a, b) => b - a);
    let m;
    if (same.length < XI_NEED[c]) m = 1.2;
    else if (p.ovr > same[XI_NEED[c] - 1] + 2) m = 1.0;
    else if (same.length < DEPTH[c]) m = 0.6;
    else m = 0.3;
    if (p.ovs) {
      const os = T.squad.filter(s => s.p.ovs).map(s => s.p.ovr).sort((a, b) => b - a);
      if (os.length >= 4 && p.ovr <= os[3]) m *= 0.6;
      if (os.length >= 6) m *= 0.75;
    }
    return m;
  }

  // how much a franchise's persona likes a player (spin-loving CSK, Moneyball RR's uncapped picks…);
  // t is the team from data.js. Used by the auction and by trades.
  function taste(t, p) {
    const pr = t.persona.pref;
    let m = 1;
    if (pr.SPIN && p.spin && (p.role === 'BOWL' || p.role === 'AR')) m *= pr.SPIN;
    if (pr.PACE && p.cat === 'PACE') m *= pr.PACE;
    if (pr.AR && p.role === 'AR') m *= pr.AR;
    if (pr.UNC && p.unc) m *= pr.UNC;
    if (pr.STAR && p.ovr >= 86) m *= pr.STAR;
    if (pr.POW && p.pow >= 90) m *= pr.POW;
    if (pr.IND && !p.ovs) m *= pr.IND;
    if (pr.OVS && p.ovs) m *= pr.OVS;
    if (pr.ANC && p.tags.includes('ANC')) m *= pr.ANC;
    return m;
  }
  function valuation(T, p) {
    if (!canHold(T, p)) return 0;
    let v = baseValue(p) * taste(T.t, p);
    v *= T.t.persona.agg;
    v *= needMult(T, p);
    const size = T.squad.length;
    // money per open slot: teams sitting on cash bid harder, stretched teams ease off
    const perSlot = T.purse / Math.max(1, 22 - size);
    // later in the auction the pool is thinner, so a rupee per slot is worth more
    const progress = S.lots.length ? Math.min(1, S.idx / S.lots.length) : 0;
    // a mini-auction has few places and a lot of money for each, so prices run high
    // (KKR paid ₹25.2 Cr for Cameron Green in the 2026 mini-auction)
    const mini = S.kind === 'mini';
    const ref = (mini ? 160 : 545) * (1 - 0.55 * progress);
    v *= Math.max(0.75, Math.min(mini ? 4 : 2.2, Math.pow(perSlot / ref, 0.65)));
    if (S.phase === 'accel' && size < MIN_SQUAD) v = Math.max(v, baseOf(p) * 1.3);
    // keep enough for the rest of the squad: ~₹1 Cr per empty slot below 18 (₹45 L once 15 are in)
    const left = Math.max(0, MIN_SQUAD - size - 1);
    const reserve = left * (size >= 15 ? 45 : 100);
    v = Math.min(v, softCap(T, p), hardCap(T), Math.max(baseOf(p), T.purse - reserve));
    return Math.floor(v);
  }
  function softCap(T, p) {
    const per = T.purse / Math.max(1, 23 - T.squad.length);
    const softMul = p.ovr >= 88 || p.brand ? 3.9 : p.ovr >= 84 ? 2.8 : p.ovr >= 78 ? 2.0 : 1.5;
    return per * softMul;
  }

  /* ---------------- Timing helpers ---------------- */
  const skipping = () => !S.simAll && !!S.lot && !!S.skipSet && S.skipSet === S.lot.set;
  const isInstant = () => S.simAll || (S.lot && (S.lot.instant || S.simSet === S.lot.set || S.skipSet === S.lot.set));
  // while anything is being simulated the user's franchise is run by its AI manager, within its own purse
  // (except "skip set", where the user simply sits the set out)
  const auto = () => S.autopilot || (!!isInstant() && !skipping());
  // Pause-aware timer. raw = not affected by the auction speed. The current timer is
  // exposed as S.tm so the UI can draw the hammer countdown.
  function wait(ms, keep, raw, kind) {
    if (isInstant()) return Promise.resolve();
    const fast = !keep && S.lot && S.lot.passed && !S.lot.done;
    const dur = ms / (raw ? 1 : S.speed) / (fast ? 7 : 1);
    return new Promise(res => {
      const tm = S.tm = { total: dur, left: dur, t0: 0, running: false, kind: kind || '' };
      let t = null;
      tm.arm = () => { if (tm.running) return; tm.running = true; tm.t0 = Date.now(); t = setTimeout(done, tm.left); };
      tm.hold = () => { if (!tm.running) return; tm.running = false; clearTimeout(t); tm.left = Math.max(0, tm.left - (Date.now() - tm.t0)); };
      function done() { clearTimeout(t); tm.running = false; tm.left = 0; wakeFn = null; if (S.tm === tm) S.tm = null; res(); }
      wakeFn = done;
      if (!S.paused) tm.arm();
    }).then(waitPause);
  }
  function timeLeft() {
    const tm = S.tm; if (!tm) return null;
    return { left: tm.running ? Math.max(0, tm.left - (Date.now() - tm.t0)) : tm.left, total: tm.total, kind: tm.kind };
  }
  // is the human actually able to act on this lot? Then give them proper time.
  function userIn(lot) {
    if (auto() || !lot || lot.passed) return false;
    const U = S.teams[S.userId]; if (!U) return false;
    return lot.bidder === S.userId || userCanBid().ok;
  }
  function waitPause() { if (!S.paused) return; return new Promise(res => { resumeFn = res; }); }
  function wake() { if (wakeFn) wakeFn(); }
  function setPaused(v) { S.paused = v; if (S.tm) { if (v) S.tm.hold(); else S.tm.arm(); } if (!v && resumeFn) { const r = resumeFn; resumeFn = null; r(); } }
  const emit = (name, ...a) => { const h = S.hooks[name]; return h ? h(...a) : undefined; };
  const log = (txt, cls) => emit('onLog', txt, cls || '');

  /* ---------------- Lot ---------------- */
  function nextAmount(lot) { return lot.bidder ? lot.bid + inc(lot.bid) : baseOf(lot.p); }

  function aiCandidates(lot, amt) {
    const out = [];
    for (const id of S.order) {
      const T = S.teams[id];
      if ((T.user && !auto()) || id === lot.bidder) continue;
      if (!canHold(T, lot.p) || amt > hardCap(T)) continue;
      if (lot.late && lot.late.id === id && amt < lot.late.after) continue;
      if (S.phase === 'accel' && T.squad.length >= MIN_SQUAD && poolLeft() <= shortfall() + 4) continue;
      if ((lot.vals[id] || 0) >= amt) out.push(T);
    }
    return out;
  }

  function placeBid(lot, teamId, amount, jump) {
    const prev = lot.bidder;
    lot.bid = amount; lot.bidder = teamId; lot.going = 0; lot.nbids++;
    if (!lot.inFight.has(teamId)) { lot.inFight.add(teamId); lot.newEntrant = true; } else lot.newEntrant = false;
    lot.history.push({ team: teamId, amount });
    // bidding war detection
    const h = lot.history;
    let war = false;
    if (h.length >= 6) {
      const last = h.slice(-6).map(x => x.team);
      const uniq = new Set(last);
      war = uniq.size === 2;
    }
    const name = S.teams[teamId].t.short;
    if (!isInstant()) {
      let txt;
      if (jump) txt = `💥 JUMP BID! ${name} slams the paddle — ${fmt(amount)}!`;
      else if (lot.nbids === 1) txt = `${name} opens the bidding at ${fmt(amount)}.`;
      else if (lot.newEntrant && lot.nbids > 2) txt = `🆕 A fresh paddle! ${name} enters at ${fmt(amount)}!`;
      else txt = `${fmt(amount)} — ${name}${prev ? '' : ''}`;
      log(txt, jump ? 'jump' : 'bid', teamId);
      if (war && !lot.warAnnounced) {
        lot.warAnnounced = true;
        const [a, b] = Array.from(new Set(h.slice(-6).map(x => x.team)));
        log(`🔥 BIDDING WAR! ${S.teams[a].t.short} vs ${S.teams[b].t.short}!`, 'war');
      }
      if (S.record && amount > S.record.price && !lot.recordAnnounced && amount >= 1500) {
        lot.recordAnnounced = true; log(`📈 That's above the auction record of ${fmt(S.record.price)}!`, 'war');
      }
      if (amount >= 2700 && !lot.allTimeAnnounced) { lot.allTimeAnnounced = true; log('🚨 IPL HISTORY! Beyond Rishabh Pant\'s ₹27 Cr all-time record!', 'war'); }
    }
    emit('onBid', lot, teamId, amount);
  }

  function checkDropouts(lot) {
    if (isInstant()) return;
    const amt = nextAmount(lot);
    for (const id of Array.from(lot.inFight)) {
      if (id === lot.bidder || S.teams[id].user) continue;
      if ((lot.vals[id] || 0) < amt && !lot.dropped.has(id)) {
        lot.dropped.add(id);
        log(`${S.teams[id].t.short} drop out.`, 'drop');
      }
    }
  }

  // Every franchise decides for itself whether to chase this player:
  // player quality, how badly they need the role, purse per open slot, overseas room and style.
  function pickInterest(lot) {
    const p = lot.p;
    lot.trueVals = { ...lot.vals };
    const q = Math.max(0, Math.min(1, (p.ovr - 62) / 32));
    const chosen = new Set(), passive = [];
    for (const id of Object.keys(lot.vals)) {
      const T = S.teams[id], v = lot.vals[id];
      if (v < baseOf(p)) continue;
      if (S.phase === 'accel' && T.squad.length < MIN_SQUAD) { chosen.add(id); continue; }
      if (T.user) { chosen.add(id); continue; } // the user's manager already decided in managerValue()
      const need = needMult(T, p);
      const slots = Math.max(1, 22 - T.squad.length);
      const purseF = Math.max(0.1, Math.min(1.15, (T.purse / slots) / Math.max(baseOf(p), 60) / 1.6));
      const keen = Math.min(1.6, v / baseOf(p)) / 1.6;
      let pr = (0.05 + 0.42 * Math.pow(q, 1.5) + 0.18 * keen) * Math.min(1.15, need) * purseF * T.t.persona.agg;
      pr = Math.max(0, Math.min(0.62, pr + (rand() - 0.5) * 0.12));
      if (lot.quiet) pr *= 0.3; // a quiet room: most clubs sit on their hands
      if (rand() < pr) chosen.add(id); else passive.push(id);
    }
    lot.late = null;
    if (passive.length && rand() < 0.24) {
      const id = passive[Math.floor(rand() * passive.length)];
      lot.late = { id, after: Math.max(baseOf(p), Math.floor(lot.vals[id] * (0.45 + 0.35 * rand()))) };
    }
    for (const id of Object.keys(lot.vals)) if (!chosen.has(id) && !(lot.late && lot.late.id === id)) lot.vals[id] = 0;
  }

  // players still obtainable after this lot, and how many signings teams below 18 still need
  const poolLeft = () => (S.lots.length - S.idx) + S.unsold.length;
  const shortfall = () => S.order.reduce((n, id) => n + Math.max(0, MIN_SQUAD - S.teams[id].squad.length), 0);
  function aiValue(T, p) {
    if (T.user) return Math.floor(managerValue(T, p) * Math.exp(G() * 0.06));
    const m = T.mood || {}, target = m.targets && m.targets[p.id];
    let v = valuation(T, p) * Math.exp(G() * 0.24);
    // this auction's mood (see makeMood), how hot the room is for this lot, and any panic after losing out
    v *= (m.agg || 1) * (p.cat === m.fav ? m.favMult : 1) * (1 + ((m.hunger || {})[p.cat] || 0));
    if (S.lot && S.lot.p === p) v *= (S.lot.heat || 1) * (S.lot.quiet ? 0.45 + rand() * 0.3 : 1);
    if (target) v *= target;
    if (p.ovr >= 86 && rand() < 0.18) v *= 1.35; // someone falls in love
    if (prevOf(p) === T.id) v *= 1.05; // familiarity
    // the mood moves a club's ceiling too: a bold club will go higher than usual for a star, a cautious one won't
    return Math.floor(Math.min(v, softCap(T, p) * (target ? 1.5 : 1.15) * (m.agg || 1), hardCap(T)));
  }
  // Each AI club walks into an auction in its own mood: a bit more or less aggressive than usual, a role
  // it's keen on this time, and two to four players it badly wants (drawn from the 60 it values most,
  // likelier the more it values them). Drawn fresh for every auction, so a club can splurge one year
  // and hold back the next. Kept in the auction state, so a saved game keeps it.
  function makeMood(T) {
    const cats = ['WK', 'BAT', 'AR', 'PACE', 'SPIN'];
    // agg is centred a little below 1, so the targets, panic buys and keen roles add variety rather than inflation
    const mood = { agg: Math.exp(G() * 0.15 - 0.09), fav: cats[Math.floor(rand() * cats.length)], favMult: 1.08 + rand() * 0.17, targets: {}, hunger: {} };
    const cands = S.lots.map(e => e.p).filter(p => canHold(T, p))
      .map(p => ({ p, w: baseValue(p) * taste(T.t, p) * needMult(T, p) })).sort((x, y) => y.w - x.w).slice(0, 60);
    for (let k = 2 + Math.floor(rand() * 3); k > 0 && cands.length; k--) {
      let r = rand() * cands.reduce((s, c) => s + c.w, 0), i = 0;
      while (i < cands.length - 1 && (r -= cands[i].w) > 0) i++;
      mood.targets[cands[i].p.id] = Math.round((1.15 + rand() * 0.25) * 100) / 100;
      cands.splice(i, 1);
    }
    return mood;
  }
  // after a lot: clubs that fought hard for the player and lost him want the next one in that role
  // more (panic buys), up to +30%; the club that got him calms down in that role
  function afterLot(lot, winnerId) {
    for (const id of lot.inFight) {
      const T = S.teams[id];
      if (!T.mood || id === winnerId || (lot.trueVals[id] || 0) < lot.bid * 0.9) continue;
      T.mood.hunger[lot.p.cat] = Math.min(0.3, (T.mood.hunger[lot.p.cat] || 0) + 0.08);
    }
    const W = winnerId && S.teams[winnerId];
    if (W && W.mood) W.mood.hunger[lot.p.cat] = 0;
  }

  /* ---------- the user's AI manager: builds a squad the way a person would ----------
     It keeps a target XI (+ impact) in mind: 1 WK, 4 batters, 2 all-rounders, 3 pacers, 2 spinners,
     max 4 overseas - the same shape the team selector uses. Every player is judged by how much he
     improves that XI; the purse is spread over the XI places still open, a small reserve buys a cheap
     bench, and nothing is spent on players who would just sit out. */
  const XI_SLOTS = { WK: 1, BAT: 4, AR: 2, PACE: 3, SPIN: 2 };
  const EMPTY_SLOT = 55; // price reference: an unfilled XI place ~ a replacement-level player
  // what a player is worth in each XI slot (same rules as the team selector)
  function slotVals(p) {
    if (p.role === 'WK') return [['WK', p.batR + 4], ['BAT', p.batR]];
    if (p.role === 'BAT') return [['BAT', p.batR]];
    if (p.role === 'AR') {
      const r = [['AR', p.ovr]];
      if (p.batR >= 70) r.push(['BAT', p.batR - 2]);
      if (p.bowl >= 60) r.push([p.spin ? 'SPIN' : 'PACE', p.bowlR - 2]);
      return r;
    }
    return [[p.spin ? 'SPIN' : 'PACE', p.bowlR]];
  }
  // Look ahead (the auction order is public): for each XI slot, what could we still realistically land later?
  // With nine rivals bidding, assume about the 5th-best remaining option for the first open place, worse for the next ones.
  // `first` is the rank of the option assumed for the first open place (a team with little money can't
  // wait for the 5th-best: it'll be priced out). Also returns, per role, a cheap replacement: about the
  // 10th-best option left, no better than REPL. Late in the auction that drops, so open places get filled.
  let lookCache = null;
  function lookahead(T, first = 4) {
    const key = S.idx + ':' + T.squad.length + ':' + first;
    if (lookCache && lookCache.key === key) return lookCache;
    const rest = S.lots.slice(S.idx).map(e => e.p).concat(S.unsold).filter(p => canHold(T, p));
    const by = { WK: [], BAT: [], AR: [], PACE: [], SPIN: [] };
    for (const p of rest) for (const [s, v] of slotVals(p)) by[s].push(v);
    const v = {}, repl = {};
    for (const s of Object.keys(by)) {
      const arr = by[s].sort((x, y) => y - x);
      v[s] = j => Math.max(EMPTY_SLOT, (arr[Math.min(arr.length - 1, first + 3 * j)] || EMPTY_SLOT) - 1);
      const r = Math.max(EMPTY_SLOT, Math.min(REPL, arr[Math.min(arr.length - 1, 9)] || EMPTY_SLOT));
      repl[s] = () => r;
    }
    lookCache = { key, v, repl };
    return lookCache;
  }
  function bestXI(players, fallback) {
    const c = [];
    for (const p of players) for (const [s, v] of slotVals(p)) c.push([p, s, v]);
    c.sort((x, y) => y[2] - x[2]);
    const left = { ...XI_SLOTS }, used = new Set(); let ovs = 0, sum = 0, n = 0;
    for (const [p, s, v] of c) {
      if (n >= 12) break;
      if (used.has(p.id) || left[s] <= 0 || (p.ovs && ovs >= 4)) continue;
      used.add(p.id); left[s]--; sum += v; n++; if (p.ovs) ovs++;
    }
    let empty = 0;
    for (const s of Object.keys(left)) for (let j = 0; j < left[s]; j++) empty += fallback ? fallback[s](j) : EMPTY_SLOT;
    return { score: sum + empty, filled: n, left, used };
  }
  const BENCH = { WK: 2, BAT: 5, AR: 4, PACE: 5, SPIN: 3 }; // sensible cover for injuries
  // A player is priced by what he adds to the XI over a cheap replacement: at most a ~68-rated
  // player who can still be had for about ₹60 L later in the auction (see lookahead).
  const REPL = 68, CHEAP = 60;
  function managerValue(T, p) {
    if (!canHold(T, p)) return 0;
    const sq = T.squad.map(s => s.p), size = sq.length, now = bestXI(sq), withP = bestXI(sq.concat([p]));
    const openXI = 12 - now.filled, fills = withP.filled > now.filled;
    const progress = S.lots.length ? Math.min(1, S.idx / S.lots.length) : 1;
    // Money: every open XI place and every bench place up to 18 can still be filled cheaply, and is
    // kept for. The rest is free to buy quality.
    const benchToBuy = Math.max(0, MIN_SQUAD - size - openXI);
    const free = T.purse - openXI * CHEAP - benchToBuy * 30;
    const perOpen = free / Math.max(1, openXI);
    const look = lookahead(T, perOpen >= 800 ? 4 : perOpen >= 400 ? 7 : 10);
    // what he adds over filling that place cheaply (an upgrade in a covered role adds only his edge)
    const surplus = bestXI(sq.concat([p]), look.repl).score - bestXI(sq, look.repl).score;
    // better than what the rest of the auction is likely to offer (that we could afford)? or wait
    const worthIt = bestXI(sq.concat([p]), look.v).score - bestXI(sq, look.v).score;
    // So many lakh per XI point: the free money spread over the improvement still realistically on
    // offer, i.e. for each open place, the option we could expect to land over a cheap replacement
    // (plus a little for upgrades). A thin pool or a big purse means more per point.
    let onOffer = 8;
    for (const s of Object.keys(now.left)) for (let j = 0; j < now.left[s]; j++) onOffer += Math.max(3, look.v[s](j) - look.repl[s]());
    const perPoint = Math.max(15, Math.min(200, free / onOffer));
    // money left at the end is wasted, so later on more per point
    const late = progress > 0.4 ? 1 + (progress - 0.4) * 2 : 1;
    if (surplus >= 1 && worthIt >= 1 && (openXI > 0 || size < 23)) {
      let v = surplus * perPoint * late;
      // the free money can all go on one player who fills a hole (the other places are filled
      // cheaply): that's how one good player beats three small ones. An upgrade only gets its share.
      v = Math.min(v, fills ? free + CHEAP : free * 0.5);
      return Math.max(0, Math.min(v, hardCap(T)));
    }
    // not an XI player: cheap cover for thin roles, and only as big a squad as the purse allows
    const same = sq.filter(x => x.cat === p.cat).length;
    const mustFill = size < MIN_SQUAD && progress > 0.85; // late on, reach 18 with real buys rather than top-ups
    const target = Math.min(22, MIN_SQUAD + Math.floor(Math.max(0, free) / 250)); // a bench place per ₹2.5 Cr to spare
    const ovsBench = p.ovs && sq.filter(x => x.ovs).length >= 5; // a 6th overseas player would hardly ever play
    if (size >= target || same >= BENCH[p.cat] || ovsBench) return mustFill && !ovsBench ? baseOf(p) : 0;
    if (openXI > 0 && (progress < 0.7 || size + openXI >= MIN_SQUAD)) return 0; // the XI comes first
    const perBench = Math.max(0, free) / Math.max(1, target - size);
    const useful = p.ovr >= 72 ? Math.min(baseValue(p) * 1.1, perBench) : baseOf(p);
    return Math.max(0, Math.min(hardCap(T), Math.max(0, free), Math.max(baseOf(p), useful)));
  }
  // a sim started in the middle of a lot: the user's AI manager gets a say on this player too
  function joinUser() {
    const lot = S.lot, U = S.teams[S.userId];
    if (!lot || lot.closed || lot.passed || !U || lot.vals[U.id] !== undefined) return;
    lot.vals[U.id] = aiValue(U, lot.p);
    if (lot.trueVals) lot.trueVals[U.id] = lot.vals[U.id];
  }
  async function runLot(entry) {
    const p = entry.p;
    const lot = {
      p, set: entry.set, bid: 0, bidder: null, going: 0, history: [], inFight: new Set(), dropped: new Set(),
      vals: {}, nbids: 0, instant: false, done: false,
      heat: Math.exp(G() * 0.2), // how hot the room is for this player: bargains some lots, bidding wars others
      // Now and then the room goes quiet for a big name (doubts over form or fitness, clubs saving their
      // purse for later): fewer clubs bid and those who do value him lower, so a star can go for a steal
      quiet: p.ovr >= 80 && rand() < 0.12,
    };
    S.lot = lot;
    for (const id of S.order) {
      const T = S.teams[id];
      if (T.user && !auto()) continue;
      lot.vals[id] = aiValue(T, p);
    }
    pickInterest(lot);
    emit('onLot', lot);
    if (lot.quiet && !isInstant()) log(`🤫 The room has gone quiet for ${p.name}. Doubts over form and fitness?`, 'announce');
    if (!isInstant()) log(`🎙️ Next up: ${p.name} (${p.role}) — base ${fmt(baseOf(p))}`, 'announce');
    if (userIn(lot)) await wait(Math.max(1500 / S.speed, S.hammer * 0.8), false, true, 'intro');
    else await wait(1500);

    while (true) {
      const amt = nextAmount(lot);
      const cands = aiCandidates(lot, amt);
      let acted = false;
      if (cands.length) {
        const best = Math.max(...cands.map(T => lot.vals[T.id]));
        const margin = (best - amt) / best;
        let hes = 0;
        if (!isInstant()) hes = lot.going === 0 ? (margin < 0.12 ? 0.45 : 0.07) : lot.going === 1 ? (margin < 0.12 ? 0.3 : 0.04) : 0.12;
        if (rand() >= hes) {
          const w = cands.map(T => ((lot.vals[T.id] - amt) / lot.vals[T.id] + 0.15) * T.t.persona.agg);
          let r = rand() * w.reduce((a, b) => a + b, 0), chosen = cands[0];
          for (let i = 0; i < cands.length; i++) { if ((r -= w[i]) < 0) { chosen = cands[i]; break; } }
          let bidAmt = amt, jump = false;
          const myV = lot.vals[chosen.id];
          if (lot.bidder && amt >= 100 && myV > amt * 1.5 && rand() < 0.13) {
            const tgt = Math.min(myV * 0.8, hardCap(chosen));
            const j = ladder(amt, amt + (tgt - amt) * 0.5);
            if (j > amt + inc(amt) * 2 && j <= tgt) { bidAmt = j; jump = true; }
          }
          placeBid(lot, chosen.id, bidAmt, jump);
          acted = true;
          checkDropouts(lot);
        }
      }
      if (!acted) {
        if (lot.going >= 3) break;
        lot.going++;
        if (!isInstant()) {
          const call = ['Going once…', 'Going twice…', 'Going thrice…'][lot.going - 1];
          if (lot.bidder) log(`🔨 ${call} ${fmt(lot.bid)} to ${S.teams[lot.bidder].t.short}`, 'going');
          else log(lot.going === 1 ? `🔨 ${fmt(baseOf(p))}… any takers?` : `🔨 ${call}`, 'going');
        }
        emit('onGoing', lot);
      }
      const r = rand();
      if (acted) await wait(650 + r * 700, false, false, 'ai');
      else if (userIn(lot)) await wait(lot.bidder ? S.hammer : S.hammer * 0.6, false, true, 'hammer');
      else await wait(900, false, false, 'hammer');
    }
    lot.closed = true;
    emit('onGoing', lot);

    if (!lot.bidder) {
      lot.done = true;
      S.unsold.push(p); afterLot(lot, null);
      if (!isInstant()) log(`❌ UNSOLD — ${p.name} finds no buyer.`, 'unsold');
      emit('onUnsold', lot);
      await wait(Math.max(1200 / S.speed, lot.passed ? 600 : 1100), true, true, 'result');
      return;
    }
    let winner = S.teams[lot.bidder], price = lot.bid, viaRTM = false;
    // ---------- RTM phase ----------
    const H = prevOf(p) && S.teams[prevOf(p)];
    if (H && H.id !== winner.id && canRTM(H, p) && canHold(H, p) && price <= hardCap(H)) {
      let use;
      const hUser = H.user && !auto(), wUser = winner.user && !auto();
      const hv = hUser ? 0 : (lot.trueVals[H.id] || 0) * H.t.persona.rtm;
      if (hUser) {
        use = S.skipAll ? false : await emit('askRTM', { p, price, winner: winner.id, cards: H.rtm });
      } else {
        use = hv * 0.85 >= price && p.ovr >= (p.unc ? 70 : 77); // RTMs are for core players only
        // price-push bluff: force the user to pay more
        if (!use && wUser && price <= hv * 1.3 && rand() < 0.15) use = true;
      }
      if (use) {
        log(`🃏 RTM! ${H.t.short} raise the Right-To-Match card for ${p.name}!`, 'rtm');
        emit('onRTM', lot, H.id);
        await wait(1400);
        // final raise by the highest bidder
        let newPrice = price;
        if (wUser && S.skipAll) newPrice = price;
        else if (wUser) {
          newPrice = await emit('askFinalRaise', { p, price, holder: H.id, max: hardCap(winner) });
          newPrice = Math.max(price, Math.min(newPrice || price, hardCap(winner)));
        } else {
          const wv = lot.vals[winner.id] || 0;
          if (wv > price + inc(price)) {
            const tgt = price + (wv - price) * (0.45 + 0.55 * rand());
            newPrice = Math.min(ladder(price, tgt), hardCap(winner));
          }
        }
        if (newPrice > price) {
          log(`⬆️ ${winner.t.short} make one FINAL raise: ${fmt(newPrice)}!`, 'rtm');
          await wait(1300);
          let match;
          if (hUser) match = newPrice <= hardCap(H) && await emit('askRTMMatch', { p, price: newPrice, winner: winner.id });
          else match = hv >= newPrice && newPrice <= hardCap(H);
          if (match) { winner = H; viaRTM = true; price = newPrice; log(`✅ ${H.t.short} MATCH at ${fmt(newPrice)}!`, 'rtm'); }
          else { price = newPrice; log(`🙅 ${H.t.short} decline to match. ${winner.t.short} pay ${fmt(newPrice)}.`, 'rtm'); }
        } else {
          log(`${winner.t.short} don't raise — ${H.t.short} get ${p.name} at ${fmt(price)}.`, 'rtm');
          winner = H; viaRTM = true;
        }
        if (viaRTM) { H.rtm--; if (p.unc) H.rtmU++; else H.rtmC++; }
        await wait(700);
      }
    }
    finalize(winner, p, price, viaRTM ? 'rtm' : 'bid', lot.set);
    lot.done = true; afterLot(lot, winner.id);
    const rec = !S.record || price > S.record.price;
    if (rec) S.record = { price, name: p.name, team: winner.id };
    // a genuine bargain: a big name for well under his market value (about 2–4 an auction)
    const steal = p.ovr >= 82 && price <= 0.65 * baseValue(p);
    if (!isInstant() || winner.user) log(`🔨 SOLD! ${p.name} to ${winner.t.short} for ${fmt(price)}${viaRTM ? ' (RTM)' : ''}${steal ? ' 💎 What a steal!' : ''}`, 'sold');
    emit('onSold', { lot, p, team: winner.id, price, rtm: viaRTM, record: rec && price >= 1000, steal });
    await wait(Math.max(1700 / S.speed, lot.passed ? 800 : 1500), true, true, 'result');
  }

  // In a mini-auction an overseas player earns at most ovsFeeCap; the club still pays the full bid
  // from its purse and the excess goes to the BCCI (2025–27 cycle rule). His salary is the capped fee.
  function finalize(T, p, price, how, set) {
    T.purse -= price;
    const salary = S.ovsFeeCap && p.ovs && price > S.ovsFeeCap ? S.ovsFeeCap : price;
    T.squad.push({ p, price: salary, how, ...(salary < price ? { paid: price } : {}) });
    S.sales.push({ p, team: T.id, price, how, set, ...(salary < price ? { salary } : {}) });
  }

  /* ---------------- Main loop ---------------- */
  async function run() {
    S.started = true;
    let curSet = null;
    // a restored auction may already be in the accelerated round (see restore)
    while (S.phase === 'main' && S.idx < S.lots.length) {
      const e = S.lots[S.idx];
      if (e.set !== curSet) {
        curSet = e.set;
        const remainingInSet = S.lots.slice(S.idx).filter(x => x.set === curSet).length;
        emit('onSet', curSet, remainingInSet);
        if (!isInstant() && !S.simAll) await wait(1200);
      }
      S.idx++;
      // skip players that cannot be bought by anyone (should not happen)
      await runLot(e);
      emit('onUpdate');
      if (isInstant()) await new Promise(r => setTimeout(r, S.skipAll ? 0 : S.simDelay || 0));
    }
    // Accelerated round for unsold
    if (S.phase === 'main' && S.unsold.length) {
      S.phase = 'accel';
      const again = S.unsold.splice(0).sort((a, b) => b.ovr - a.ovr);
      S.lots.push(...again.map(p => ({ p, set: 'Accelerated Round' }))); // queued before the pause, so a save made during it keeps them
      emit('onSet', 'Accelerated Round', again.length);
      if (!S.simAll) await wait(1500);
    } else if (S.phase === 'accel') emit('onSet', 'Accelerated Round', S.lots.length - S.idx);
    if (S.phase === 'accel') {
      const needAny = () => S.order.some(id => S.teams[id].squad.length < MAX_SQUAD);
      while (S.idx < S.lots.length && needAny()) {
        const e = S.lots[S.idx++];
        await runLot(e);
        emit('onUpdate');
        if (isInstant()) await new Promise(r => setTimeout(r, S.skipAll ? 0 : S.simDelay || 0));
      }
    }
    // Auto-fill teams below minimum
    S.phase = 'fill';
    const pool = () => S.unsold.slice().sort((a, b) => b.ovr - a.ovr);
    for (const id of S.order) {
      const T = S.teams[id];
      // up to 18 players, and always at least one wicketkeeper
      while (T.squad.length < MIN_SQUAD || (!hasWK(T) && T.squad.length < MAX_SQUAD)) {
        const left = Math.max(1, MIN_SQUAD - T.squad.length);
        const budget = T.purse - 30 * (left - 1);
        const cands = pool().filter(p => canHold(T, p) && (hasWK(T) || p.role === 'WK'));
        if (!cands.length) break;
        // best affordable player; otherwise the cheapest available at whatever the purse allows
        // best player at base price that still leaves ₹30 L for every other empty slot;
        // if the purse can't cover any base price, the cheapest player joins for whatever is left
        const fitScore = p => p.ovr + (needMult(T, p) >= 1 ? 5 : 0);
        cands.sort((x, y) => fitScore(y) - fitScore(x));
        let p = cands.find(p => baseOf(p) <= budget), price;
        if (p) price = baseOf(p);
        else { p = cands.slice().sort((a, b) => baseOf(a) - baseOf(b) || b.ovr - a.ovr)[0]; price = Math.max(0, Math.min(baseOf(p), Math.floor(T.purse / left))); }
        S.unsold.splice(S.unsold.indexOf(p), 1);
        finalize(T, p, price, 'fill', 'Squad top-up');
        log(`📋 ${T.t.short} complete their squad: ${p.name} for ${fmt(price)}${price < baseOf(p) ? ' (purse exhausted)' : ''}`, 'fill');
      }
    }
    S.done = true;
    emit('onDone');
  }

  /* ---------------- User actions ---------------- */
  function userCanBid() {
    const lot = S.lot; if (!lot || lot.done || lot.closed) return { ok: false, why: 'Hammer is down' };
    const U = S.teams[S.userId];
    if (lot.bidder === S.userId) return { ok: false, why: 'You are the highest bidder' };
    if (lot.passed) return { ok: false, why: 'You passed on this player' };
    if (U.squad.length >= MAX_SQUAD) return { ok: false, why: 'Squad full (25)' };
    if (lot.p.ovs && ovsCount(U) >= MAX_OVS) return { ok: false, why: 'Overseas quota full (8)' };
    if (!wkSlotOK(U, lot.p)) return { ok: false, why: 'Your last slot is kept for a wicketkeeper' };
    const amt = nextAmount(lot);
    if (amt > hardCap(U)) return { ok: false, why: 'Not enough purse' };
    return { ok: true, amt };
  }
  function userBid(extraSteps = 0) {
    const c = userCanBid(); if (!c.ok) return false;
    let amt = c.amt;
    for (let i = 0; i < extraSteps; i++) amt += inc(amt);
    amt = Math.min(amt, hardCap(S.teams[S.userId]));
    if (amt < c.amt) return false;
    placeBid(S.lot, S.userId, amt, extraSteps > 0);
    checkDropouts(S.lot);
    wake();
    return true;
  }
  // bid straight to a chosen amount (snapped onto the legal ladder)
  // `down`: snap to the ladder step at or below the target (custom bids never cost more than typed)
  function userBidTo(target, down) {
    const c = userCanBid(); if (!c.ok) return false;
    const cap = hardCap(S.teams[S.userId]);
    if (!(target <= cap)) return false; // over the max (or not a number): rejected before walking the ladder
    const amt = Math.max(c.amt, down ? ladderDown(c.amt, target) : ladder(c.amt, target));
    if (amt > cap) return false;
    placeBid(S.lot, S.userId, amt, amt > c.amt);
    checkDropouts(S.lot);
    wake();
    return true;
  }
  function passLot() {
    const lot = S.lot; if (!lot || lot.done) return;
    if (!lot.passed) { lot.passed = true; log(lot.bidder === S.userId ? '⏩ You skip ahead…' : `✋ ${S.teams[S.userId].t.short} pass on ${lot.p.name}.`, 'drop'); }
    wake();
  }
  function simLot() { if (S.lot) { S.lot.instant = true; joinUser(); wake(); } }
  function simSetNow() { if (S.lot) { S.simSet = S.lot.set; joinUser(); wake(); } }
  function simAllNow() { S.simAll = true; joinUser(); wake(); }
  function skipSetNow() { if (S.lot) { S.skipSet = S.lot.set; if (S.lot.bidder !== S.userId) S.lot.passed = true; wake(); } }
  // "Skip to matches": the rest of the auction runs instantly and the user's AI manager keeps buying
  // with whatever purse is left, so the XI is built from real buys, not end-of-auction leftovers
  function finishNow() {
    S.skipAll = true; S.simAll = true; S.autopilot = true;
    if (S.paused) setPaused(false);
    joinUser();
    wake();
  }
  function stopSim() { if (S.skipAll) return; S.simSet = null; S.skipSet = null; S.simAll = false; S.autopilot = false; }

  /* ---------------- Save / restore ---------------- */
  // Teams only change when a lot ends, so a lot still under the hammer is saved as
  // not yet started and is auctioned again from its base price after a restore.
  function snapshot() {
    const s = { ...S, hooks: null, tm: null, lot: null };
    if (S.lot && !S.lot.done) s.idx = S.idx - 1;
    return s;
  }
  // Puts a saved auction back. An unfinished one comes back paused with every
  // sim mode off, and continues when run() is called.
  function restore(saved, hooks) {
    Object.assign(S, saved, { hooks: hooks || {}, tm: null, lot: null, paused: !saved.done,
      autopilot: false, simAll: false, simSet: null, skipSet: null, skipAll: false });
    wakeFn = null; resumeFn = null; lookCache = null;
  }

  return {
    S, init, run, snapshot, restore, prevOf, buildLots, baseOf, userBid, userBidTo, userCanBid, passLot, simLot, simSetNow, simAllNow, skipSetNow, finishNow, stopSim, setPaused,
    fmt, inc, ladder, ladderDown, hardCap, canRTM, ovsCount, valuation, canHold, wake, baseValue, taste, bestXI, slotVals,
    setSimDelay: v => { S.simDelay = v; },
    setSpeed: v => { S.speed = v; }, setHammer: v => { S.hammer = v; }, timeLeft, consts: { PURSE, MAX_SQUAD, MIN_SQUAD, MAX_OVS, RTM_CARDS },
  };
})();

if (typeof module !== 'undefined' && typeof window === 'undefined') module.exports = Auction;
