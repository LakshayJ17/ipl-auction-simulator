'use strict';
/* =====================================================================
   UI CONTROLLER
   ===================================================================== */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const TBY = Object.fromEntries(TEAMS.map(t => [t.id, t]));
const fmt = Auction.fmt;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HAMMER_PACES = [[3500, 'Slow'], [2200, 'Normal'], [1200, 'Quick']];
const G = { hammer: 2200, userId: null, speed: 1, teams: null, season: null, forecast: null, screen: 'home', auctionDone: false, year: 2027, tradeHistory: [], mode: 'real' };

/* ---------------- small helpers ---------------- */
function chip(id, cls = '') { const t = TBY[id]; if (!t) return ''; return `<span class="chip ${cls}" style="background:${t.color};color:${t.fg}">${t.short}</span>`; }
const flag = p => (COUNTRY[p.c] || {}).flag || '';
const ovrClass = o => o >= 88 ? 't1' : o >= 80 ? 't2' : o >= 72 ? 't3' : 't4';
const roleLabel = p => ({ BAT: 'Batter', WK: 'Wicketkeeper', AR: 'All-rounder', BOWL: 'Bowler' }[p.role]);
const roleShort = p => p.role === 'BOWL' ? (p.spin ? 'SPIN' : 'PACE') : p.role;
const CAT_LABEL = { WK: 'Keepers', BAT: 'Batters', AR: 'All-rnd', PACE: 'Pace', SPIN: 'Spin' };
function shade(hex, f = -0.45) {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  r = Math.round(r * (1 + f)); g = Math.round(g * (1 + f)); b = Math.round(b * (1 + f));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}
function toast(msg, ms = 2600) {
  const d = document.createElement('div'); d.innerHTML = msg; $('#toast').appendChild(d);
  setTimeout(() => d.remove(), ms);
}
let modalLocked = false;
function modal(html, opts = {}) {
  const m = $('#modal');
  m.innerHTML = `<div class="box ${opts.wide ? 'wide' : ''}" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
  m.classList.remove('hidden');
  modalLocked = !!opts.locked;
  // the page behind can't be focused, tabbed to or pressed while a window is open
  // (otherwise Enter/Tab could re-press buttons behind a locked RTM prompt and freeze the auction)
  setBehind(true);
  if (!m.contains(document.activeElement)) m.firstElementChild.focus({ preventScroll: true });
  return m;
}
function setBehind(off) { for (const id of ['screen', 'topbar']) { const el = document.getElementById(id); if (el) el.inert = off; } }
function closeModal() { const m = $('#modal'); m.classList.add('hidden'); m.innerHTML = ''; modalLocked = false; setBehind(false); if (G.onModalClose) { const f = G.onModalClose; G.onModalClose = null; f(); } }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' && !modalLocked) closeModal(); });
const modalOpen = () => !$('#modal').classList.contains('hidden');
const oversStr = Engine.oversStr;

function bar(label, v, color) {
  return `<div class="bar"><span>${label}</span><div class="tr"><div class="fl" style="width:${v}%;background:${color}"></div></div><b>${v}</b></div>`;
}
function tagsHTML(p) {
  return p.tags.map(t => TAG_INFO[t] ? `<span class="tag ${t === 'UNC' ? 'unc' : ''}" title="${esc(TAG_INFO[t][1])}">${TAG_INFO[t][0]}</span>` : '').join('');
}
function pl(p) { return `<span class="plink" data-pl="${p.id}">${esc(p.name)}</span>`; }
document.addEventListener('click', e => {
  if (e.target.closest('[data-close]')) { closeModal(); return; }
  const el = e.target.closest('[data-pl]');
  if (el && !modalLocked) { e.preventDefault(); showPlayer(+el.dataset.pl); }
});
function setTop(html) {
  $('#topinfo').innerHTML = html;
  const away = G.screen !== 'home';
  $('#homeBtn').classList.toggle('hidden', !away);
  // the browser's / phone's back button takes you home too, instead of off the site
  if (away && !(history.state && history.state.game)) try { history.pushState({ game: 1 }, ''); } catch (e) { }
}
// Home: save, then reload the page onto the home screen. A reload also stops every running timer
// (the auction, a live match), so nothing keeps playing in the background.
let leaving = false; // set on the way home, so the save-on-leave during the reload can't bring back a game ← Back dropped
function goHome(fresh) {
  if (fresh) Save.clear(G.mode); else saveNow();
  leaving = true; clearTimeout(saveTimer);
  try { sessionStorage.setItem('ipl-home', JSON.stringify({ mode: G.mode, team: G.userId })); } catch (e) { }
  location.reload();
}
$('#homeBtn').onclick = () => goHome();
addEventListener('popstate', () => { if (G.screen !== 'home') goHome(); });

const RULES_HTML = `
  <div class="rules">
    <div class="panel"><h3>💰 Purse & squad</h3>
      <p><b>2027:</b> <b>₹120 Cr</b> purse per franchise. <b>No retentions</b>. Every player is in the pool.</p>
      <p>Squad of <b>18–25</b> players, max <b>8 overseas</b>. At most <b>4 overseas</b> can be on the field. You need a wicketkeeper, so with no keeper yet your 25th slot is kept for one.</p>
      <p>Bid increments: +₹5 L below ₹1 Cr, +₹10 L to ₹2 Cr, +₹20 L to ₹3 Cr, then +₹25 L.</p></div>
    <div class="panel"><h3>🃏 Right To Match (new rule)</h3>
      <p>Each team has <b>6 RTM cards</b> (as in the real 2025 mega auction with no retentions): at most <b>5 on capped</b> and <b>2 on uncapped</b> players from its <b>2026 squad</b>.</p>
      <p>When the hammer falls, the old team can raise the RTM card. The highest bidder then gets <b>ONE final raise</b>. The RTM team must match that price or lose the player.</p>
      <p>A card is only used up when the RTM succeeds, so rivals can RTM just to <b>push your price up</b>.</p></div>
    <div class="panel"><h3>🔁 Impact Player</h3>
      <p>Pick a Playing XI and an <b>Impact sub</b>. The sub and his ⇄ partner are a flex pair, and the toss decides who starts.</p>
      <p><b>Bat first:</b> the extra batter starts. At the break the extra bowler comes on for whoever bowls least. <b>Bowl first:</b> the extra bowler starts. For the chase the extra batter replaces your weakest batter.</p>
      <p>You can set your own <b>batting order</b> and an over-by-over <b>bowling plan</b>.</p></div>
    <div class="panel"><h3>🔄 Trades</h3>
      <p>Swaps and all-cash deals, as in the IPL. The player keeps his salary and purses adjust.</p>
      <p>Players bought at an auction can't be traded in the window straight after it, so the <b>trade window</b> opens in the off-season, before the next IPL.</p>
      <p><b>During the season</b> there are no permanent trades, only <b>loans</b>. From league match 20 to 56 you can borrow players who have played fewer than 2 matches. They play for you for the rest of the season, but never against their parent team.</p></div>
    <div class="panel"><h3>🗓️ After 2027</h3>
      <p><b>2028, 2029:</b> mini-auctions. Keep who you want (salaries up to <b>₹120 Cr</b>); your purse is what's left. Released players go into the auction, with no RTM.</p>
      <p><b>2030:</b> <b>mega auction</b>. Retain up to 6 (at most 5 capped, 2 uncapped) at ₹18, 14, 11, 18, 14 Cr, ₹4 Cr uncapped; ask them for pay cuts; unused slots are RTM cards. Then mini, mini, mega again every 3 years.</p></div>
    <div class="panel"><h3>📈 Ratings & sim</h3>
      <p>OVR is built from <b>IPL 2026 numbers</b> and recent form: Batting, Power, Bowling and Control.</p>
      <p>Tags such as <b>Death Specialist</b>, <b>Powerplay Specialist</b>, <b>Finisher</b> and <b>Anchor</b> change how players perform in the ball-by-ball engine. Venues matter too: Chepauk turns, Chinnaswamy flies.</p>
      <p class="muted">Keys: Space = Bid · J = +₹1 Cr · Tab, Enter or S = Pass · P = Pause · M = Sound</p></div>
  </div>`;

/* =====================================================================
   HOME
   ===================================================================== */
const LAST = { RCB: '🏆 2026 Champions', GT: '🥈 2026 Runners-up' };
function renderHome() {
  G.screen = 'home'; setTop('');
  const real = G.mode === 'real', start = real ? Real.start() : null, sv = Save.info(G.mode), other = Save.info(real ? 'fantasy' : 'real');
  const badge = i => i ? `<em class="saved-tag">▶ ${i.old ? 'old save' : `${esc(i.team || '')} · IPL ${i.year} in progress`}</em>` : '';
  $('#screen').innerHTML = `
  <div class="wrap home">
    <div class="hero">${FX.art.hero}${real
      ? `<h1>IPL 2027 <span>Real Auction</span></h1><p>The real retentions · mini-auction ${esc(start.when)} · then the 2028 mega auction</p>`
      : `<h1>IPL 2027 <span>Mega Auction</span></h1><p>No retentions · ₹120 Cr purse · 6 RTM cards</p>`}</div>
    <div class="modes" role="radiogroup" aria-label="Game mode">
      <button class="mode-card ${real ? 'sel' : ''}" data-mode="real" role="radio" aria-checked="${real}"><b>🏟️ Real IPL</b>${badge(real ? sv : other)}
        <span>Start from every club's actual 2027 retentions and purse, then a mega auction with retentions in 2028, and on.</span></button>
      <button class="mode-card ${real ? '' : 'sel'}" data-mode="fantasy" role="radio" aria-checked="${!real}"><b>🎲 Fantasy mega auction</b>${badge(real ? other : sv)}
        <span>Starts with no retentions: all ${FANTASY.length} players in one auction, ₹120 Cr each. Then mini-auctions, and a mega auction with retentions every 3 years from 2030.</span></button>
    </div>
    ${sv ? resumeHTML(sv) : `<div class="team-grid">${TEAMS.map(t => {
      const r = real && start.teams[t.id];
      return `<button class="team-card ${G.userId === t.id ? 'sel' : ''}" data-id="${t.id}" style="background:linear-gradient(135deg, ${t.color}, ${shade(t.color)});color:${t.fg}">
        <span class="nm">${t.name}</span>${r ? `<span class="ps">${r.squad.length} retained · ${fmt(r.purse)} to spend</span>` : LAST[t.id] ? `<span class="ps">${LAST[t.id]}</span>` : ''}<span class="ab">${t.short}</span></button>`;
    }).join('')}
    </div>
    <div class="home-actions">
      <button id="rulesBtn">📖 Rules</button>
      <button id="randBtn">🎲 Random</button>
      <button class="primary" id="startBtn" ${G.userId ? '' : 'disabled'}>${G.userId ? `Play as ${TBY[G.userId].short} →` : 'Pick a team'}</button>
    </div>`}
  </div>`;
  $$('.mode-card').forEach(el => el.onclick = () => { G.mode = el.dataset.mode; renderHome(); });
  if (sv) return wireResume(sv);
  $$('.team-card').forEach(el => el.onclick = () => { G.userId = el.dataset.id; renderHome(); });
  $('#startBtn').onclick = real ? startReal : startAuction;
  $('#rulesBtn').onclick = showRules;
  $('#randBtn').onclick = () => { G.userId = TEAMS[Math.floor(Math.random() * TEAMS.length)].id; renderHome(); toast(`🎲 You are <b>${esc(TBY[G.userId].name)}</b>`); };
}
function showRules() {
  modal(`<h2>Rules</h2>${G.mode === 'real' ? REAL_RULES_HTML() : RULES_HTML}<div class="row" style="justify-content:flex-end;margin-top:10px"><button data-close>Close</button></div>`, { wide: true });
}

/* =====================================================================
   REAL IPL MODE: the real 2027 retentions, then mega / mini auctions by the rules (see real.js)
   ===================================================================== */
const REAL_RULES_HTML = () => {
  const m = Real.RULES.mega;
  return `<div class="rules">
    <div class="panel"><h3>🗓️ The calendar</h3>
      <p><b>2027:</b> every club starts with its real retained squad and purse (retentions announced in November 2026). The released players go into the <b>mini-auction</b>.</p>
      <p><b>2028:</b> <b>mega auction</b>. Clubs retain a few players, everyone else goes back into the pool, and RTM cards return.</p>
      <p><b>2029, 2030:</b> mini-auctions. Clubs release players and fill their squads. Then a mega auction again in 2031.</p>
      <p><b>Trades:</b> the trade window opens in the off-season before a mini-auction. As in the real IPL, there is no trade window before a mega auction.</p></div>
    <div class="panel"><h3>💰 Purse & squad</h3>
      <p>Salaries can't add up to more than <b>${fmt(Real.RULES.cap)}</b>. Your purse at a mini-auction is that minus the salaries of the players you keep.</p>
      <p>Squad of <b>18–25</b>, max <b>8 overseas</b>, and you need a wicketkeeper.</p>
      <p>In a mini-auction there's <b>no RTM</b>, and an overseas player earns at most <b>${fmt(Real.RULES.mini.ovsFeeCap)}</b>: the club pays the full bid, and anything above that goes to the BCCI.</p></div>
    <div class="panel"><h3>🃏 Mega-auction retentions</h3>
      <p>Up to <b>${m.retain}</b> retentions and RTM cards in all: at most ${m.capped} capped and ${m.uncapped} uncapped players.</p>
      <p>Retaining capped players costs ${m.cappedCost.map(c => fmt(c)).join(', ')} (1st to 5th), and ${fmt(m.uncappedCost)} for each uncapped player. The rest of the ${fmt(m.purse)} purse is for the auction.</p>
      <p>Every retention slot you don't use is an RTM card at the auction.</p>
      <p><b>Pay:</b> a retained player is paid his own salary. A star can ask for more than his slot, and you can ask anyone you keep to take a pay cut. The purse loses <b>whichever is higher</b>: the slot prices or the salaries added up (in 2025 KKR paid ₹57 Cr in salaries and lost ₹69 Cr).</p></div>
    <div class="panel"><h3>⚠️ Assumed rules</h3>
      <p class="muted">The 2027 squads, purses and salaries are real. The BCCI hadn't announced the rules for 2028 onwards when this was made (November 2026), so the 2025–27 cycle's rules are used.</p></div>
  </div>`;
};
// start the real calendar: the actual 2027 retentions and the mini-auction
function startReal() {
  G.plan = Real.start(); setYear(2027);
  G.teams = null; G.season = null; G.forecast = null; G.tradeHistory = []; G.tradeWin = null;
  renderPool();
}
// one line per club: what it kept and what it has to spend
function clubsTableHTML(plan) {
  const mega = plan.kind === 'mega';
  return `<div class="scroll"><table><tr><th>Club</th><th class="num">Kept</th><th class="num">Overseas</th><th class="num">Purse</th><th class="num">Slots</th>${mega ? '<th class="num">RTM</th>' : ''}<th class="hide-m">Released</th></tr>
    ${TEAMS.map(t => { const c = plan.teams[t.id], n = c.squad.length, o = c.squad.filter(x => x.p.ovs).length, rel = plan.released[t.id] || [];
      return `<tr class="${t.id === G.userId ? 'me' : ''}"><td>${chip(t.id)}</td><td class="num">${n}</td><td class="num">${o}</td><td class="num gold">${fmt(c.purse)}</td><td class="num">${25 - n} <span class="muted">(${8 - o} ✈)</span></td>${mega ? `<td class="num">${c.rtm}</td>` : ''}
        <td class="hide-m muted" style="font-size:12px">${rel.length} ${rel.length ? '· ' + rel.slice().sort((a, b) => b.ovr - a.ovr).slice(0, 3).map(p => esc(p.name)).join(', ') + (rel.length > 3 ? '…' : '') : ''}</td></tr>`; }).join('')}</table></div>`;
}
// before a real auction: your squad going in, every club's position, and the pool
function renderRealPool() {
  G.screen = 'pool'; autosave(); window.scrollTo(0, 0);
  const plan = G.plan, me = plan.teams[G.userId], mega = plan.kind === 'mega';
  const ovs = me.squad.filter(x => x.p.ovs).length;
  setTop(`${chip(G.userId)} <span class="muted">IPL ${plan.year} · ${mega ? 'Mega' : 'Mini'} auction</span>`);
  const ord = { WK: 0, BAT: 1, AR: 2, BOWL: 3 };
  $('#screen').innerHTML = `<div class="wrap">
    <div class="pool-head">
      <div><h2>IPL ${plan.year} ${mega ? 'mega auction' : 'mini-auction'}${plan.when ? ` · ${esc(plan.when)}` : ''}</h2>
        <div class="muted">${plan.pool.length} players up for auction${plan.official ? ' (the official list, 3 Dec 2026)' : ''} · ${mega ? 'RTM cards in play' : 'no RTM in a mini-auction'}${plan.mode === 'fantasy' ? '' : plan.assumed ? ' · rules assumed (see 📖 Rules)' : ' · real retentions'}</div></div>
      <div class="row">${backBtn()}<button id="rrules">📖 Rules</button><button class="primary" id="beginBtn">Start auction →</button></div>
    </div>
    <div class="grid2">
      <div class="panel"><h3>${chip(G.userId)} Your squad going in</h3>
        <div class="kpis small"><div>Purse<b class="gold">${fmt(me.purse)}</b></div><div>Players<b>${me.squad.length}/25</b></div><div>Overseas<b>${ovs}/8</b></div>${mega ? `<div>RTM cards<b>${me.rtm}</b></div>` : ''}</div>
        <div class="scroll" style="margin-top:10px"><table><tr><th>Player</th><th>Role</th><th class="num">OVR</th><th class="num">Salary</th></tr>
          ${me.squad.slice().sort((a, b) => ord[a.p.role] - ord[b.p.role] || b.p.ovr - a.p.ovr).map(x => `<tr><td>${flag(x.p)} ${pl(x.p)}${x.p.ovs ? ' <span class="muted">✈</span>' : ''}</td><td>${roleShort(x.p)}</td><td class="num"><b>${x.p.ovr}</b></td><td class="num gold">${fmt(x.price)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nobody retained.</td></tr>'}</table></div></div>
      <div class="panel"><h3>The other clubs</h3>${clubsTableHTML(plan)}</div>
    </div>
    <details class="panel order" style="margin-top:14px"><summary>Auction order <span class="muted">${plan.sets.length} sets: ${plan.sets.slice(0, 6).map(x => x.code).join(' → ')} → …</span></summary>${auctionOrderHTML()}</details>
    <div class="panel" style="margin-top:14px"><h3>Auction pool</h3>${poolPanel()}</div>
  </div>`;
  $('#beginBtn').onclick = beginAuction; wireBack();
  $('#rrules').onclick = showRules;
  wirePool(false);
}
// Between seasons: the user decides who to keep. A mega year: up to 6 retentions at fixed prices.
// A mini year: release anyone, the purse is the cap minus the salaries kept.
function renderRetain() {
  G.screen = 'retain'; autosave(); window.scrollTo(0, 0);
  const tm = myTeam(), mega = megaYear(G.year), kind = mega ? 'mega' : 'mini';
  if (!G.keep) G.keep = new Set((mega ? Real.aiKeepMega(tm, G.mode) : Real.aiKeepMini(tm, G.mode)).map(p => p.id)); // start from what a club would sensibly do
  const keep = tm.squad.filter(p => G.keep.has(p.id)).sort((a, b) => b.ovr - a.ovr);
  const why = Real.checkKeep(kind, tm, keep, G.mode), m = RR().mega;
  // pay-cut talks with retained players (mega years): the answers so far, by player id (null = he said no)
  if (!G.payAsk || G.payAsk.year !== G.year) G.payAsk = { year: G.year, ans: {} };
  const deals = {}; for (const [id, v] of Object.entries(G.payAsk.ans)) if (v != null) deals[id] = v;
  const bill = mega ? Real.megaBill(keep, deals) : null;
  const pay = p => mega ? bill.pay.get(p.id) : Real.salaryOf(tm, p);
  const total = mega ? bill.deduct : keep.reduce((s, p) => s + pay(p), 0), purse = (mega ? m.purse : RR().cap) - total;
  // the retention columns: the slot's slab price, what he'll be paid, and the pay-cut button
  const payCells = p => {
    if (!G.keep.has(p.id)) return '<td class="num muted">—</td><td class="num muted">—</td><td></td>';
    const slab = bill.slabs.get(p.id), sal = bill.pay.get(p.id), a = G.payAsk.ans[p.id];
    const mark = sal > slab ? ' <span class="red-t" title="He wants more than his slot price">▲</span>' : sal < slab ? ' <span class="green-t" title="Pay cut agreed">▼</span>' : '';
    const act = a === undefined ? `<button class="small" data-cut="${p.id}" title="Ask ${esc(p.name)} to take a pay cut" aria-label="Ask ${esc(p.name)} to take a pay cut">✂️<span class="lbl"> Ask for a cut</span></button>`
      : a === null ? '<span class="muted" style="font-size:12px" title="Said no">🙅<span class="lbl"> said no</span></span>' : '<span class="green-t" style="font-size:12px" title="Agreed">🤝<span class="lbl"> agreed</span></span>';
    return `<td class="num muted">${fmt(slab)}</td><td class="num gold">${fmt(sal)}${mark}</td><td>${act}</td>`;
  };
  const unc = keep.filter(p => p.unc).length, ovs = keep.filter(p => p.ovs).length;
  const ord = { WK: 0, BAT: 1, AR: 2, BOWL: 3 };
  setTop(`${chip(G.userId)} <span class="muted">IPL ${G.year} · ${mega ? 'Retentions' : 'Releases'}</span>`);
  $('#screen').innerHTML = `<div class="wrap">
    <div class="banner" style="background:linear-gradient(135deg,#243049,#121722)"><h1>${mega ? `🃏 IPL ${G.year} retentions` : `📋 IPL ${G.year} retain & release`}</h1>
      <div>${mega ? `Mega auction year: keep up to ${m.retain} players (at most ${m.capped} capped, ${m.uncapped} uncapped). Everyone else goes into the auction, and each unused slot is an RTM card.`
        : `Mini-auction year: keep who you want. Your auction purse is ${fmt(RR().cap)} minus the salaries you keep.${G.mode === 'fantasy' ? ` The next mega auction, with retentions, is in ${nextMega(G.year)}.` : ''}`}</div></div>
    <div class="grid2 ${mega ? 'wideL' : ''}">
      <div class="panel"><h3>Your squad <span class="muted">(ticked = keep)</span></h3>
        <div class="scroll"><table class="keep"><tr><th></th><th>Player</th>${mega ? '' : '<th>Role</th>'}<th class="num">OVR</th><th class="num ${mega ? 'hide-m' : ''}">${mega ? 'Paid now' : 'Salary'}</th>${mega ? '<th class="num" title="The retention price of his slot">Slot</th><th class="num">New<span class="lbl"> salary</span></th><th></th>' : ''}</tr>
          ${tm.squad.slice().sort((a, b) => ord[a.role] - ord[b.role] || b.ovr - a.ovr).map(p => `<tr class="${G.keep.has(p.id) ? 'on' : ''}"><td><input type="checkbox" data-keep="${p.id}" ${G.keep.has(p.id) ? 'checked' : ''} aria-label="Keep ${esc(p.name)}"></td>
            <td>${flag(p)} ${pl(p)}${p.ovs ? ' <span class="muted">✈</span>' : ''}${p.unc ? ' <span class="tag">uncapped</span>' : ''}</td>${mega ? '' : `<td>${roleShort(p)}</td>`}<td class="num"><b>${p.ovr}</b></td>
            <td class="num ${mega ? 'muted hide-m' : 'gold'}">${fmt(Real.salaryOf(tm, p))}</td>${mega ? payCells(p) : ''}</tr>`).join('')}</table></div></div>
      <div>
        <div class="panel"><h3>Going into the auction</h3>
          <div class="kpis small"><div>Kept<b>${keep.length}${mega ? '/' + m.retain : ''}</b></div>${mega ? `<div>Slot prices<b>${fmt(bill.slabTotal)}</b></div><div>Salaries<b>${fmt(bill.payTotal)}</b></div><div>Purse used<b>${fmt(total)}</b></div>` : `<div>Salaries<b>${fmt(total)}</b></div>`}<div>Purse<b class="${purse < 0 ? 'red-t' : 'gold'}">${fmt(purse)}</b></div>
            ${mega ? `<div>RTM cards<b>${m.retain - keep.length}</b></div><div>Capped / uncapped<b>${keep.length - unc} / ${unc}</b></div>` : `<div>Slots<b>${25 - keep.length}</b></div><div>Overseas<b>${ovs}/8</b></div>`}</div>
          ${why ? `<div class="errs" style="margin-top:10px">${esc(why)}</div>` : ''}
          <p class="muted" style="font-size:13px">${mega ? `Slot prices go to your best players first: the highest-rated capped player you keep costs the most.
            Your purse loses <b>whichever is higher</b>: the slot prices or the salaries added up. A star may want more than his slot (▲).
            You can ask anyone you keep to take a pay cut: once each, and players the slot overpays are the likeliest to agree.
            A cut makes up for a star's extra this year, and it's his salary from now on, which leaves more room in the mini-auction years.` : 'Released players go into the mini-auction, where you (or a rival) can buy them back.'}
            The ticks start on what a sensible club would do.</p>
          <div class="row"><button class="small" id="keepAll">${mega ? 'Keep none' : 'Keep everyone'}</button><button class="small" id="keepAI">Suggested</button><button class="small" id="rrules2">📖 Rules</button></div>
        </div>
        <div class="row" style="justify-content:center;margin:16px 0"><button class="primary bidbtn" id="keepDone" ${why ? 'disabled' : ''}>Confirm and see the other clubs →</button></div>
      </div>
    </div>
  </div>`;
  $$('[data-keep]').forEach(c => c.onchange = () => { const id = +c.dataset.keep; c.checked ? G.keep.add(id) : G.keep.delete(id); renderRetain(); });
  $('#keepAll').onclick = () => { G.keep = new Set(mega ? [] : tm.squad.map(p => p.id)); renderRetain(); };
  $('#keepAI').onclick = () => { G.keep = null; renderRetain(); };
  $('#rrules2').onclick = showRules;
  $$('[data-cut]').forEach(b => b.onclick = () => {
    const p = tm.squad.find(x => x.id === +b.dataset.cut), was = bill.pay.get(p.id);
    const take = Real.cutOffer(tm, p, G.year, bill.slabs.get(p.id));
    G.payAsk.ans[p.id] = take;
    toast(take != null ? `🤝 <b>${esc(p.name)}</b> agrees to ${fmt(take)} a year (was ${fmt(was)})`
      : `🙅 <b>${esc(p.name)}</b> won't take less than ${fmt(was)}. ${Real.market(p) * 0.75 >= bill.slabs.get(p.id) ? 'He\'d get more at the auction.' : 'He says the slot price is his by right.'}`, 4000);
    renderRetain();
  });
  $('#keepDone').onclick = () => {
    if (Real.checkKeep(kind, tm, keep, G.mode)) return;
    G.plan = Real.plan(G.year, G.teams, G.userId, keep, mega ? deals : undefined, G.mode); G.keep = null; G.payAsk = null;
    renderPool();
    const cuts = (G.plan.cuts || []).filter(c => c.team !== G.userId).length;
    toast(`📋 The other clubs have made their choices: ${Object.values(G.plan.released).reduce((n, r) => n + r.length, 0)} players are up for auction${cuts ? ` · ${cuts} of their retained players took a pay cut` : ''}`, 4500);
  };
}

/* =====================================================================
   SAVED GAME: progress is kept on the device (see save.js), so a reload,
   a closed tab or a phone closing the app doesn't lose it
   ===================================================================== */
Save.migrate(); // the single save from before each mode had its own
// screen-only and short-lived fields stay out of the save
const NOT_SAVED = new Set(['onModalClose', 'flashT', 'calloutT', 'trAnswered', 'editSeason', 'callStep', 'simFeed', 'skipToMatches']);
let saveTimer = null, saveWarned = false;

function saveSummary() {
  const S = G.season, A = AS();
  let where = 'Picking the XI';
  if (G.screen === 'pool') where = G.plan ? `Before the ${G.plan.kind === 'mega' ? 'mega' : 'mini'}-auction` : 'Before the auction';
  else if (G.screen === 'retain') where = `${megaYear(G.year) ? 'Retentions' : 'Retain & release'}, before the auction`;
  else if (G.screen === 'auction' && !G.auctionDone) {
    const U = A.teams[G.userId], lot = (A.lot && !A.lot.done ? A.idx - 1 : A.idx) + 1;
    where = `${A.phase === 'accel' ? 'Accelerated Round' : `Auction · lot ${Math.min(lot, A.lots.length)} of ${A.lots.length}`} · ${U.squad.length} players · ${fmt(U.purse)} left`;
  } else if (G.screen === 'season' && S) {
    const row = S.table[G.userId], fx = Season.nextFixture(S);
    where = S.phase === 'league' ? `League match ${S.idx + 1} of 70 · ${row.w}W ${row.l}L` : `Playoffs · next: ${fx ? fx.stage : 'Final'}`;
  } else if (G.screen === 'end' && S) where = `Season over · ${S.champion} won the title`;
  else if (G.screen === 'trades') where = `Off-season trade window, before IPL ${G.year + 1}`;
  return { team: G.userId, year: G.year, where: (G.mode === 'real' ? 'Real IPL · ' : '') + where };
}
function saveNow() {
  clearTimeout(saveTimer); saveTimer = null;
  // nothing to keep yet; or the XI editor is open with changes that Cancel may still undo
  if (leaving || !G.userId || G.screen === 'home' || G.editSeason) return;
  try {
    const g = {}; for (const k of Object.keys(G)) if (!NOT_SAVED.has(k)) g[k] = G[k];
    Save.write(G.mode, { G: g, A: AS().started ? Auction.snapshot() : null }, saveSummary());
  } catch (e) {
    if (!saveWarned) { saveWarned = true; toast('⚠️ Progress can\'t be saved on this device: storage is full or blocked.', 5000); }
  }
}
// at most one save every 0.8 s, however fast things happen (a simulated auction ends a lot every few ms)
function autosave() { if (!saveTimer) saveTimer = setTimeout(saveNow, 800); }
document.addEventListener('click', autosave, true);
document.addEventListener('change', autosave, true);
// phones may close a background app without warning, so save the moment the game is hidden
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
window.addEventListener('pagehide', saveNow);

function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  if (!(m >= 1)) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  const d = Math.round(m / 1440); return d < 30 ? `${d} day${d > 1 ? 's' : ''} ago` : new Date(t).toLocaleDateString();
}
// the selected mode's saved game, in place of the team picker
function resumeHTML(s) {
  const t = !s.old && TBY[s.team];
  return `<div class="panel resume">
      ${t ? `<div class="resume-team" style="background:linear-gradient(135deg, ${t.color}, ${shade(t.color)});color:${t.fg}">
          <span class="ab">${t.short}</span><div><div class="nm">${esc(t.name)}</div><div>IPL ${s.year}</div></div></div>
        <div class="resume-where"><b>${esc(s.where)}</b><div class="muted">Saved ${ago(s.at)}</div></div>`
      : `<p><b>Your saved game can't be continued.</b></p><p class="muted">It was made by a different version of the game.</p>`}
      <div class="row resume-actions">
        <button id="newGameBtn">🆕 New game</button>
        ${t ? '<button class="primary" id="contBtn">▶ Continue</button>' : ''}
      </div>
    </div>`;
}
function wireResume(s) {
  const t = !s.old && TBY[s.team], name = G.mode === 'real' ? 'Real IPL' : 'Fantasy';
  $('#newGameBtn').onclick = () => {
    if (!t) { Save.clear(G.mode); renderHome(); return; }
    modal(`<h2>Start a new ${name} game?</h2><p>Your saved ${name} game (<b>${esc(t.name)}</b>, IPL ${s.year}: ${esc(s.where)}) will be deleted. This can't be undone.</p>
      <p class="muted">Your game in the other mode is kept.</p>
      <div class="row" style="justify-content:flex-end"><button data-close>Cancel</button><button class="danger" id="confNewGame">Delete it and start over</button></div>`);
    $('#confNewGame').onclick = () => { closeModal(); Save.clear(G.mode); renderHome(); };
  };
  if (t) $('#contBtn').onclick = continueGame;
}
function continueGame() {
  try { restoreGame(Save.read(G.mode)); }
  catch (e) {
    console.error(e);
    // a half-restored game can't be trusted, so start again from a clean page
    modal(`<h2>This saved game can't be opened</h2><p class="muted">It may be damaged or from a different version of the game.</p>
      <div class="row" style="justify-content:flex-end"><button class="danger" id="dropSave">Start a new game</button></div>`, { locked: true });
    $('#dropSave').onclick = () => goHome(true);
  }
}
function restoreGame({ G: g, A: a }) {
  // the slot it was saved in decides the mode (saves from before Real IPL mode carry none)
  const mode = G.mode;
  Object.assign(G, g, { mode, simFeed: [], skipToMatches: false, editSeason: false });
  setYear(G.year);
  if (a) Auction.restore(a, auctionHooks());
  Auction.setSpeed(G.speed); Auction.setHammer(G.hammer);
  window.scrollTo(0, 0);
  if (G.screen === 'pool') return renderPool();
  if (G.screen === 'retain' && G.teams) return renderRetain();
  if (G.screen === 'auction' && !G.auctionDone && a && !a.done) return resumeAuction();
  if ((G.screen === 'season' || G.screen === 'end') && G.season) renderSeason(); // shows the final screen once the season is over
  else if (G.screen === 'trades' && G.tradeWin) renderTrades();
  else renderPost(); // after the auction: squad, XI and forecast
  toast('💾 Welcome back. Your game is where you left it.', 3500);
}

/* =====================================================================
   AUCTION
   ===================================================================== */
const AS = () => Auction.S;
const inst = () => { const S = AS(); return S.simAll || (S.lot && (S.lot.instant || S.simSet === S.lot.set || S.skipSet === S.lot.set)); };

function startAuction() { G.plan = null; G.lastAuctionYear = null; renderPool(); }
// this mode's calendar and rules (real.js): a mega auction every 3 years, from 2028 (Real IPL) or 2030 (Fantasy)
const megaYear = y => Real.isMega(y, G.mode);
const RR = () => Real.rules(G.mode);
const nextMega = y => { let n = y + 1; while (!megaYear(n)) n++; return n; };
// A game that hasn't really started (the pool before your first auction) has nothing to keep:
// ← Back returns to the team picker and forgets it.
const isFresh = () => G.screen === 'pool' && !AS().started && !G.season && !G.lastAuctionYear && G.year === 2027;
const backBtn = () => isFresh() ? '<button id="backBtn" title="Pick another team or mode">← Back</button>' : '';
function wireBack() { const b = $('#backBtn'); if (b) b.onclick = () => goHome(true); }

const auctionHooks = () => ({
  onSet, onLot, onBid: (lot) => { if (!inst()) { updateBid(lot, true); updateTeams(); SFX.bid(lot.bidder === G.userId); } },
  onGoing: (lot) => { if (!inst()) updateBid(lot); },
  onSold, onUnsold, onRTM: () => { }, onLog: appendLog, onUpdate: () => { updateTeams(); updateMyTeam(); updateProgress(); updateSimButtons(); autosave(); },
  onDone: () => { onDone(); autosave(); }, askRTM, askFinalRaise, askRTMMatch,
});
function beginAuction() {
  G.screen = 'auction'; G.auctionDone = false; G.skipToMatches = false; G.squadAtSkip = 0;
  G.teams = null; G.season = null; G.forecast = null; G.lastAuctionYear = G.year; // squads are rebuilt from the auction
  Auction.init(G.userId, auctionHooks(), G.plan || undefined);
  Auction.setSpeed(G.speed); Auction.setHammer(G.hammer);
  renderAuction();
  Auction.run();
}
// a saved auction: back in the room, paused at the lot that was under the hammer
function resumeAuction() {
  G.screen = 'auction'; G.auctionDone = false;
  renderAuction();
  $('#pcard').innerHTML = stageWait('⏸', 'Paused where you left off', 'Tap ▶ (top right) to carry on. The player who was up comes back on the block.', true);
  $('#pauseBtn').textContent = '▶'; $('#pauseBtn').classList.add('on');
  updateProgress(); updateSimButtons();
  appendLog('💾 Welcome back. The auction is paused where you left off.', 'set');
  Auction.run();
  toast('⏸ Auction paused where you left off. Tap ▶ to carry on.', 4500);
}

/* ---------------- Player pool (shown before the auction, and from the More menu) ---------------- */
G.shortlist = new Set(); G.poolCat = 'ALL'; G.poolSet = 'ALL'; G.poolSort = 'set'; G.poolQ = ''; G.sqOpen = false;
// The current auction's sets: in Real IPL mode this year's (the official list in 2027), otherwise the
// fantasy sets. A player's set and base price can differ from auction to auction.
const FANTASY = PLAYERS.filter(p => !p.realOnly); // the fantasy auction's players
const realPlan = () => G.plan && G.plan.sets ? G.plan : null; // this auction's plan (every auction but Fantasy's first)
const curSets = () => (realPlan() || { sets: SETS }).sets;
const SBY = new Proxy({}, { get: (_, code) => curSets().find(s => s.code === code) });
const SBYNAME = new Proxy({}, { get: (_, name) => curSets().find(s => s.name === name) });
const setOrder = code => { const i = curSets().findIndex(s => s.code === code); return i < 0 ? 999 : i; };
const setOfP = p => realPlan() ? realPlan().setOf[p.id] : p.set;
const baseOfP = p => realPlan() && realPlan().base[p.id] != null ? realPlan().base[p.id] : p.base;
const CAT_FILTERS = [['ALL', 'All'], ['M', 'Marquee'], ['BAT', 'Batters'], ['AR', 'All-Rounders'], ['WK', 'Wicketkeepers'], ['PACE', 'Fast Bowlers'], ['SPIN', 'Spinners'], ['UNC', 'Uncapped'], ['OVS', 'Overseas'], ['STAR', '⭐ Shortlist']];
const setCls = s => s.cat === 'M' ? 'cM' : s.unc ? 'cU' : 'c' + s.cat;
const setTag = code => { const s = SBY[code]; if (!s) return '<span class="muted">—</span>'; return `<span class="gtag ${setCls(s)}" title="${esc(s.name)} · base ${fmt(s.base)}">${code}</span>`; };
const catMatch = (p, f) => {
  const s = SBY[setOfP(p)] || { cat: p.cat, unc: p.unc };
  if (f === 'ALL') return true;
  if (f === 'M') return s.cat === 'M';
  if (f === 'UNC') return s.unc;
  if (f === 'OVS') return p.ovs;
  if (f === 'STAR') return G.shortlist.has(p.id);
  return s.cat === f && !s.unc;
};

function poolStatus(p) {
  const S = AS(); if (!S.started) return '';
  const s = S.sales.find(x => x.p.id === p.id);
  if (s) return `${chip(s.team)} ${fmt(s.price)}`;
  if (S.lot && S.lot.p.id === p.id && !S.lot.done) return '<b class="gold">On the block</b>';
  if (S.unsold.includes(p) || (S.done && !s)) return '<span class="red-t">Unsold</span>';
  return '<span class="muted">To come</span>';
}
function poolPanel() {
  return `<div class="filters">${CAT_FILTERS.map(([k, l]) => `<button class="small pf ${G.poolCat === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    <div class="row" style="margin:10px 0"><input type="search" id="poolSearch" placeholder="🔍 Search players" value="${esc(G.poolQ)}" style="flex:1;min-width:0">
      <select id="poolSet"><option value="ALL">All sets</option>${curSets().map(s => `<option value="${s.code}">${s.code} · ${fmt(s.base)}</option>`).join('')}</select>
      <select id="poolSort"><option value="set">Order</option><option value="ovr">OVR</option><option value="name">Name</option></select></div>
    <div class="scroll pool-scroll" id="poolList"></div>`;
}
// the players up for auction (real mode: this year's pool) and the team each played for last
const poolPlayers = () => G.plan ? G.plan.pool : FANTASY;
const lastTeam = p => G.plan && G.plan.prev ? G.plan.prev[p.id] || null : p.prev;
function renderPoolList(withStatus) {
  const q = G.poolQ.trim().toLowerCase();
  let list = poolPlayers().filter(p => catMatch(p, G.poolCat) && (G.poolSet === 'ALL' || setOfP(p) === G.poolSet));
  if (q) list = list.filter(p => p.name.toLowerCase().includes(q));
  list.sort(G.poolSort === 'name' ? (a, b) => a.name.localeCompare(b.name) : G.poolSort === 'ovr' ? (a, b) => b.ovr - a.ovr : (a, b) => setOrder(setOfP(a)) - setOrder(setOfP(b)) || b.ovr - a.ovr);
  $('#poolList').innerHTML = `<table class="pool"><tr><th></th><th>Player</th><th class="hide-m">Role</th><th class="num">OVR</th><th>Set</th><th class="num hide-m">Base</th><th class="hide-m">${G.plan ? 'Last' : '2026'}</th>${withStatus ? '<th>Status</th>' : ''}</tr>
    ${list.map(p => `<tr><td><button class="star ${G.shortlist.has(p.id) ? 'on' : ''}" data-star="${p.id}" aria-label="Shortlist ${esc(p.name)}">${G.shortlist.has(p.id) ? '★' : '☆'}</button></td>
      <td>${flag(p)} ${pl(p)}${p.ovs ? ' <span class="muted">✈</span>' : ''}</td><td class="hide-m">${roleShort(p)}</td><td class="num"><b>${p.ovr}</b></td><td>${setTag(setOfP(p))}</td><td class="num hide-m">${fmt(baseOfP(p))}</td>
      <td class="hide-m">${lastTeam(p) ? chip(lastTeam(p)) : '<span class="muted">—</span>'}</td>${withStatus ? `<td>${poolStatus(p)}</td>` : ''}</tr>`).join('')}</table>
    <div class="muted" style="margin-top:6px;font-size:12px">${list.length} player${list.length === 1 ? '' : 's'}${G.poolCat === 'STAR' && !list.length ? '. Tap ☆ next to a player to shortlist them.' : ''}</div>`;
  $$('[data-star]').forEach(b => b.onclick = e => {
    e.stopPropagation(); const id = +b.dataset.star;
    if (G.shortlist.has(id)) G.shortlist.delete(id); else G.shortlist.add(id);
    renderPoolList(withStatus);
  });
}
function wirePool(withStatus) {
  $$('.pf').forEach(b => b.onclick = () => { G.poolCat = b.dataset.f; $$('.pf').forEach(x => x.classList.toggle('on', x === b)); renderPoolList(withStatus); });
  $('#poolSearch').oninput = e => { G.poolQ = e.target.value; renderPoolList(withStatus); };
  $('#poolSet').value = G.poolSet;
  $('#poolSet').onchange = e => { G.poolSet = e.target.value; renderPoolList(withStatus); };
  $('#poolSort').value = G.poolSort;
  $('#poolSort').onchange = e => { G.poolSort = e.target.value; renderPoolList(withStatus); };
  renderPoolList(withStatus);
}
function auctionOrderHTML() {
  return `<div class="setflow">${curSets().map(s => `<span class="gtag ${setCls(s)}" title="${esc(s.name)} · ${s.n} players · base ${fmt(s.base)}">${s.code} <small>${fmt(s.base).replace('₹', '')}</small></span>`).join('')}</div>`;
}
function renderPool() {
  if (G.plan) return renderRealPool();
  G.screen = 'pool'; autosave(); window.scrollTo(0, 0);
  setTop(chip(G.userId));
  $('#screen').innerHTML = `<div class="wrap">
    <div class="pool-head">
      <div><h2>Auction pool</h2><div class="muted">${FANTASY.length} players · ${SETS.length} sets · tap ☆ to shortlist</div></div>
      <div class="row">${backBtn()}<button class="primary" id="beginBtn">Start auction →</button></div>
    </div>
    <details class="panel order"><summary>Auction order <span class="muted">M1 → M2 → BA1 → AL1 → WK1 → FA1 → SP1 → uncapped → …</span></summary>${auctionOrderHTML()}</details>
    <div class="panel">${poolPanel()}</div>
  </div>`;
  $('#beginBtn').onclick = beginAuction; wireBack();
  wirePool(false);
}
function showPoolModal() {
  modal(`<h2>Player pool</h2>${poolPanel()}<div class="row" style="justify-content:flex-end;margin-top:12px"><button data-close>Close</button></div>`, { wide: true });
  wirePool(true);
}

/* ---------------- Auction room ---------------- */
// what the stage shows before the first player (or while a restored auction is paused)
const stageWait = (icon, title, sub, still) => `<div class="stage-wait"><span class="gv ${still ? 'still' : ''}" aria-hidden="true">${icon}</span><div><b>${title}</b><div class="muted">${sub}</div></div></div>`;
function renderAuction() {
  G.screen = 'auction';
  window.scrollTo(0, 0); // the pool may have been scrolled down: the stage must be in view
  $('#screen').innerHTML = `
  <div class="wrap">
    <div class="abar">
      <div class="setinfo"><div class="setname" id="setname">—</div><div class="muted" id="lotno"></div></div>
      <div class="progress"><div id="prog" style="width:0"></div></div>
      <button class="small danger hidden" id="stopSimBtn">⏹ Stop sim</button>
      <button class="small green hidden" id="skipMatchesBtn">🏏 Skip to matches</button>
      <button class="icon" id="pauseBtn" title="Pause (P)">⏸</button>
      <div class="menu-wrap"><button class="icon" id="moreBtn" title="Settings & more">⚙︎</button>
        <div class="menu hidden" id="moreMenu">
          <div class="mrow"><span>Speed</span><div class="seg">${[1, 2, 4].map(s => `<button class="small spd ${G.speed === s ? 'on' : ''}" data-s="${s}">${s}x</button>`).join('')}</div></div>
          <div class="mrow"><span>Hammer</span><div class="seg">${HAMMER_PACES.map(([v, l]) => `<button class="small hpace ${G.hammer === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div></div>
          <button data-m="pool">📋 Player pool</button>
          <button data-m="custom">✍️ Custom bid</button>
          <button data-m="skipSet" id="skipSetBtn">⏭ Skip this set</button>
          <button data-m="simSet" id="simSetBtn">⏩ Sim this set (auto-bid)</button>
          <button data-m="simAll" id="simAllBtn">🤖 Sim whole auction</button>
          <button data-m="skipAll">🏏 Skip to matches</button>
          <button data-m="rules">📖 Rules</button>
        </div></div>
    </div>
    <div class="agrid">
      <section class="panel stage" id="stage">
        <div class="simpanel" id="simPanel"></div>
        <div class="pcard" id="pcard">${stageWait('🔨', 'The auctioneer is taking the stage…', 'The first player comes up in a moment')}</div>
        <div class="bidzone" id="bidzone">
          <div class="bidline">
            <div><div class="curbid-label" id="cblabel">Base price</div><div class="curbid" id="curbid">—</div></div>
            <div class="bidder" id="bidder"></div>
          </div>
          <div class="hammer" id="hammer">
            <div class="hrow"><span class="hpips"><i id="h1">🔨</i><i id="h2">🔨</i><i id="h3">🔨</i></span><span class="hlabel" id="hlabel"></span><span class="paddles" id="paddles"></span></div>
            <div class="hbar"><i id="hfill"></i></div>
          </div>
          <div class="callout hidden" id="callout"></div>
        </div>
        <div class="dock" id="dock">
          <div class="quick">${[[50, '+₹50 L'], [100, '+₹1 Cr'], [200, '+₹2 Cr']].map(([d, l]) => `<button class="small" data-qb="${d}">${l}</button>`).join('')}</div>
          <div class="actions">
            <button class="passbtn" id="passBtn" title="Pass (Tab, Enter or S)">Pass</button>
            <button class="primary bidbtn" id="bidBtn">BID</button>
          </div>
        </div>
        <div class="log" id="log"></div>
      </section>
      <aside class="side">
        <div class="panel" id="myteam"></div>
        <div class="panel"><h3>Franchises</h3><div class="tgrid" id="teamsGrid"></div></div>
      </aside>
    </div>
  </div>`;
  document.body.classList.add('in-auction');
  $$('.spd').forEach(b => b.onclick = () => { G.speed = +b.dataset.s; Auction.setSpeed(G.speed); $$('.spd').forEach(x => x.classList.toggle('on', x === b)); });
  $$('.hpace').forEach(b => b.onclick = () => { G.hammer = +b.dataset.v; Auction.setHammer(G.hammer); $$('.hpace').forEach(x => x.classList.toggle('on', x === b)); });
  $('#pauseBtn').onclick = togglePause;
  $('#stopSimBtn').onclick = stopSimNow;
  $('#skipMatchesBtn').onclick = skipToMatches;
  $('#moreBtn').onclick = e => { e.stopPropagation(); $('#moreMenu').classList.toggle('hidden'); };
  $$('#moreMenu [data-m]').forEach(b => b.onclick = () => { $('#moreMenu').classList.add('hidden'); moreAction(b.dataset.m); });
  $('#bidBtn').onclick = doBid;
  $('#passBtn').onclick = doPass;
  $$('[data-qb]').forEach(b => b.onclick = () => quickBid(+b.dataset.qb));
  $('#teamsGrid').onclick = e => { const c = e.target.closest('[data-id]'); if (c) showTeamModal(c.dataset.id); };
  startHammerTicker();
  updateTeams(); updateMyTeam();
}
document.addEventListener('click', e => { const m = $('#moreMenu'); if (m && !e.target.closest('.menu-wrap')) m.classList.add('hidden'); });

function doBid() { Auction.userBid(0); updateBid(AS().lot); }
function doPass() { Auction.passLot(); updateBid(AS().lot); }
function quickBid(delta) {
  const lot = AS().lot; if (!lot) return;
  const cur = lot.bidder ? lot.bid : Auction.baseOf(lot.p);
  if (!Auction.userBidTo(cur + delta)) toast(Auction.userCanBid().why || 'Not enough purse for that bid');
  updateBid(lot);
}
function moreAction(m) {
  if (m === 'pool') showPoolModal();
  else if (m === 'rules') showRules();
  else if (m === 'custom') customBidModal();
  else if (m === 'skipAll') skipToMatches();
  else if (m === 'skipSet') {
    if (isSimming()) { stopSimNow(); return; }
    else { G.simFeed = []; Auction.setSimDelay(90); Auction.skipSetNow(); }
    updateSimButtons();
  }
  else if (m === 'simSet') {
    if (isSimming()) { stopSimNow(); return; }
    else { G.simFeed = []; Auction.setSimDelay(140); Auction.simSetNow(); }
    updateSimButtons();
  }
  else if (m === 'simAll') {
    if (isSimming()) { stopSimNow(); return; }
    const U = AS().teams[G.userId], need = Math.max(0, 18 - U.squad.length);
    modal(`<h2>Sim the rest of the auction?</h2>
      <p>🤖 Your squad is filled automatically with your <b>${fmt(U.purse)}</b> purse${need ? ` · ${need} more players needed` : ''}. RTM calls are made for you.</p>
      <div class="row" style="justify-content:flex-end"><button data-close>Cancel</button><button class="primary" id="confSim">Sim it</button></div>`);
    $('#confSim').onclick = () => { closeModal(); G.simFeed = []; Auction.setSimDelay(30); Auction.simAllNow(); updateSimButtons(); };
  }
}
function stopSimNow() {
  Auction.stopSim(); updateSimButtons();
  const l = AS().lot; if (l && !l.done && !inst()) onLot(l);
}
function customBidModal() {
  const c = Auction.userCanBid();
  if (!c.ok) { toast(c.why || 'You cannot bid right now'); return; }
  const lot = AS().lot; // the bid is for this player only, even if the auction moves on while the window is open
  const maxBid = () => { const c2 = Auction.userCanBid(); return c2.ok ? Auction.ladderDown(c2.amt, Auction.hardCap(AS().teams[G.userId])) : 0; };
  modal(`<h2>Bid a custom amount</h2><p>For <b>${esc(lot.p.name)}</b></p><p class="muted">Minimum ${fmt(c.amt)} · Your max ${fmt(maxBid())}</p>
    <div class="row"><input type="number" id="customBid" step="0.25" inputmode="decimal" placeholder="₹ Cr, e.g. 12.5" style="flex:1;min-width:0"><button class="primary" id="customBidBtn">Bid</button></div>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button data-close>Cancel</button></div>`);
  $('#customBid').focus();
  const go = () => {
    const v = Math.round(parseFloat($('#customBid').value) * 100);
    if (AS().lot !== lot || lot.done || lot.closed) { toast(`Bidding on ${esc(lot.p.name)} has closed`); closeModal(); return; }
    const c2 = Auction.userCanBid();
    if (!c2.ok) { toast(esc(c2.why || 'Bidding has closed')); closeModal(); return; }
    if (!Number.isFinite(v) || v < c2.amt) { toast(`Minimum bid is ${fmt(c2.amt)}`); return; }
    if (v > maxBid()) { toast(`Your max bid is ${fmt(maxBid())}`); return; }
    const placed = Math.max(c2.amt, Auction.ladderDown(c2.amt, v)); // what userBidTo(v, true) bids
    if (!Auction.userBidTo(v, true)) { toast('Not enough purse for that bid'); return; }
    closeModal(); updateBid(AS().lot);
    if (placed !== v) toast(`Bids go up in fixed steps, so you bid ${fmt(placed)}`);
  };
  $('#customBidBtn').onclick = go;
  $('#customBid').onkeydown = e => { if (e.key === 'Enter') go(); };
}

// is there anything left for the user to do in this auction?
function userStuck() {
  const S = AS(), U = S.teams[G.userId];
  if (!U || G.auctionDone) return false;
  return S.phase === 'accel' || U.squad.length >= 25 || Auction.hardCap(U) < 50;
}
function skipToMatches() {
  if (G.auctionDone) { if (G.screen === 'auction') renderPost(); return; }
  const U = AS().teams[G.userId], need = Math.max(0, 18 - U.squad.length);
  modal(`<h2>Skip to matches?</h2>
    <p>The rest of the auction is simulated instantly.${need ? ` 🤖 Your AI manager keeps bidding for you with your <b>${fmt(U.purse)}</b> purse to complete the squad${Auction.hardCap(U) <= 30 ? '. Your purse is spent, so the remaining spots are filled from the unsold players with what is left' : ''}.` : ''}</p>
    <p class="muted">Your XI is auto-picked. You can change it from the season screen.</p>
    <div class="row" style="justify-content:flex-end"><button data-close>Cancel</button><button class="primary" id="confSkip">🏏 Skip to matches</button></div>`);
  $('#confSkip').onclick = () => {
    closeModal();
    if (G.auctionDone) { skipToMatches(); return; } // the auction finished while this was open
    G.skipToMatches = true; G.squadAtSkip = U.squad.length; G.simFeed = []; Auction.finishNow(); updateSimButtons(); };
}
const isSimming = () => { const S = AS(); return S.simAll || (S.lot && ((S.simSet && S.simSet === S.lot.set) || (S.skipSet && S.skipSet === S.lot.set))); };
function updateSimButtons() {
  if (G.screen !== 'auction' || !$('#simAllBtn')) return;
  const s = isSimming();
  $('#simAllBtn').textContent = s ? '⏹ Stop sim' : '🤖 Sim whole auction';
  $('#simSetBtn').textContent = s ? '⏹ Stop sim' : '⏩ Sim this set (auto-bid)';
  $('#skipSetBtn').textContent = s ? '⏹ Stop sim' : '⏭ Skip this set';
  $('#stopSimBtn').classList.toggle('hidden', !s || G.auctionDone || !!AS().skipAll);
  $('#skipMatchesBtn').classList.toggle('hidden', !userStuck() || !!AS().skipAll);
  drawSimPanel();
}
// live view while the auction is simulated: progress, your manager's buys and a ticker of sales
G.simFeed = [];
function simFeedPush(x) { G.simFeed.unshift(x); if (G.simFeed.length > 40) G.simFeed.pop(); scheduleSimDraw(); }
let simDrawQueued = false;
function scheduleSimDraw() { if (simDrawQueued) return; simDrawQueued = true; requestAnimationFrame(() => { simDrawQueued = false; drawSimPanel(); }); }
function drawSimPanel() {
  const el = $('#simPanel'), stage = $('#stage'); if (!el || !stage) return;
  const S = AS(), on = !G.auctionDone && (isSimming() || !!S.skipAll);
  stage.classList.toggle('simming', on);
  if (!on) { el.innerHTML = ''; return; }
  const U = S.teams[G.userId];
  const skip = !S.simAll && S.lot && S.skipSet === S.lot.set;
  const [ic, mode] = S.skipAll ? ['🏏', 'Finishing the auction'] : S.simAll ? ['🤖', 'Simulating the auction'] : skip ? ['⏭', 'Skipping the set'] : ['⏩', 'Auto-bidding this set'];
  const c = catCounts(U.squad.map(x => x.p)), need = { WK: 1, BAT: 4, AR: 2, PACE: 3, SPIN: 2 };
  const signed = G.simFeed.filter(x => x.mine);
  el.innerHTML = `<div class="sim-head"><span class="sim-spin">${ic}</span><div><div class="sim-mode">${mode}</div><div class="muted">${esc(S.lot ? S.lot.set : '')} · lot ${S.idx} of ${S.lots.length}</div></div><div class="spacer"></div>
      ${S.simDelay && !S.skipAll ? '<button class="small" id="simFast">⚡ Instant</button>' : ''}</div>
    <div class="sim-prog"><i style="width:${(S.idx / Math.max(1, S.lots.length) * 100).toFixed(1)}%"></i></div>
    <div class="sim-me">${chip(G.userId)} <b>${U.squad.length}</b> players · <b class="gold">${fmt(U.purse)}</b> left · ${skip ? 'you are sitting this set out' : '🤖 your manager is bidding'}${signed.length ? ` · signed: ${signed.slice(0, 3).map(x => esc(x.p.name)).join(', ')}${signed.length > 3 ? '…' : ''}` : ''}
      <div class="rolechips">${Object.keys(need).map(k => `<span class="rc ${c[k] < need[k] ? 'low' : 'ok'}">${CAT_LABEL[k]} <b>${c[k]}</b></span>`).join('')}</div></div>
    <div class="sim-feed">${G.simFeed.slice(0, 12).map(x => `<div class="sf ${x.mine ? 'mine' : ''} ${x.unsold ? 'uns' : ''}">${x.unsold ? '<span class="chip" style="background:#2a303d;color:#8b93a3">—</span>' : chip(x.team)}
      <span class="nm">${esc(x.p.name)} <span class="muted">${roleShort(x.p)} ${x.p.ovr}</span></span>${x.unsold ? '<span class="muted">unsold</span>' : `<b class="gold">${fmt(x.price)}</b>${x.rtm ? ' <span class="tag rtm">RTM</span>' : ''}`}</div>`).join('') || '<div class="muted">Starting…</div>'}</div>`;
  const f = $('#simFast'); if (f) f.onclick = () => { Auction.setSimDelay(0); drawSimPanel(); };
}
// the mute button lives in the top bar, so it's there on every screen
function drawSound() {
  const b = $('#sndBtn'), on = SFX.on; if (!b) return;
  b.textContent = on ? '🔊' : '🔇'; b.classList.toggle('on', !on); b.setAttribute('aria-pressed', !on);
  b.title = on ? 'Mute sounds (M)' : 'Turn sounds on (M)'; b.setAttribute('aria-label', on ? 'Sound on: click to mute' : 'Muted: click to turn sound on');
}
function toggleSound() { SFX.toggle(); drawSound(); toast(SFX.on ? '🔊 Sound on' : '🔇 Muted', 1500); }
$('#sndBtn').onclick = toggleSound; drawSound();
function togglePause() {
  const S = AS(); Auction.setPaused(!S.paused); if ($('#hammer')) drawHammer();
  $('#pauseBtn').textContent = S.paused ? '▶' : '⏸';
  $('#pauseBtn').classList.toggle('on', S.paused);
}

function onSet(name, n) {
  const st = SBYNAME[name];
  $('#setname').innerHTML = st ? `${setTag(st.code)} ${esc(name)}` : esc(name);
  appendLog(`━━ ${name}${st ? ' · base ' + fmt(st.base) : ''} ━━`, 'set');
  if (AS().skipAll) { /* finishing silently */ }
  else if (name === 'Accelerated Round') toast(userStuck() && Auction.hardCap(AS().teams[G.userId]) < 50 ? '⚡ <b>Accelerated Round</b> · out of money? Tap 🏏 Skip to matches' : '⚡ <b>Accelerated Round</b>', 3500);
  else if (!inst() && st) toast(`📣 <b>${esc(name)}</b> · base ${fmt(st.base)}`, 2500);
  updateSimButtons();
}

function onLot(lot) {
  updateProgress();
  G.callStep = 0;
  if (inst()) { scheduleSimDraw(); return; }
  drawSimPanel();
  SFX.lot();
  const p = lot.p, S = AS();
  const prevId = Auction.prevOf(p), prevT = prevId && S.teams[prevId];
  const sl = G.shortlist.has(p.id);
  const sk = p.role === 'BOWL' ? [['BWL', p.bowl, 'var(--c-bowl)'], ['CTL', p.eco, 'var(--c-ctl)']]
    : p.role === 'AR' ? [['BAT', p.bat, 'var(--c-bat)'], ['BWL', p.bowl, 'var(--c-bowl)']]
    : [['BAT', p.bat, 'var(--c-bat)'], ['POW', p.pow, 'var(--c-pow)']];
  $('#pcard').innerHTML = `
    <div class="pc-main">
      <div class="ovr ${ovrClass(p.ovr)}">${p.ovr}<small>OVR</small></div>
      <div class="pc-info">
        <div class="pname">${flag(p)} ${pl(p)}${sl ? ' <span class="gold">★</span>' : ''}</div>
        <div class="pmeta">${roleLabel(p)}${p.ovs ? ' · ✈' : ''}${p.unc ? ' · Uncapped' : ''} · ${prevId ? chip(prevId) : 'New'}${prevT && Auction.canRTM(prevT, p) ? ' <span class="tag rtm" title="${esc(prevT.t.short)} can use an RTM card">RTM</span>' : ''}</div>
        <div class="skills">${sk.map(([l, v, c]) => `<span><em>${l}</em><i><b style="width:${v}%;background:${c}"></b></i><strong>${v}</strong></span>`).join('')}</div>
      </div>
    </div>
    ${p.stat ? `<div class="pstat">${esc(p.stat)}</div>` : ''}`;
  if (sl) toast(`⭐ Shortlisted: <b>${esc(p.name)}</b> is up!`, 3000);
  $('#stage .stamp')?.remove();
  hideCallout();
  updateBid(lot);
}

const hammerLabel = () => (HAMMER_PACES.find(([v]) => v === G.hammer) || [0, 'Normal'])[1];
let hammerTimer = null;
function startHammerTicker() {
  clearInterval(hammerTimer);
  hammerTimer = setInterval(() => {
    if (G.screen !== 'auction' || !$('#hammer')) { clearInterval(hammerTimer); return; }
    drawHammer();
  }, 100);
}
const CALLS = ['', 'Going once', 'Going twice', 'Going thrice'];
function drawHammer() {
  const S = AS(), lot = S.lot, box = $('#hammer');
  if (!box) return;
  if (!lot || G.auctionDone || inst()) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const closed = lot.closed || lot.done;
  const g = closed ? 3 : lot.going;
  ['h1', 'h2', 'h3'].forEach((id, i) => $('#' + id).className = g > i ? 'on s' + (i + 1) : '');
  const tl = Auction.timeLeft();
  const counting = !closed && tl && (tl.kind === 'hammer' || tl.kind === 'intro');
  const frac = counting ? tl.left / Math.max(1, tl.total) : closed ? 0 : 1;
  const fill = $('#hfill');
  fill.style.width = (frac * 100).toFixed(1) + '%';
  fill.className = closed ? 'done' : g ? 's' + g : '';
  const sec = counting ? `<span class="cd">${Math.ceil(tl.left / 1000)}s</span>` : '';
  const lab = $('#hlabel');
  lab.className = 'hlabel' + (g && !closed ? ' s' + g : '');
  if (closed) lab.innerHTML = !lot.done ? '🃏 RTM…' : lot.bidder ? '<span class="green-t">SOLD</span>' : '<span class="red-t">UNSOLD</span>';
  else if (S.paused) lab.textContent = '⏸ Paused';
  else if (tl && tl.kind === 'intro') lab.innerHTML = `Bidding opens${sec}`;
  else if (g === 0) lab.textContent = lot.bidder ? (lot.bidder === G.userId ? 'You lead' : 'Bidding live') : 'Waiting for a bid';
  else lab.innerHTML = `${CALLS[g]}…${sec}`;
}
function showCallout(step) {
  const c = $('#callout'); if (!c) return;
  c.className = 'callout s' + step;
  c.innerHTML = `<span class="hm">🔨</span><span>${CALLS[step].toUpperCase()}${step === 3 ? '!' : '…'}</span>`;
  void c.offsetWidth; c.classList.add('show');
  clearTimeout(G.calloutT);
  G.calloutT = setTimeout(hideCallout, 1100);
  const st = $('#stage'); if (st) { st.dataset.step = step; }
  SFX.call(step);
  if (navigator.vibrate && AS().lot && !AS().lot.passed) try { navigator.vibrate(step === 3 ? [40, 60, 40] : 30); } catch (e) { }
}
function hideCallout() { const c = $('#callout'); if (c) c.className = 'callout hidden'; const st = $('#stage'); if (st) delete st.dataset.step; }
function updateBid(lot, bump) {
  if (!lot || G.screen !== 'auction' || !$('#curbid')) return;
  const cur = lot.bidder ? lot.bid : Auction.baseOf(lot.p);
  $('#cblabel').textContent = lot.bidder ? 'Current bid' : 'Base price';
  const cb = $('#curbid');
  cb.textContent = fmt(cur);
  if (bump) { cb.classList.add('bump'); setTimeout(() => cb.classList.remove('bump'), 160); }
  $('#bidder').innerHTML = lot.bidder ? `${chip(lot.bidder, 'lg')}${lot.bidder === G.userId ? ' <b>YOU</b>' : ''}` : '';
  const closed = lot.done || lot.closed;
  // big call-out each time the hammer step changes
  const step = closed ? 0 : lot.going;
  if (step !== G.callStep) { G.callStep = step; if (step) showCallout(step); else hideCallout(); }
  const live = Array.from(lot.inFight).filter(id => !lot.dropped.has(id) && id !== lot.bidder);
  $('#paddles').innerHTML = live.slice(0, 4).map(id => chip(id)).join('');
  const c = Auction.userCanBid();
  const btn = $('#bidBtn');
  if (closed) { btn.disabled = true; btn.textContent = !lot.done ? '🃏 RTM…' : 'Next player…'; }
  else if (c.ok) { btn.disabled = false; btn.innerHTML = `BID ${fmt(c.amt)}<span class="kbd">SPACE</span>`; }
  else { btn.disabled = true; btn.textContent = lot.bidder === G.userId ? '✋ You lead' : c.why; }
  const pb = $('#passBtn');
  pb.disabled = closed || !!lot.passed;
  pb.textContent = lot.passed ? 'Passed' : lot.bidder === G.userId ? 'Skip' : 'Pass';
  const capU = Auction.hardCap(AS().teams[G.userId]);
  $$('[data-qb]').forEach(b => { b.disabled = !c.ok || closed || Auction.ladder(c.amt, cur + +b.dataset.qb) > capU; });
  drawHammer();
}

function stamp(html, color) {
  const bz = $('#stage'); if (!bz) return;
  bz.querySelector('.stamp')?.remove();
  const d = document.createElement('div'); d.className = 'stamp'; d.innerHTML = html; d.style.color = color || 'var(--green)';
  bz.appendChild(d);
}

function onSold(info) {
  updateTeams(); updateMyTeam(); updateProgress();
  if (inst()) simFeedPush({ team: info.team, p: info.p, price: info.price, rtm: info.rtm, mine: info.team === G.userId });
  const mine = info.team === G.userId;
  if (mine && !inst()) toast(`🎉 <b>${esc(info.p.name)}</b> is yours · ${fmt(info.price)}`, 3000);
  else if (G.shortlist.has(info.p.id) && !inst()) toast(`⭐ ${esc(info.p.name)} → ${chip(info.team)} ${fmt(info.price)}`, 2800);
  if (info.record && !inst()) toast(`📈 <b>Auction record!</b> ${esc(info.p.name)} ${fmt(info.price)}`, 3000);
  else if (info.steal && !mine && !inst()) toast(`💎 <b>Steal!</b> ${esc(info.p.name)} → ${chip(info.team)} for just ${fmt(info.price)}`, 3200);
  if (inst()) return;
  hideCallout();
  setTimeout(() => FX.sold({ mine, steal: info.steal, record: info.record }), 120); // as the SOLD stamp lands
  SFX.sold({ mine, steal: info.steal, record: info.record });
  const t = TBY[info.team];
  stamp(`<div class="big" style="color:${t.color === '#1C2C4C' ? '#D9B867' : t.color}">SOLD</div>
    <div class="sub">${esc(info.p.name)} → ${chip(info.team, 'lg')} <b class="gold">${fmt(info.price)}</b>${info.rtm ? ' <span class="tag rtm">RTM</span>' : ''}</div>`);
  updateBid(info.lot);
}
function onUnsold(lot) {
  if (inst()) { simFeedPush({ p: lot.p, unsold: true }); return; }
  hideCallout(); SFX.unsold();
  stamp(`<div class="big" style="color:var(--red)">UNSOLD</div><div class="sub">${esc(lot.p.name)}</div>`, 'var(--red)');
  updateBid(lot);
}

function appendLog(txt, cls) {
  const L = $('#log'); if (!L) return;
  const d = document.createElement('div'); d.className = cls || ''; d.textContent = txt;
  L.appendChild(d);
  while (L.children.length > 60) L.firstChild.remove();
  L.scrollTop = L.scrollHeight;
}

function updateProgress() {
  const S = AS(); if (!$('#prog')) return;
  $('#prog').style.width = (S.idx / Math.max(1, S.lots.length) * 100).toFixed(1) + '%';
  $('#lotno').textContent = `${S.idx} / ${S.lots.length}`;
  const U = S.teams[G.userId];
  setTop(`${chip(G.userId)} <b class="gold">${fmt(U.purse)}</b><span class="muted">${U.squad.length}/25</span>`);
}

function updateTeams() {
  const S = AS(); const g = $('#teamsGrid'); if (!g) return;
  g.innerHTML = S.order.map(id => {
    const T = S.teams[id];
    const lead = S.lot && S.lot.bidder === id && !S.lot.done;
    return `<button class="tcell ${T.user ? 'me' : ''} ${lead ? 'lead' : ''}" data-id="${id}">${chip(id)}<span class="tp">${fmt(T.purse)}</span><span class="tn">${T.squad.length} · 🃏${T.rtm}</span></button>`;
  }).join('');
}

function catCounts(players) {
  const c = { WK: 0, BAT: 0, AR: 0, PACE: 0, SPIN: 0 };
  for (const p of players) c[p.cat]++;
  return c;
}
function budgetLine(U) {
  const toMin = Math.max(0, 18 - U.squad.length);
  if (!toMin) return `<div class="budget ok">✅ 18 reached · max bid ${fmt(Auction.hardCap(U))}</div>`;
  if (Auction.hardCap(U) <= 30) return `<div class="budget bad">💸 Purse spent · <b>${toMin}</b> more needed for 18<br><span>Only ₹30 L players now. Any gaps are filled at the end from the unsold players, at base price or, if the purse is spent, for what is left.</span></div>`;
  const per = U.purse / toMin;
  const cls = per < 60 ? 'bad' : per < 150 ? 'warn' : 'ok';
  return `<div class="budget ${cls}" title="You need at least 18 players. Max bid ${fmt(Auction.hardCap(U))}">Need <b>${toMin}</b> more · ~<b>${fmt(Math.floor(per))}</b> each</div>`;
}
function updateMyTeam() {
  const S = AS(); const el = $('#myteam'); if (!el) return;
  const U = S.teams[G.userId];
  const c = catCounts(U.squad.map(s => s.p));
  const need = { WK: 1, BAT: 4, AR: 2, PACE: 3, SPIN: 2 };
  el.innerHTML = `<div class="row" style="justify-content:space-between"><h3 style="margin:0">${chip(G.userId)} Your squad</h3><span class="muted" style="font-size:12px">🃏 ${U.rtm}</span></div>
    <div class="kpis" style="margin-top:10px"><div>Purse<b class="gold">${fmt(U.purse)}</b></div><div>Players<b>${U.squad.length}</b></div><div>Overseas<b>${Auction.ovsCount(U)}/8</b></div></div>
    ${budgetLine(U)}
    <div class="rolechips">${Object.keys(need).map(k => `<span class="rc ${c[k] < need[k] ? 'low' : 'ok'}">${CAT_LABEL[k]} <b>${c[k]}</b></span>`).join('')}</div>
    ${U.squad.length ? `<details class="sq" id="sqd" ${G.sqOpen ? 'open' : ''}><summary>Squad (${U.squad.length})</summary>
    <div class="squadlist">${U.squad.slice().sort((a, b) => b.price - a.price).map(s => `
      <div class="it"><span>${pl(s.p)} <span class="muted">${s.p.ovr}</span></span><b>${fmt(s.price)}</b></div>`).join('')}</div></details>` : ''}`;
  if ($('#sqd')) $('#sqd').ontoggle = e => { G.sqOpen = e.target.open; };
  if ($('#skipMatchesBtn')) $('#skipMatchesBtn').classList.toggle('hidden', !userStuck() || !!S.skipAll);
}

function showTeamModal(id) {
  const S = AS(); const T = S.teams[id];
  const rows = T.squad.slice().sort((a, b) => b.price - a.price).map(s => `<tr><td>${flag(s.p)} ${pl(s.p)}</td><td>${roleShort(s.p)}</td><td class="num">${s.p.ovr}</td><td class="num">${fmt(s.price)}</td><td>${s.how === 'rtm' ? '<span class="tag rtm">RTM</span>' : s.how === 'fill' ? '<span class="muted">top-up</span>' : ''}</td></tr>`).join('');
  const c = catCounts(T.squad.map(s => s.p));
  modal(`<h2>${chip(id, 'lg')} ${esc(T.t.name)}</h2>
    <p class="muted">${T.user ? 'Your franchise' : 'AI style: ' + esc(T.t.persona.label)} · Purse left <b class="gold">${fmt(T.purse)}</b> · ${T.squad.length} players · ${Auction.ovsCount(T)} overseas · RTM left ${T.rtm}</p>
    <p class="muted">${Object.keys(c).map(k => `${CAT_LABEL[k]}: <b>${c[k]}</b>`).join(' · ')}</p>
    <div class="scroll"><table><tr><th>Player</th><th>Role</th><th class="num">OVR</th><th class="num">Price</th><th></th></tr>${rows || '<tr><td colspan=5 class="muted">No players yet</td></tr>'}</table></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button data-close>Close</button></div>`);
}

/* ---------- RTM prompts (return promises) ---------- */
function askRTM({ p, price, winner, cards }) {
  return new Promise(res => {
    const U = AS().teams[G.userId]; SFX.rtm();
    modal(`<div class="rtm-box"><div class="card">🃏</div><h2>Right To Match?</h2>
      <p><b>${flag(p)} ${esc(p.name)}</b> (OVR ${p.ovr}), your 2026 player, is about to be sold to ${chip(winner, 'lg')} for <b class="gold">${fmt(price)}</b>.</p>
      <p class="muted">If you raise the card, ${TBY[winner].short} get ONE final raise. Then you decide whether to match. A card is only used up if you sign the player.<br>
      You have ${cards} card${cards > 1 ? 's' : ''} · Your max bid ${fmt(Auction.hardCap(U))}</p>
      <div class="btns"><button class="primary" id="rtmYes">🃏 Use RTM</button><button id="rtmNo">Pass</button></div></div>`, { locked: true });
    $('#rtmYes').onclick = () => { closeModal(); res(true); };
    $('#rtmNo').onclick = () => { closeModal(); res(false); };
  });
}
function askFinalRaise({ p, price, holder, max }) {
  return new Promise(res => {
    const opts = [['+1 step', Auction.ladder(price, price + 1)], ['+10%', Auction.ladder(price, price * 1.1)], ['+25%', Auction.ladder(price, price * 1.25)], ['+50%', Auction.ladder(price, price * 1.5)]]
      .filter(o => o[1] <= max);
    modal(`<div class="rtm-box"><div class="card">⚠️</div><h2>${chip(holder, 'lg')} used RTM!</h2>
      <p>You won <b>${esc(p.name)}</b> at <b class="gold">${fmt(price)}</b>, but ${TBY[holder].short} want to match.</p>
      <p class="muted">You get ONE final raise. If you don't raise, ${TBY[holder].short} sign the player at ${fmt(price)}. If you raise, they must match your new price or lose the player.<br>Your max: ${fmt(max)}</p>
      <div class="btns">${opts.map((o, i) => `<button class="${i === 1 ? 'primary' : ''}" data-v="${o[1]}">${o[0]} → ${fmt(o[1])}</button>`).join('')}</div>
      <div class="btns"><input type="number" id="customRaise" step="0.25" min="${(price / 100).toFixed(2)}" max="${(max / 100).toFixed(2)}" placeholder="₹ Cr" style="width:110px"><button id="customBtn">Raise to custom</button></div>
      <div class="btns"><button class="danger" id="noRaise">No raise. Let them have the player</button></div></div>`, { locked: true });
    $$('#modal button[data-v]').forEach(b => b.onclick = () => { closeModal(); res(+b.dataset.v); });
    $('#customBtn').onclick = () => {
      const v = Math.round(parseFloat($('#customRaise').value) * 100);
      const min = price + Auction.inc(price), top = Auction.ladderDown(price, max);
      if (!Number.isFinite(v) || v < min) { toast(`The smallest raise is to ${fmt(min)}`); return; }
      if (v > max) { toast(`Your max is ${fmt(top)}`); return; }
      const amt = Auction.ladderDown(price, v); // onto the bid steps, never above what was typed
      if (amt <= price) { toast(`The smallest raise is to ${fmt(min)}`); return; }
      closeModal(); res(amt);
    };
    $('#noRaise').onclick = () => { closeModal(); res(price); };
  });
}
function askRTMMatch({ p, price, winner }) {
  return new Promise(res => {
    modal(`<div class="rtm-box"><div class="card">💸</div><h2>${chip(winner, 'lg')} raised to ${fmt(price)}!</h2>
      <p>Match <b class="gold">${fmt(price)}</b> to sign <b>${esc(p.name)}</b> with your RTM card?</p>
      <p class="muted">Your purse: ${fmt(AS().teams[G.userId].purse)}</p>
      <div class="btns"><button class="green" id="mYes">✅ Match</button><button id="mNo">Decline</button></div></div>`, { locked: true });
    $('#mYes').onclick = () => { closeModal(); res(true); };
    $('#mNo').onclick = () => { closeModal(); res(false); };
  });
}

function onDone() {
  G.auctionDone = true;
  document.body.classList.remove('in-auction');
  updateTeams(); updateMyTeam(); updateProgress(); updateSimButtons();
  const stage = $('#stage'); if (!stage) return;
  const S = AS(), U = S.teams[G.userId];
  $('#setname').textContent = 'Auction complete';
  $('#pauseBtn')?.classList.add('hidden');
  const top = S.sales.slice().sort((a, b) => b.price - a.price)[0];
  const myTop = U.squad.slice().sort((a, b) => b.price - a.price)[0];
  const fills = U.squad.filter(s => s.how === 'fill');
  const bought = U.squad.length - (G.squadAtSkip || 0) - fills.length;
  if (G.skipToMatches) {
    G.skipToMatches = false;
    document.body.classList.remove('in-auction');
    if (!G.teams) buildSeasonTeams();
    const v = Engine.validateSelection(myTeam().sel);
    if (v.errs.length) renderPost(); // can't auto-pick a legal XI: let the user fix it
    else { G.season = Season.create(G.teams, G.userId, G.year); G.newsSeen = 0; renderSeason(); }
    toast(`🤖 Your manager signed ${bought} player${bought === 1 ? '' : 's'}${fills.length ? ` · ${fills.length} top-up${fills.length > 1 ? 's' : ''}` : ''} · XI auto-picked (✏️ XI to change)`, 4500);
    return;
  }
  stage.innerHTML = `<div class="done-view">
    <div class="done-emoji">🏁</div>
    <h2>Auction over</h2>
    <div class="kpis"><div>Players<b>${U.squad.length}/25</b></div><div>Spent<b class="gold">${fmt(12000 - U.purse)}</b></div><div>Purse left<b>${fmt(U.purse)}</b></div></div>
    <div class="done-lines">
      ${fills.length ? `<div>📋 Topped up to 18: <b>${fills.map(s => esc(s.p.name)).join(', ')}</b></div>` : ''}
      ${myTop ? `<div>💸 Your top buy: <b>${esc(myTop.p.name)}</b> <b class="gold">${fmt(myTop.price)}</b></div>` : ''}
      ${top ? `<div>📈 Record: <b>${esc(top.p.name)}</b> ${chip(top.team)} <b class="gold">${fmt(top.price)}</b></div>` : ''}
    </div>
    <button class="primary bidbtn" id="toReview">Pick your Playing XI →</button>
  </div>`;
  $('#toReview').onclick = renderPost;
  if (top) appendLog(`🏁 Most expensive: ${top.p.name} (${top.team}) ${fmt(top.price)}`, 'sold');
}

document.addEventListener('keydown', e => {
  if (e.key.toLowerCase() === 'm' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return toggleSound();
  if (G.screen !== 'auction' || modalOpen() || G.auctionDone) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.ctrlKey || e.metaKey || e.altKey) return; // browser shortcuts (Cmd+S, Ctrl+J…) aren't bids or passes
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'enter' || (k === 'tab' && !e.shiftKey)) e.preventDefault(); // Enter mustn't also click the focused button
  if (e.repeat) return; // holding a key down mustn't keep bidding
  if (k === ' ' || k === 'b') { e.preventDefault(); doBid(); }
  else if (k === 's' || k === 'x' || k === 'enter' || (k === 'tab' && !e.shiftKey)) doPass();
  else if (k === 'j') quickBid(100);
  else if (k === 'p') togglePause();
});

/* =====================================================================
   POST-AUCTION: squad review, XI + impact selection, forecast
   ===================================================================== */
function buildSeasonTeams() {
  const S = AS();
  G.teams = S.order.map(id => {
    const T = S.teams[id];
    const squad = T.squad.map(s => s.p);
    return { id, short: id, name: T.t.name, squad, sel: Engine.autoSelect(squad), buys: T.squad, purse: T.purse };
  });
}
const myTeam = () => G.teams.find(t => t.id === G.userId);

function renderPost() {
  G.screen = 'post'; document.body.classList.remove('in-auction'); autosave(); window.scrollTo(0, 0);
  if (!G.teams) buildSeasonTeams();
  const tm = myTeam(), t = TBY[G.userId];
  const wages = tm.buys.reduce((s, b) => s + b.price, 0);
  setTop(`${chip(G.userId)} <span class="muted">IPL ${G.year} · Squad</span>`);
  $('#screen').innerHTML = `
  <div class="wrap">
    <div class="banner" style="background:linear-gradient(135deg, ${t.color}, ${shade(t.color)});color:${t.fg}">
      <h1>${esc(t.name)}</h1>
      <div>IPL ${G.year} · ${tm.squad.length} players · ${tm.squad.filter(p => p.ovs).length} overseas · salaries ${fmt(wages)} · purse left ${fmt(tm.purse)}</div></div>
    ${G.mode !== 'real' && G.year === 2027 ? `<div class="note">🔁 <b>Trades:</b> the IPL trade window reopens after the auction, but players bought at an auction can't be traded in that window. So trading opens in the <b>off-season</b>, after IPL 2027.</div>` : ''}
    <div class="grid2">
      <div class="panel"><h3>Playing XI</h3><div id="selEditor"></div></div>
      <div>
        <div class="panel" id="forecastPanel"><h3>Power rankings</h3><div class="muted">🔮 Simulating…</div></div>
        <div class="panel" style="margin-top:14px" id="reviewPanel"></div>
      </div>
    </div>
    <div class="row" style="justify-content:center;margin:20px 0 40px"><button class="primary bidbtn" id="startSeason">Start IPL ${G.year} →</button></div>
  </div>`;
  renderSelEditor();
  renderReview();
  setTimeout(runForecast, 60);
  $('#startSeason').onclick = () => {
    const v = Engine.validateSelection(myTeam().sel);
    if (v.errs.length) { toast('⚠️ ' + esc(v.errs[0])); return; }
    G.season = Season.create(G.teams, G.userId, G.year); G.newsSeen = 0;
    renderSeason();
  };
}

function teamIndex(team) {
  const pr = Engine.prepare(team);
  const bats = pr.lineup.slice(0, 7).map(p => p.batR);
  const bowls = pr.bowlers.slice(0, 5).map(p => p.bowlR);
  const avg = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  return { bat: avg(bats), bowl: avg(bowls), xi: avg(team.sel.xi.map(p => p.ovr)) };
}

function runForecast() {
  const el = $('#forecastPanel'); if (!el) return;
  const bad = Engine.validateSelection(myTeam().sel).errs[0];
  if (bad) { // can't simulate an illegal XI (an empty one crashed the engine)
    el.innerHTML = `<h3>Power rankings</h3><div class="muted">Fix your XI to see the rankings: ${esc(bad)}</div>
      <div class="row" style="margin-top:8px"><button class="small" id="reFc">🔁 Re-run</button></div>`;
    $('#reFc').onclick = () => runForecast();
    return;
  }
  G.forecast = Season.forecast(G.teams, 200, G.userId, G.year);
  const myRank = G.forecast.findIndex(f => f.id === G.userId) + 1;
  const grades = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'F'];
  const g = grades[myRank - 1];
  const gcol = myRank <= 3 ? 'var(--green)' : myRank <= 6 ? 'var(--gold)' : 'var(--red)';
  const quips = ['The other nine owners are furious. This is a title-winning squad.', 'Superb work. Genuine title contenders.', 'Strong squad with playoff written all over it.',
    'Solid, but the top four will be a dogfight.', 'Mid-table on paper. Needs a hero or two.', 'Some holes in that XI. Hope the stars fire.',
    'Questionable spending, Boss.', 'The fans are worried…', 'That was rough. Pray for form.', 'Wooden-spoon favourites. Bold strategy!'];
  el.innerHTML = `<h3>Power rankings</h3>
    <div class="row" style="margin-bottom:10px"><div class="grade" style="color:${gcol}">${g}</div><div><b>${hadAuction() ? 'Auction grade' : 'Squad grade'}</b><div class="muted">${quips[myRank - 1]}</div></div></div>
    <div class="scroll"><table><tr><th>#</th><th>Team</th><th class="num">XI OVR</th><th class="num">Pts</th><th class="num">Top 4</th><th class="num">Title</th></tr>
    ${G.forecast.map((f, i) => { const tm = G.teams.find(t => t.id === f.id); const ix = teamIndex(tm); return `<tr class="${f.id === G.userId ? 'me' : ''}"><td>${i + 1}</td><td>${chip(f.id)}</td><td class="num">${ix.xi.toFixed(1)}</td><td class="num">${f.avgPts.toFixed(1)}</td><td class="num">${(f.top4 * 100).toFixed(0)}%</td><td class="num">${(f.title * 100).toFixed(0)}%</td></tr>`; }).join('')}
    </table></div>
    <div class="row" style="margin-top:8px"><button class="small" id="reFc">🔁 Re-run</button></div>`;
  $('#reFc').onclick = () => { el.innerHTML = '<h3>Power rankings</h3><div class="muted">🔮 Simulating…</div>'; setTimeout(runForecast, 40); };
}

const hadAuction = () => G.lastAuctionYear === G.year || (G.mode !== 'real' && G.year === 2027);
function renderReview() {
  const teamBtns = `<div class="row" style="margin-top:10px;gap:6px">${G.teams.map(t => `<button class="small" data-tm="${t.id}">${chip(t.id)}</button>`).join('')}</div>`;
  if (!hadAuction()) {
    const moves = G.tradeHistory.filter(e => e.year === G.year);
    $('#reviewPanel').innerHTML = `<h3>Off-season trades</h3>${moves.length ? moves.map(tradeLine).join('') : '<div class="muted">No trades this window.</div>'}${teamBtns}`;
  } else {
    const S = AS();
    const sales = S.sales.filter(s => s.how !== 'fill');
    const top = sales.slice().sort((a, b) => b.price - a.price).slice(0, 8);
    const mine = S.teams[G.userId].squad;
    const valueScore = s => (s.p.ovr - 60) / Math.max(0.3, s.price / 100);
    const steal = sales.filter(s => s.p.ovr >= 78).sort((a, b) => valueScore(b) - valueScore(a))[0];
    const mySteal = mine.filter(s => s.p.ovr >= 72).sort((a, b) => valueScore(b) - valueScore(a))[0];
    const myBig = mine.slice().sort((a, b) => b.price - a.price)[0];
    $('#reviewPanel').innerHTML = `<h3>Auction review</h3>
      ${myBig ? `<p>💸 Top buy: <b>${pl(myBig.p)}</b> <b class="gold">${fmt(myBig.price)}</b></p>` : ''}
      ${mySteal ? `<p>🕵️ Best value: <b>${pl(mySteal.p)}</b> <span class="muted">${mySteal.p.ovr}</span> <b class="green-t">${fmt(mySteal.price)}</b></p>` : ''}
      ${steal ? `<p>💎 Steal: <b>${pl(steal.p)}</b> <span class="muted">${steal.p.ovr}</span> ${chip(steal.team)} ${fmt(steal.price)}</p>` : ''}
      <table><tr><th>Top buys</th><th>Team</th><th class="num">Price</th></tr>${top.slice(0, 5).map(s => `<tr><td>${pl(s.p)} <span class="muted">${s.p.ovr}</span></td><td>${chip(s.team)}</td><td class="num gold">${fmt(s.price)}</td></tr>`).join('')}</table>${teamBtns}`;
  }
  $$('#reviewPanel [data-tm]').forEach(b => b.onclick = () => showRoster(b.dataset.tm));
}
// a franchise's current squad (after the auction / trades)
function showRoster(id) {
  const T = G.teams.find(t => t.id === id);
  const rows = T.squad.slice().sort((a, b) => Trade.salary(T, b) - Trade.salary(T, a)).map(p => {
    const b = T.buys.find(x => x.p.id === p.id) || {};
    return `<tr><td>${flag(p)} ${pl(p)}</td><td>${roleShort(p)}</td><td class="num">${p.ovr}</td><td class="num">${fmt(b.price || p.base)}</td><td>${b.how === 'rtm' ? '<span class="tag rtm">RTM</span>' : b.how === 'fill' ? '<span class="muted">top-up</span>' : b.how === 'trade' ? `<span class="tag">🔁 ${b.from}</span>` : ''}</td></tr>`;
  }).join('');
  const c = catCounts(T.squad);
  modal(`<h2>${chip(id, 'lg')} ${esc(TBY[id].name)}</h2>
    <p class="muted">${id === G.userId ? 'Your franchise' : 'AI style: ' + esc(TBY[id].persona.label)} · Purse <b class="gold">${fmt(T.purse)}</b> · ${T.squad.length} players · ${T.squad.filter(p => p.ovs).length} overseas</p>
    <p class="muted">${Object.keys(c).map(k => `${CAT_LABEL[k]}: <b>${c[k]}</b>`).join(' · ')}</p>
    <div class="scroll"><table><tr><th>Player</th><th>Role</th><th class="num">OVR</th><th class="num">Salary</th><th></th></tr>${rows}</table></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button data-close>Close</button></div>`);
}

/* ---------------- Playing XI editor: XI, toss-aware impact plan, batting order, bowling plan ---------------- */
const shortName = p => { const w = p.name.split(' '); return w.length > 1 ? w[0][0] + ' ' + w.slice(1).join(' ') : p.name; };
const pool12 = sel => sel.xi.concat(sel.impact ? [sel.impact] : []);
// drop order/plan entries for players who are no longer in the XI + impact
function cleanSel(sel) {
  const ids = new Set(pool12(sel).map(p => p.id));
  if (sel.batOrder) { sel.batOrder = sel.batOrder.filter(id => ids.has(id)); if (!sel.batOrder.length) sel.batOrder = null; }
  if (sel.bowlPlan) { sel.bowlPlan = sel.bowlPlan.map(id => ids.has(id) ? id : null); if (sel.bowlPlan.every(x => x == null)) sel.bowlPlan = null; }
  if (sel.replaced && !sel.xi.includes(sel.replaced)) sel.replaced = null;
}
function impactPlanHTML(sel, plan) {
  if (!sel.impact) return '<div class="muted" style="font-size:13px">No Impact Player picked: the same XI bats and bowls.</div>';
  if (!plan || !plan.partner) return '<div class="muted" style="font-size:13px">Pick 11 players to see the impact plan.</div>';
  const n = p => `<b>${esc(p.name)}</b>`;
  const bf = plan.bf, bs = plan.bs;
  return `<div class="toss-plan">
    <div><span class="tp-h">🏏 Bat first</span> ${n(plan.flexBat)} starts and bats. ${bf.sub ? `At the break 🔁 ${n(bf.sub.in)} comes on to bowl for ${n(bf.sub.out)}.` : `<span class="muted">${esc(plan.flexBowl.name)} wouldn't improve the attack, so no swap.</span>`}</div>
    <div><span class="tp-h">🎯 Bowl first</span> ${n(plan.flexBowl)} starts and bowls. ${bs.sub ? `For the chase 🔁 ${n(bs.sub.in)} comes in for ${n(bs.sub.out)}.` : `<span class="muted">${esc(plan.flexBat.name)} wouldn't strengthen the batting, so no swap.</span>`}</div>
  </div>`;
}
// the squad the XI editor works on: mid-season it includes players on loan
function selTeam() {
  const tm = myTeam();
  if (!G.editSeason || !G.season) return tm;
  const side = G.season.teams[G.userId];
  return { id: tm.id, short: tm.short, name: tm.name, buys: tm.buys, squad: side.squad, get sel() { return tm.sel; }, set sel(v) { tm.sel = v; } };
}
const onLoan = p => G.editSeason && G.season ? G.season.loans.find(l => l.p === p && l.to === G.userId) : null;
function renderSelEditor() {
  const tm = selTeam(); const sel = tm.sel;
  cleanSel(sel);
  const order = { WK: 0, BAT: 1, AR: 2, BOWL: 3 };
  const squad = tm.squad.slice().sort((a, b) => order[a.role] - order[b.role] || b.ovr - a.ovr);
  const inXI = new Set(sel.xi.map(p => p.id));
  const price = id => (tm.buys.find(b => b.p.id === id) || {}).price || 0;
  const v = Engine.validateSelection(sel);
  const full = sel.xi.length === 11;
  const plan = full ? Engine.impactPlan(sel) : null;
  const bench = squad.filter(p => !inXI.has(p.id));
  const twelve = pool12(sel);
  const bo = Engine.battingOrder(twelve, sel.batOrder);
  const bowlers = twelve.filter(p => p.bt && p.bowl >= 40).sort((a, b) => b.bowlR - a.bowlR);
  const bp = sel.bowlPlan || Array(20).fill(null);
  const tally = new Map(); bp.forEach(id => { if (id != null) tally.set(id, (tally.get(id) || 0) + 1); });
  const batNote = p => {
    if (!plan || !plan.partner) return '';
    const a = plan.bf.bat.includes(p), b = plan.bs.bat.includes(p);
    return a && b ? '' : a ? '<span class="tag">bats if batting first</span>' : b ? '<span class="tag">bats only in a chase</span>' : '<span class="tag">swapped out</span>';
  };
  const ph = o => o < 6 ? 'pp' : o < 15 ? 'mid' : 'death';
  $('#selEditor').innerHTML = `
    <div class="row" style="margin-bottom:8px"><span>XI <b>${sel.xi.length}/11</b> · ✈ <b>${sel.xi.filter(p => p.ovs).length}/4</b></span><div class="spacer"></div><button class="small" id="autoXI">✨ Auto-pick</button></div>
    <div class="scroll" style="max-height:380px"><table class="sel-table">
      <tr><th>XI</th><th>Player</th><th>Role</th><th class="num">OVR</th><th class="num hide-m">Bat</th><th class="num hide-m">Bowl</th><th class="num hide-m">Salary</th></tr>
      ${squad.map(p => `<tr class="${inXI.has(p.id) ? 'inxi' : ''} ${sel.impact && sel.impact.id === p.id ? 'isimp' : ''}"><td><input type="checkbox" data-pid="${p.id}" ${inXI.has(p.id) ? 'checked' : ''} aria-label="Pick ${esc(p.name)}"></td>
        <td>${pl(p)} ${p.ovs ? '<span class="muted">✈</span>' : ''} ${sel.impact && sel.impact.id === p.id ? '<span class="tag rtm">IMPACT</span>' : ''}${plan && plan.partner === p ? '<span class="tag">⇄ flex</span>' : ''}${sel.captain && sel.captain.id === p.id ? '<span class="tag">C</span>' : ''}</td>
        <td>${roleShort(p)}</td><td class="num"><b>${p.ovr}</b></td><td class="num hide-m">${p.batR}</td><td class="num hide-m">${p.bt ? p.bowlR : '–'}</td><td class="num muted hide-m">${onLoan(p) ? `<span class="tag">loan · ${onLoan(p).from}</span>` : fmt(price(p.id))}</td></tr>`).join('')}
    </table></div>
    <div class="impact-box">
      <div class="row">
        <label>🔁 Impact sub <select id="impSel"><option value="">None</option>${bench.map(p => `<option value="${p.id}" ${sel.impact && sel.impact.id === p.id ? 'selected' : ''}>${esc(p.name)} (${roleShort(p)} ${p.ovr})</option>`).join('')}</select></label>
        <label>⇄ swaps with <select id="repSel"><option value="">Auto${plan && plan.partner && !sel.replaced ? ` (${esc(plan.partner.name)})` : ''}</option>${sel.xi.map(p => `<option value="${p.id}" ${sel.replaced && sel.replaced.id === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        <label>© Captain <select id="capSel">${sel.xi.map(p => `<option value="${p.id}" ${sel.captain && sel.captain.id === p.id ? 'selected' : ''}>${esc(p.name)}${p.tags.includes('CAP') ? ' ★' : ''}</option>`).join('')}</select></label>
      </div>
      ${impactPlanHTML(sel, plan)}
    </div>
    ${v.errs.length ? `<div class="errs" style="margin-top:8px">${v.errs.map(esc).join('<br>')}</div>` : ''}
    ${v.warn.length ? `<div class="warns" style="margin-top:8px">${v.warn.map(esc).join('<br>')}</div>` : ''}
    ${full ? `
    <details class="sel-sec" id="boDet" ${G.openBO ? 'open' : ''}><summary>🏏 Batting order <span class="muted">${sel.batOrder ? 'custom' : 'auto'}</span></summary>
      <ol class="order-list">${bo.map((p, i) => `<li><span class="n">${i + 1}</span><span class="nm">${esc(p.name)} <span class="muted">${roleShort(p)} · ${p.batR}</span> ${batNote(p)}</span>
        <button class="small mv" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(p.name)} up">↑</button><button class="small mv" data-dn="${i}" ${i === bo.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(p.name)} down">↓</button></li>`).join('')}</ol>
      <div class="row"><button class="small" id="boAuto" ${sel.batOrder ? '' : 'disabled'}>↺ Auto order</button><span class="muted" style="font-size:12px">Whoever sits out after the toss is skipped. The impact batter bats where you put him.</span></div>
    </details>
    <details class="sel-sec" id="bpDet" ${G.openBP ? 'open' : ''}><summary>🎯 Bowling plan <span class="muted">${sel.bowlPlan ? tally.size + ' bowlers planned' : 'auto'}</span></summary>
      <div class="plan-grid">${bp.map((id, o) => `<label class="ov ${ph(o)}"><span>${o + 1}</span><select data-ov="${o}" aria-label="Over ${o + 1}"><option value="">Auto</option>${bowlers.map(b => `<option value="${b.id}" ${id === b.id ? 'selected' : ''}>${esc(shortName(b))}</option>`).join('')}</select></label>`).join('')}</div>
      <div class="tally">${bowlers.map(b => `<span class="${(tally.get(b.id) || 0) > 4 ? 'red-t' : ''}">${esc(shortName(b))} <b>${tally.get(b.id) || 0}</b>/4</span>`).join('')}</div>
      <div class="row"><button class="small" id="bpAuto">✨ Suggest a plan</button><button class="small" id="bpClear" ${sel.bowlPlan ? '' : 'disabled'}>Clear (all auto)</button></div>
      <div class="muted" style="font-size:12px;margin-top:4px">Overs left on Auto are picked by your captain during the match. If a planned bowler isn't on the field or has just bowled, the captain picks someone else for that over.</div>
    </details>` : ''}`;
  $$('#selEditor input[type=checkbox]').forEach(cb => cb.onchange = () => {
    const p = tm.squad.find(x => x.id === +cb.dataset.pid);
    if (cb.checked) { if (sel.xi.length >= 11) { toast('XI is full. Untick someone first.'); cb.checked = false; return; } sel.xi.push(p); if (sel.impact && sel.impact.id === p.id) sel.impact = null; }
    else { sel.xi = sel.xi.filter(x => x.id !== p.id); if (sel.replaced && sel.replaced.id === p.id) sel.replaced = null; if (sel.captain && sel.captain.id === p.id) sel.captain = null; }
    if (!sel.captain && sel.xi.length) sel.captain = Engine.pickCaptain(sel.xi);
    renderSelEditor();
  });
  $('#impSel').onchange = e => { sel.impact = tm.squad.find(x => x.id === +e.target.value) || null; sel.replaced = null; renderSelEditor(); };
  $('#repSel').onchange = e => { sel.replaced = sel.xi.find(x => x.id === +e.target.value) || null; renderSelEditor(); };
  $('#capSel').onchange = e => { sel.captain = sel.xi.find(x => x.id === +e.target.value) || null; renderSelEditor(); };
  $('#autoXI').onclick = () => { tm.sel = Engine.autoSelect(tm.squad); renderSelEditor(); };
  if (!full) return;
  $('#boDet').ontoggle = e => { G.openBO = e.target.open; };
  $('#bpDet').ontoggle = e => { G.openBP = e.target.open; };
  const move = (i, d) => { const ids = bo.map(p => p.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; sel.batOrder = ids; renderSelEditor(); };
  $$('#selEditor [data-up]').forEach(b => b.onclick = () => move(+b.dataset.up, -1));
  $$('#selEditor [data-dn]').forEach(b => b.onclick = () => move(+b.dataset.dn, 1));
  $('#boAuto').onclick = () => { sel.batOrder = null; renderSelEditor(); };
  $$('#selEditor [data-ov]').forEach(s => s.onchange = () => {
    const plan2 = (sel.bowlPlan || Array(20).fill(null)).slice();
    plan2[+s.dataset.ov] = s.value === '' ? null : +s.value;
    sel.bowlPlan = plan2.every(x => x == null) ? null : plan2;
    renderSelEditor();
  });
  $('#bpAuto').onclick = () => { sel.bowlPlan = Engine.autoBowlPlan(tm); renderSelEditor(); };
  $('#bpClear').onclick = () => { sel.bowlPlan = null; renderSelEditor(); };
}

/* =====================================================================
   SEASON HUB
   ===================================================================== */
G.tab = 'results';
function renderSeason() {
  G.screen = 'season'; autosave();
  const S = G.season;
  if (S.phase === 'done') return renderEnd();
  if (S.news && S.news.length > (G.newsSeen || 0)) { const fresh = S.news.slice(G.newsSeen || 0); G.newsSeen = S.news.length; setTimeout(() => { if (G.screen === 'season') toast(fresh.map(x => esc(x.txt)).join('<br>'), 4500); }, 3200); }
  const fx = Season.nextFixture(S);
  const st = Season.standings(S);
  const myRow = S.table[G.userId];
  const pos = st.findIndex(r => r.id === G.userId) + 1;
  setTop(`${chip(G.userId)} <span class="muted">IPL ${S.year}</span> <span><b>${myRow.w}-${myRow.l}</b> · ${Season.ordinal(pos)}</span>`);
  const mine = fx && (fx.home === G.userId || fx.away === G.userId);
  const venue = fx ? (fx.stage === 'League' || fx.stage === 'Qualifier 1' || fx.stage === 'Eliminator' ? TBY[fx.home].venue : Season.FINAL_VENUE.venue) : '';
  const userAlive = S.phase === 'league' || (S.final4.includes(G.userId) && !S.playoffs.some(f => f.result && f.result.loser === G.userId && f.stage !== 'Qualifier 1'));
  $('#screen').innerHTML = `
  <div class="wrap"><div class="grid2">
    <div>
      <div class="panel"><h3>${S.phase === 'league' ? `League stage · Match ${fx.no} of 70` : '🏆 Playoffs'}</h3>
        <div class="matchcard">
          <div class="row">${chip(fx.home, 'lg')} <b>${esc(TBY[fx.home].name)}</b></div><div class="vs">VS</div>
          <div class="row">${chip(fx.away, 'lg')} <b>${esc(TBY[fx.away].name)}</b></div></div>
        <div class="muted" style="text-align:center">${fx.stage !== 'League' ? `<b class="gold">${fx.stage}</b> · ` : ''}🏟️ ${esc(venue)}</div>
        ${newsHTML(S)}
        <div class="row" style="justify-content:center;margin-top:12px">
          ${mine ? `<button class="primary" id="watchBtn">▶ Watch</button><button id="quickBtn">⚡ Result</button>` : `<button class="primary" id="quickBtn">⚡ Play</button>`}
          <button id="toMineBtn">⏩ My next match</button>
          <button id="editXIBtn">✏️ XI</button>
          ${S.phase === 'league' ? '<button id="endLeagueBtn">⏭ Sim league</button>' : '<button id="endAllBtn">⏭ Sim to Final</button>'}
        </div>
        ${S.phase === 'league' ? `<div class="loanbar">${Season.loanWindow(S) ? `🤝 <b>Loan window open</b> until after match ${Season.LOAN.close} <button class="small green" id="loanBtn">Borrow a player</button>` : S.idx < Season.LOAN.open ? `<span class="muted">🤝 Mid-season loan window opens after match ${Season.LOAN.open}</span>` : '<span class="muted">🤝 Loan window closed for this season</span>'}</div>` : ''}
        ${!userAlive && S.phase === 'playoffs' ? '<p class="muted" style="text-align:center">You are out.</p>' : ''}
      </div>
      <div class="panel" style="margin-top:14px">
        <div class="tabs">${[['results', 'Results'], ['stats', 'Caps & stats'], ['mine', 'My squad'], ['fixtures', 'Fixtures']].map(([k, l]) => `<button class="small ${G.tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
        <div id="tabBody"></div>
      </div>
    </div>
    <div>
      <div class="panel"><h3>Points table</h3>${tableHTML(S)}</div>
      <div class="panel" style="margin-top:14px"><h3>Caps</h3>${capsMini(S)}</div>
    </div>
  </div></div>`;
  // a second press (e.g. Enter on a still-focused button) must not start another match or sim on top of an open one
  if (mine) $('#watchBtn').onclick = () => { if (modalOpen()) return; const r = Season.playNext(S, true); watchMatch(r.res, () => renderSeason()); };
  $('#quickBtn').onclick = () => { if (modalOpen()) return; const r = Season.playNext(S, true); if (mine) resultToast(r.res); renderSeason(); };
  $('#editXIBtn').onclick = openXIModal;
  if ($('#loanBtn')) $('#loanBtn').onclick = openLoans;
  $$('tr[data-team]').forEach(tr => tr.onclick = () => showSeasonTeam(tr.dataset.team));
  $('#toMineBtn').onclick = () => { if (modalOpen()) return; simUntil(() => { const f = Season.nextFixture(S); return !f || f.home === G.userId || f.away === G.userId; }, 'To your next match'); };
  if ($('#endLeagueBtn')) $('#endLeagueBtn').onclick = () => modalOpen() || simUntil(() => S.phase !== 'league', 'Simulating the league');
  if ($('#endAllBtn')) $('#endAllBtn').onclick = () => modalOpen() || simUntil(() => S.phase === 'done', 'Simulating to the Final');
  $$('[data-tab]').forEach(b => b.onclick = () => { G.tab = b.dataset.tab; renderSeason(); });
  renderTab();
}
// season sim with a live feed: results tick in, the table moves, you can stop at any time
function simUntil(stop, label) {
  const S = G.season; let cancel = false, n = 0, w = 0, l = 0;
  const feed = [];
  modal(`<div class="ssim"><div class="row"><h2 style="margin:0">⏩ ${esc(label || 'Simulating')}</h2><div class="spacer"></div><button class="small" id="ssFast">⚡ Instant</button><button class="small danger" id="ssStop">⏹ Stop</button></div>
    <div class="sim-prog" style="margin:10px 0"><i id="ssProg"></i></div><div class="muted" id="ssInfo"></div>
    <div class="grid2 even" style="margin-top:10px"><div class="ss-feed" id="ssFeed"></div><div id="ssTable"></div></div></div>`, { wide: true, locked: true });
  let delay = 70;
  $('#ssStop').onclick = () => { cancel = true; };
  $('#ssFast').onclick = () => { delay = 0; $('#ssFast').disabled = true; };
  const played = () => S.results.length;
  const draw = () => {
    const pct = Math.min(100, played() / 74 * 100);
    $('#ssProg').style.width = pct.toFixed(1) + '%';
    const row = S.table[G.userId], pos = Season.standings(S).findIndex(r => r.id === G.userId) + 1;
    $('#ssInfo').innerHTML = `${S.phase === 'league' ? `League match ${Math.min(70, S.idx)} of 70` : S.phase === 'playoffs' ? '🏆 Playoffs' : 'Season complete'} · ${chip(G.userId)} ${row.w}W ${row.l}L · ${Season.ordinal(pos)}${n ? ` · this sim: <b>${w}W ${l}L</b>` : ''}`;
    $('#ssFeed').innerHTML = feed.slice(0, 12).map(r => {
      const mine = r.home === G.userId || r.away === G.userId, won = r.winner === G.userId;
      return `<div class="result ${mine ? 'mine' : ''}"><span class="no">${r.stage === 'League' ? '#' + r.no : esc(r.stage.replace('Qualifier', 'Q').replace('Eliminator', 'ELIM'))}</span>${chip(r.inn[0].team)} ${r.inn[0].runs}/${r.inn[0].wk} <span class="muted">v</span> ${chip(r.inn[1].team)} ${r.inn[1].runs}/${r.inn[1].wk}<span class="spacer"></span>${mine ? `<b class="${won ? 'green-t' : 'red-t'}">${won ? 'W' : 'L'}</b>` : `<b>${r.winner}</b>`}</div>`;
    }).join('');
    $('#ssTable').innerHTML = tableHTML(S);
  };
  const done = () => {
    closeModal();
    if (n) toast(`⏩ Simmed ${n} match${n > 1 ? 'es' : ''}${w + l ? ` · you went <b>${w}-${l}</b>` : ''}`, 3200);
    renderSeason();
  };
  const playOne = () => {
    const r = Season.playNext(S, true);
    if (r) { n++; feed.unshift(r.res); if (r.res.home === G.userId || r.res.away === G.userId) { if (r.res.winner === G.userId) w++; else l++; } }
    return r;
  };
  // every match is followed by the stop check, so "my next match" never runs past it (also in instant mode)
  const tick = () => {
    const batch = delay === 0 ? 6 : 1;
    for (let k = 0; k < batch; k++) {
      const r = playOne();
      if (!r || stop() || S.phase === 'done' || cancel) { draw(); setTimeout(done, cancel || delay === 0 ? 0 : 450); return; }
    }
    draw(); setTimeout(tick, delay);
  };
  draw(); setTimeout(tick, 120);
}
function newsHTML(S) {
  if (!Season.teamNews) return '';
  const n = Season.teamNews(S, G.userId);
  const bits = [];
  if (n.inj.length) bits.push(`🚑 ${n.inj.map(x => `${esc(x.p.name)} <span class="muted">(${x.n})</span>`).join(', ')}`);
  if (n.hot.length) bits.push(`🔥 ${n.hot.map(p => esc(p.name)).join(', ')}`);
  if (n.cold.length) bits.push(`🥶 ${n.cold.map(p => esc(p.name)).join(', ')}`);
  const fx = Season.nextFixture(S), opp = fx && (fx.home === G.userId ? fx.away : fx.away === G.userId ? fx.home : null);
  const barred = (S.loans || []).filter(l => l.to === G.userId && l.from === opp);
  if (barred.length) bits.push(`🤝 ${barred.map(l => esc(l.p.name)).join(', ')} can't play against ${opp}, his parent team (loan rule)`);
  return bits.length ? `<div class="news">${bits.map(b => `<div>${b}</div>`).join('')}</div>` : '';
}
function resultToast(res) {
  const won = res.winner === G.userId;
  toast(`${won ? '✅ WIN' : '❌ LOSS'} · ${chip(res.home)} vs ${chip(res.away)} · ${esc(TBY[res.winner].short)} ${esc(res.margin)}`, 3000);
}

function tableHTML(S) {
  const st = Season.standings(S);
  return `<div class="scroll"><table><tr><th>#</th><th>Team</th><th class="num">P</th><th class="num">W</th><th class="num">L</th><th class="num">Pts</th><th class="num">NRR</th><th>Form</th></tr>
  ${st.map((r, i) => `<tr data-team="${r.id}" style="cursor:pointer" class="${r.id === G.userId ? 'me' : ''} ${i < 4 ? 'q' : ''}"><td>${i + 1}</td><td>${chip(r.id)}</td><td class="num">${r.p}</td><td class="num">${r.w}</td><td class="num">${r.l}</td><td class="num"><b>${r.pts}</b></td><td class="num">${(Season.nrr(r) >= 0 ? '+' : '') + Season.nrr(r).toFixed(3)}</td><td class="form">${r.form.slice(-5).map(f => `<span class="${f}">${f}</span>`).join('')}</td></tr>`).join('')}
  </table></div>`;
}
function capsMini(S) {
  const r = Season.leaders(S, 'runs', 3), w = Season.leaders(S, 'wkts', 3);
  if (!r.length) return '<div class="muted">No matches played yet.</div>';
  return `<div class="grid2 even">
    <div><b style="color:var(--orange)">🟠 Orange Cap</b>${r.map(s => `<div style="font-size:13px">${chip(s.team)} ${pl(s.p)} <b>${s.r}</b></div>`).join('')}</div>
    <div><b style="color:var(--purple)">🟣 Purple Cap</b>${w.map(s => `<div style="font-size:13px">${chip(s.team)} ${pl(s.p)} <b>${s.wk}</b></div>`).join('')}</div></div>`;
}

function scoreStr(inn) { return `${inn.runs}/${inn.wk} <span class="muted">(${oversStr(inn.balls)})</span>`; }
function renderTab() {
  const S = G.season; const el = $('#tabBody');
  if (G.tab === 'results') {
    const rs = S.results.slice().reverse();
    el.innerHTML = rs.length ? `<div class="scroll" style="max-height:480px">${rs.map((r, i) => `
      <div class="result ${r.home === G.userId || r.away === G.userId ? 'mine' : ''}" data-ri="${S.results.length - 1 - i}">
        <span class="no">${r.stage === 'League' ? '#' + r.no : r.stage.replace('Qualifier', 'Q').replace('Eliminator', 'ELIM')}</span>
        ${chip(r.inn[0].team)} ${scoreStr(r.inn[0])} <span class="muted">v</span> ${chip(r.inn[1].team)} ${scoreStr(r.inn[1])}
        <span class="spacer"></span><span><b>${r.winner}</b> ${esc(r.margin)}</span></div>`).join('')}</div>` : '<div class="muted">No results yet. Play the first match!</div>';
    $$('[data-ri]', el).forEach(d => d.onclick = () => showScorecard(S.results[+d.dataset.ri]));
  } else if (G.tab === 'stats') {
    el.innerHTML = statsHTML(S);
  } else if (G.tab === 'mine') {
    const tm = G.season.teams[G.userId];
    const rows = tm.squad.map(p => S.stats.get(p.id)).sort((a, b) => Season.mvpPts(b) - Season.mvpPts(a));
    el.innerHTML = `<div class="scroll"><table><tr><th>Player</th><th class="num">M</th><th class="num">Runs</th><th class="num">SR</th><th class="num">HS</th><th class="num">Wkts</th><th class="num">Econ</th><th class="num">POTM</th></tr>
      ${rows.map(s => `<tr><td>${flag(s.p)} ${pl(s.p)} ${tm.sel.xi.some(x => x.id === s.p.id) ? '' : tm.sel.impact && tm.sel.impact.id === s.p.id ? '<span class="tag rtm">IMP</span>' : '<span class="muted">bench</span>'}</td><td class="num">${s.m}</td><td class="num">${s.r}</td><td class="num">${s.b ? (s.r / s.b * 100).toFixed(1) : '–'}</td><td class="num">${s.inns ? s.hs + (s.hsNo ? '*' : '') : '–'}</td><td class="num">${s.wk}</td><td class="num">${s.bb ? (s.rc / s.bb * 6).toFixed(2) : '–'}</td><td class="num">${s.motm}</td></tr>`).join('')}</table></div>`;
  } else {
    const all = S.fixtures.concat(S.playoffs);
    el.innerHTML = `<div class="scroll" style="max-height:480px">${all.filter(f => !f.result).map(f => `<div class="result ${f.home === G.userId || f.away === G.userId ? 'mine' : ''}"><span class="no">${f.stage === 'League' ? '#' + f.no : f.stage}</span>${chip(f.home)} <span class="muted">v</span> ${chip(f.away)} <span class="muted">· ${esc(f.stage === 'League' ? TBY[f.home].venue : '')}</span></div>`).join('') || '<div class="muted">All fixtures played.</div>'}</div>`;
  }
}

function statsHTML(S, big) {
  const n = big ? 10 : 10;
  const runs = Season.leaders(S, 'runs', n), wk = Season.leaders(S, 'wkts', n), six = Season.leaders(S, 'sixes', 5), mvp = Season.leaders(S, 'mvp', 5);
  if (!runs.length) return '<div class="muted">No stats yet.</div>';
  return `
    <h3 style="color:var(--orange)">🟠 Orange Cap</h3><div class="scroll"><table><tr><th>Player</th><th class="num">Inns</th><th class="num">Runs</th><th class="num">Avg</th><th class="num">SR</th><th class="num">HS</th><th class="num">50/100</th><th class="num">6s</th></tr>
    ${runs.map(s => `<tr class="${s.team === G.userId ? 'me' : ''}"><td>${chip(s.team)} ${pl(s.p)}</td><td class="num">${s.inns}</td><td class="num"><b>${s.r}</b></td><td class="num">${(s.r / Math.max(1, s.inns - s.no)).toFixed(1)}</td><td class="num">${(s.r / Math.max(1, s.b) * 100).toFixed(1)}</td><td class="num">${s.hs}${s.hsNo ? '*' : ''}</td><td class="num">${s.f50}/${s.f100}</td><td class="num">${s.f6}</td></tr>`).join('')}</table></div>
    <h3 style="color:var(--purple);margin-top:14px">🟣 Purple Cap</h3><div class="scroll"><table><tr><th>Player</th><th class="num">Overs</th><th class="num">Wkts</th><th class="num">Avg</th><th class="num">Econ</th><th class="num">Best</th></tr>
    ${wk.map(s => `<tr class="${s.team === G.userId ? 'me' : ''}"><td>${chip(s.team)} ${pl(s.p)}</td><td class="num">${oversStr(s.bb)}</td><td class="num"><b>${s.wk}</b></td><td class="num">${(s.rc / s.wk).toFixed(1)}</td><td class="num">${(s.rc / s.bb * 6).toFixed(2)}</td><td class="num">${s.best ? s.best.w + '/' + s.best.r : ''}</td></tr>`).join('')}</table></div>
    <div class="grid2 even" style="margin-top:14px">
      <div><h3>💥 Most sixes</h3>${six.map(s => `<div style="font-size:13px">${chip(s.team)} ${pl(s.p)} <b>${s.f6}</b></div>`).join('')}</div>
      <div><h3>⭐ MVP points</h3>${mvp.map(s => `<div style="font-size:13px">${chip(s.team)} ${pl(s.p)} <b>${s.mvp}</b></div>`).join('')}</div></div>`;
}

/* ---------------- Scorecard ---------------- */
// team colour that reads on the dark background
const tint = id => { const t = TBY[id]; const n = parseInt(t.color.slice(1), 16); const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); return lum < 70 ? t.fg : t.color; };
// runs per over for both innings; wickets as dots on top
function manhattanSVG(inns) {
  const W = 20, H = 110, bw = 7, gap = 6, slot = bw * 2 + gap;
  const max = Math.max(18, ...inns.flatMap(i => i.overs.map(x => x || 0)));
  const y = v => H - 14 - (v / max) * (H - 30);
  let g = '';
  for (let o = 0; o < W; o++) {
    inns.forEach((inn, k) => {
      const r = inn.overs[o]; if (r == null) return;
      const x = 22 + o * slot + k * bw;
      g += `<rect x="${x}" y="${y(r).toFixed(1)}" width="${bw - 1}" height="${(H - 14 - y(r)).toFixed(1)}" rx="1.5" fill="${tint(inn.team)}" opacity="${k ? 0.85 : 1}"><title>${inn.team} over ${o + 1}: ${r} run${r === 1 ? '' : 's'}${inn.wks[o] ? `, ${inn.wks[o]} wkt` : ''}</title></rect>`;
      for (let w = 0; w < (inn.wks[o] || 0); w++) g += `<circle cx="${x + (bw - 1) / 2}" cy="${(y(r) - 5 - w * 7).toFixed(1)}" r="2.6" fill="var(--red)"/>`;
    });
    if (o % 5 === 4 || o === 0) g += `<text x="${22 + o * slot + bw}" y="${H - 2}" text-anchor="middle" class="ax">${o + 1}</text>`;
  }
  for (const v of [6, 12, 18].filter(v => v <= max)) g += `<line x1="18" x2="${22 + W * slot}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="14" y="${y(v) + 3}" text-anchor="end" class="ax">${v}</text>`;
  const legend = inns.map(i => `<span><i style="background:${tint(i.team)}"></i>${i.team}</span>`).join('');
  return `<div class="manhattan"><svg viewBox="0 0 ${24 + W * slot} ${H}" role="img" aria-label="Runs per over">${g}</svg><div class="mh-leg">${legend}<span><i class="wk"></i>wicket</span></div></div>`;
}
function overSeries(inn) {
  const overs = [], wks = [];
  let start = 0, ov = -1;
  for (const l of inn.log) {
    if (l.ov !== ov) { ov = l.ov; start = overs.length ? overs.reduce((a, b) => a + b, 0) : 0; }
    overs[l.ov] = l.runs - start;
    if (l.ev === 'W') wks[l.ov] = (wks[l.ov] || 0) + 1;
  }
  return { team: inn.team, overs, wks };
}
function scorecardHTML(res) {
  const inns = res.inn.map(inn => {
    const batted = inn.bat.filter(c => c.batted);
    const dnb = inn.bat.filter(c => !c.batted).map(c => esc(c.p.name));
    const sub = res.impact && res.impact[inn.team];
    return `<h3 style="margin-top:14px">${chip(inn.team, 'lg')} ${inn.runs}/${inn.wk} <span class="muted">(${oversStr(inn.balls)} ov · RR ${(inn.runs / Math.max(1, inn.balls) * 6).toFixed(2)})</span></h3>
    ${sub ? `<div class="muted" style="font-size:12px">🔁 Impact Player: <b>${esc(sub.in.name)}</b> came in for ${esc(sub.out.name)}</div>` : ''}
    <div class="scroll"><table class="scorecard"><tr><th>Batter</th><th></th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th></tr>
    ${batted.map(c => `<tr><td>${esc(c.p.name)}</td><td class="how">${c.out ? esc(c.out) : '<b class="green-t">not out</b>'}</td><td class="num"><b>${c.r}</b></td><td class="num">${c.b}</td><td class="num">${c.f4}</td><td class="num">${c.f6}</td><td class="num">${c.b ? (c.r / c.b * 100).toFixed(1) : '-'}</td></tr>`).join('')}
    <tr><td>Extras</td><td></td><td class="num">${inn.extras}</td><td colspan="4"></td></tr></table></div>
    ${dnb.length ? `<div class="muted" style="font-size:12px">Did not bat: ${dnb.join(', ')}</div>` : ''}
    ${inn.fow.length ? `<div class="muted" style="font-size:12px">FOW: ${inn.fow.map(f => `${f.runs}-${f.wk} (${esc(f.p)}, ${f.ov})`).join(', ')}</div>` : ''}
    <div class="scroll"><table class="scorecard" style="margin-top:6px"><tr><th>Bowler</th><th class="num">O</th><th class="num">R</th><th class="num">W</th><th class="num">Econ</th><th class="num">Dots</th></tr>
    ${inn.bowl.map(b => `<tr><td>${esc(b.p.name)}</td><td class="num">${oversStr(b.balls)}</td><td class="num">${b.r}</td><td class="num"><b>${b.w}</b></td><td class="num">${b.balls ? (b.r / b.balls * 6).toFixed(2) : '-'}</td><td class="num">${b.dots}</td></tr>`).join('')}</table></div>`;
  }).join('');
  const so = res.superOver ? `<p class="gold">⚡ Super Over: ${res.superOver.map(([a, b]) => `${a.short} ${a.runs}/${a.wk} v ${b.short} ${b.runs}/${b.wk}`).join(' · then ')}</p>` : '';
  const mh = res.inn[0].log && res.inn[0].log.length ? manhattanSVG(res.inn.map(overSeries)) : '';
  return `<h2>${res.stage === 'League' ? 'Match ' + res.no : res.stage}: ${chip(res.home, 'lg')} vs ${chip(res.away, 'lg')}</h2>
    <div class="muted">🏟️ ${esc(res.venue)} · Toss: ${res.toss.winner} chose to ${res.toss.choice}${res.pitchNote ? ` · ${res.pitchNote}` : ''}${res.dew && res.dew !== 'none' ? ` · 💧 ${res.dew} dew` : ''}</div>
    <p><b>${esc(TBY[res.winner].name)}</b> ${esc(res.margin)} · Player of the Match: <b class="gold">${esc(res.motm ? res.motm.name : '-')}</b></p>${so}${mh}${inns}`;
}
function showScorecard(res) {
  modal(scorecardHTML(res) + `<div class="row" style="justify-content:flex-end;margin-top:12px"><button data-close>Close</button></div>`, { wide: true });
}

/* ---------------- Live match centre ---------------- */
// chance that the side batting first wins, from the score, the wickets and the balls left
const WKF = [1.12, 1.08, 1.03, 0.97, 0.9, 0.8, 0.68, 0.55, 0.42, 0.3];
function winProb(res, k, s, target) {
  if (k === 0) {
    if (!s.started) return 0.5;
    const bl = 120 - s.balls, proj = s.runs + (s.wk >= 10 ? 0 : bl / 6 * 9.1 * WKF[Math.min(9, s.wk)]);
    return 1 / (1 + Math.exp(-(proj - (res.par || 186)) / 24));
  }
  const need = target - s.runs, bl = 120 - s.balls;
  if (need <= 0) return 0;
  if (s.wk >= 10 || bl <= 0) return 1;
  const exp = bl / 6 * 9.3 * WKF[Math.min(9, s.wk)];
  return 1 - 1 / (1 + Math.exp(-(exp - need) / (6 + bl * 0.1)));
}
function watchMatch(res, after) {
  const evs = [];
  res.inn.forEach((inn, k) => { evs.push({ k, innStart: true }); inn.log.forEach(l => evs.push({ k, l })); evs.push({ k, innEnd: true }); });
  let i = 0, timer = null, speed = 320, finished = false, paused = false, tab = 'comm';
  const blank = () => ({ runs: 0, wk: 0, balls: 0, started: false, overs: [], wks: [], ovStart: 0, bat: new Map(), bowl: new Map(), f4: 0, f6: 0 });
  const st = [blank(), blank()];
  let cur = { k: 0, s: null, n: null, bw: null, pt: null, over: [], ov: -1 };
  const target = res.inn[0].runs + 1;
  const mile = new Set();
  const team = k => res.inn[k].team, opp = k => res.inn[1 - k].team;
  modal(`<div class="mc">
    <div class="mc-top"><h2>${res.stage === 'League' ? 'Match ' + res.no : esc(res.stage)}</h2><span class="muted mc-venue">🏟️ ${esc(res.venue)}</span><div class="spacer"></div>
      <div class="seg">${[['Slow', 900], ['Normal', 320], ['Fast', 90], ['Turbo', 12]].map(([l, v]) => `<button class="small mspd ${v === speed ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>
      <button class="small" id="mcPause">⏸</button></div>
    <div class="mc-cond">🪙 ${res.toss.winner} won the toss and chose to ${res.toss.choice}${res.pitchNote ? ` · 🏏 ${res.pitchNote}` : ''}${res.dew && res.dew !== 'none' ? ` · 💧 ${res.dew} dew expected` : ''}</div>
    <div class="mc-board" id="mcScore"></div>
    <div class="mc-eq" id="mcEq"></div>
    <div class="wp" id="mcWP"></div>
    <div class="mc-mid"><div class="panel" id="mcBat"></div><div class="panel" id="mcBowl"></div></div>
    <div class="mc-over"><span class="muted">This over</span><div class="balls" id="mcBalls"></div></div>
    <div class="row mc-skip"><button class="small" id="mcOver">⏭ End of over</button><button class="small" id="mcInn">⏭ End of innings</button><button class="small danger" id="mcSkip">⏭ Result</button></div>
    <div class="tabs mc-tabs">${[['comm', '🎙️ Commentary'], ['card', '📋 Scorecard'], ['graph', '📊 Manhattan'], ['xi', '👥 XIs']].map(([k, l]) => `<button class="small ${k === tab ? 'on' : ''}" data-mt="${k}">${l}</button>`).join('')}</div>
    <div class="comm" id="mcComm"></div><div id="mcPane" class="mc-pane hidden"></div>
    <div id="mcEnd"></div><div class="flash hidden" id="mcFlash"></div></div>`, { wide: true, locked: true });
  $$('.mspd').forEach(b => b.onclick = () => { speed = +b.dataset.v; $$('.mspd').forEach(x => x.classList.toggle('on', x === b)); });
  const resume = () => { if (!paused && !finished) { clearTimeout(timer); step(); } };
  $('#mcPause').onclick = () => { paused = !paused; $('#mcPause').textContent = paused ? '▶' : '⏸'; $('#mcPause').classList.toggle('on', paused); resume(); };
  const jump = until => { clearTimeout(timer); while (i < evs.length) { const e = evs[i++]; apply(e, true); if (until(e)) break; } draw(); if (i >= evs.length) finish(); else if (!paused) timer = setTimeout(step, Math.max(speed, 400)); };
  $('#mcOver').onclick = () => jump(e => e.innEnd || (e.l && e.l.ev === 'end'));
  $('#mcInn').onclick = () => jump(e => e.innEnd);
  $('#mcSkip').onclick = () => { paused = false; jump(() => false); };
  $$('[data-mt]').forEach(b => b.onclick = () => { tab = b.dataset.mt; $$('[data-mt]').forEach(x => x.classList.toggle('on', x === b)); drawPane(); });

  function teamBox(k) {
    const inn = res.inn[k], s = st[k], id = inn.team;
    return `<div class="mc-team ${cur.k === k && !finished ? 'batting' : ''}" style="--tc:${tint(id)}">${chip(id, 'lg')}
      <div><div class="sc">${s.started ? `${s.runs}/${s.wk}` : '—'}</div><div class="muted">${s.started ? `${oversStr(s.balls)} ov · RR ${(s.runs / Math.max(1, s.balls) * 6).toFixed(2)}` : k === 1 && st[0].started ? 'Yet to bat' : 'Yet to bat'}</div></div></div>`;
  }
  function draw() {
    $('#mcScore').innerHTML = teamBox(0) + teamBox(1);
    const s = st[cur.k];
    let eq = '';
    if (!finished && cur.k === 0 && s.done) eq = `<b>Innings break</b> · ${chip(team(1))} need <b class="gold">${target}</b> to win`;
    else if (!finished && s.started) {
      if (cur.k === 1) {
        const need = target - s.runs, bl = 120 - s.balls;
        eq = need > 0 ? `${team(1)} need <b class="gold">${need}</b> off <b class="gold">${bl}</b> · RRR <b>${(need / Math.max(1, bl) * 6).toFixed(2)}</b>` : '';
      } else {
        const crr = s.runs / Math.max(1, s.balls) * 6;
        eq = `CRR <b>${crr.toFixed(2)}</b> · Projected <b>${Math.round(s.runs + (120 - s.balls) / 6 * crr)}</b>${s.balls >= 30 ? ` <span class="muted">(par ${res.par || 186})</span>` : ''}`;
      }
    }
    $('#mcEq').innerHTML = eq;
    const pA = finished ? (res.winner === team(0) ? 1 : 0) : winProb(res, cur.k, s, target);
    $('#mcWP').innerHTML = `<span>${chip(team(0))} ${Math.round(pA * 100)}%</span><div class="wpbar"><i style="width:${(pA * 100).toFixed(1)}%;background:${tint(team(0))}"></i><i style="width:${(100 - pA * 100).toFixed(1)}%;background:${tint(team(1))}"></i></div><span>${Math.round((1 - pA) * 100)}% ${chip(team(1))}</span>`;
    if (cur.s) {
      const b = (x, on) => x ? `<div class="mc-bt ${on ? 'on' : ''}"><span>${on ? '🏏' : ''} <b>${esc(x[0])}</b>${x[3] === true && on ? ' <span class="red-t">OUT</span>' : on ? '*' : ''}</span><span class="fig"><b>${x[1]}</b> (${x[2]}) <span class="muted">${on ? `${x[4] || 0}×4 ${x[5] || 0}×6` : `${x[3] || 0}×4 ${x[4] || 0}×6`} · SR ${x[2] ? (x[1] / x[2] * 100).toFixed(0) : '–'}</span></span></div>` : '';
      $('#mcBat').innerHTML = `<h3>At the crease</h3>${b(cur.s, true)}${b(cur.n, false)}${cur.pt ? `<div class="muted" style="font-size:12px;margin-top:4px">Partnership <b>${cur.pt[0]}</b> (${cur.pt[1]})</div>` : ''}`;
      const bw = cur.bw;
      $('#mcBowl').innerHTML = `<h3>Bowling</h3><div class="mc-bt on"><span>🎯 <b>${esc(bw[0])}</b></span><span class="fig"><b>${oversStr(bw[1])}-${bw[2]}-${bw[3]}</b> <span class="muted">econ ${bw[1] ? (bw[2] / bw[1] * 6).toFixed(2) : '–'}${bw[4] != null ? ` · ${bw[4]} dots` : ''}</span></span></div>
        ${(() => { const others = Array.from(st[cur.k].bowl.entries()).filter(([n]) => n !== bw[0]).sort((a, b) => b[1].w - a[1].w || a[1].r - b[1].r).slice(0, 2); return others.map(([n, f]) => `<div class="mc-bt"><span>${esc(n)}</span><span class="fig">${oversStr(f.balls)}-${f.r}-${f.w}</span></div>`).join(''); })()}`;
    }
    $('#mcBalls').innerHTML = cur.over.map(b => `<span class="ball ${b.c}">${b.t}</span>`).join('');
    if (tab !== 'comm') drawPane();
  }
  function drawPane() {
    const c = $('#mcComm'), p = $('#mcPane');
    c.classList.toggle('hidden', tab !== 'comm'); p.classList.toggle('hidden', tab === 'comm');
    if (tab === 'graph') p.innerHTML = manhattanSVG(st.filter(x => x.started).map((x, k) => ({ team: team(k), overs: x.overs, wks: x.wks })));
    else if (tab === 'card') p.innerHTML = st.map((x, k) => !x.started ? '' : `<h3 style="margin-top:6px">${chip(team(k))} ${x.runs}/${x.wk} <span class="muted">(${oversStr(x.balls)})</span></h3>
      <div class="scroll"><table class="scorecard"><tr><th>Batter</th><th></th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th></tr>
      ${Array.from(x.bat.entries()).map(([n, b]) => `<tr><td>${esc(n)}</td><td class="how">${b.out ? esc(b.out) : '<b class="green-t">not out</b>'}</td><td class="num"><b>${b.r}</b></td><td class="num">${b.b}</td><td class="num">${b.f4}</td><td class="num">${b.f6}</td></tr>`).join('')}</table></div>
      <div class="scroll"><table class="scorecard"><tr><th>Bowler</th><th class="num">O</th><th class="num">R</th><th class="num">W</th><th class="num">Econ</th></tr>
      ${Array.from(x.bowl.entries()).map(([n, b]) => `<tr><td>${esc(n)}</td><td class="num">${oversStr(b.balls)}</td><td class="num">${b.r}</td><td class="num"><b>${b.w}</b></td><td class="num">${b.balls ? (b.r / b.balls * 6).toFixed(2) : '–'}</td></tr>`).join('')}</table></div>`).join('');
    else if (tab === 'xi') p.innerHTML = `<div class="grid2 even">${[0, 1].map(k => { const id = team(k), sub = res.impact && res.impact[id], xi = (res.xi && res.xi[id]) || [];
      const order = (res.batOrder && res.batOrder[id]) || xi;
      return `<div><h3>${chip(id)} ${k === 0 ? 'batting first' : 'chasing'}</h3>${order.map((p, j) => `<div style="font-size:13px">${j + 1}. ${esc(p.name)} <span class="muted">${roleShort(p)}</span>${sub && sub.in === p ? ' <span class="tag rtm">IMPACT</span>' : ''}</div>`).join('')}
        ${sub ? `<div class="muted" style="font-size:12px;margin-top:4px">🔁 ${esc(sub.in.name)} ${k === 0 ? 'comes on to bowl' : 'comes in to bat'} for ${esc(sub.out.name)} at the break</div>` : ''}</div>`; }).join('')}</div>`;
  }
  function addComm(txt, cls) {
    const c = $('#mcComm'); if (!c) return;
    const d = document.createElement('div'); d.className = cls || ''; d.innerHTML = txt; c.prepend(d);
    while (c.children.length > 260) c.lastChild.remove();
  }
  function flash(txt, cls) {
    if (speed < 60) return;
    const f = $('#mcFlash'); if (!f) return;
    f.className = 'flash ' + cls; f.innerHTML = txt; void f.offsetWidth; f.classList.add('show');
    clearTimeout(G.flashT); G.flashT = setTimeout(() => f.classList.add('hidden'), Math.min(1100, speed * 2.6));
  }
  function apply(e, quiet) {
    if (e.innStart) {
      cur = { k: e.k, s: null, n: null, bw: null, pt: null, over: [], ov: -1 };
      if (e.k === 1) {
        const subs = [0, 1].map(k => res.impact && res.impact[team(k)] ? [team(k), res.impact[team(k)]] : null).filter(Boolean);
        subs.forEach(([id, sub]) => addComm(`🔁 <b>Impact Player</b> · ${chip(id)} <b>${esc(sub.in.name)}</b> comes in for ${esc(sub.out.name)} ${id === team(0) ? 'to strengthen the bowling' : 'to bat in the chase'}.`, 'cI'));
      }
      return;
    }
    if (e.innEnd) {
      const inn = res.inn[e.k]; st[e.k].done = true;
      if (e.k === 0) addComm(`<b>Innings break</b> · ${chip(inn.team)} ${inn.runs}/${inn.wk} (${oversStr(inn.balls)}). ${chip(team(1))} need <b>${target}</b> to win.`, 'cE');
      return;
    }
    const l = e.l, s = st[e.k];
    s.started = true; s.runs = l.runs; s.wk = l.wk;
    if (l.ev === 'end') {
      const rr = s.runs / Math.max(1, s.balls) * 6;
      if (!quiet) addComm(`<span class="ovsum">End of over ${l.ov + 1} · <b>${l.orun}</b> run${l.orun === 1 ? '' : 's'} · ${chip(team(e.k))} ${s.runs}/${s.wk} · RR ${rr.toFixed(2)}${l.bw ? ` · ${esc(l.bw[0])} ${oversStr(l.bw[1])}-${l.bw[2]}-${l.bw[3]}` : ''}</span>`, 'cO');
      return;
    }
    if (l.ov !== cur.ov) { cur.ov = l.ov; cur.over = []; s.ovStart = s.overs.reduce((a, b) => a + (b || 0), 0); }
    s.overs[l.ov] = l.runs - s.ovStart;
    if (l.ev === 'W') s.wks[l.ov] = (s.wks[l.ov] || 0) + 1;
    s.balls = l.ov * 6 + l.b;
    cur.s = l.s; cur.n = l.n; cur.bw = l.bw; cur.pt = l.pt;
    // live scorecard
    if (l.s) { const o = s.bat.get(l.s[0]) || {}; s.bat.set(l.s[0], { r: l.s[1], b: l.s[2], f4: l.s[4] || 0, f6: l.s[5] || 0, out: l.s[3] ? (l.how || o.out || 'out') : null }); }
    if (l.n && !s.bat.has(l.n[0])) s.bat.set(l.n[0], { r: l.n[1], b: l.n[2], f4: l.n[3] || 0, f6: l.n[4] || 0, out: null });
    if (l.bw) s.bowl.set(l.bw[0], { balls: l.bw[1], r: l.bw[2], w: l.bw[3] });
    const t = l.ev === 'wd' ? 'wd' : l.ev === 'W' ? 'W' : l.lb ? (l.nb ? 'nb' : '') + l.xr + 'lb' : (l.nb ? 'nb' : '') + l.ev;
    const c = l.ev === 'W' ? 'bW' : l.lb ? 'bx' : l.ev === 6 ? 'b6' : l.ev === 4 ? 'b4' : (l.ev === 'wd' || l.nb) ? 'bx' : '';
    cur.over.push({ t, c });
    if (quiet) return;
    addComm(`<span class="muted">${l.ov}.${l.b}</span> ${esc(l.txt)}`, l.ev === 'W' ? 'cW' : l.ev === 6 ? 'c6' : l.ev === 4 ? 'c4' : l.drop ? 'cD' : '');
    if (l.ev === 'W') flash('WICKET!', 'fW'); else if (l.ev === 6) flash('SIX!', 'f6'); else if (l.ev === 4) flash('FOUR!', 'f4');
    // milestones
    if (l.s && !l.s[3]) for (const m of [50, 100]) if (l.s[1] >= m && !mile.has(e.k + l.s[0] + m)) {
      mile.add(e.k + l.s[0] + m);
      addComm(`${m === 100 ? '💯' : '🎉'} <b>${m === 100 ? 'CENTURY' : 'FIFTY'}!</b> ${esc(l.s[0])} reaches ${m} off ${l.s[2]} balls.`, 'cM');
      flash(m === 100 ? '💯 HUNDRED!' : '🎉 FIFTY!', 'fM');
    }
    if (l.ev === 'W' && l.bw && l.bw[3] >= 3 && !mile.has(e.k + l.bw[0] + 'w' + l.bw[3])) { mile.add(e.k + l.bw[0] + 'w' + l.bw[3]); addComm(`🔥 <b>${esc(l.bw[0])}</b> has ${l.bw[3]} wickets!`, 'cM'); }
  }
  function step() {
    if (paused) return;
    if (i >= evs.length) { finish(); return; }
    const e = evs[i++]; apply(e); draw();
    let d = speed;
    if (e.innStart) d = 10;
    else if (e.innEnd) d = Math.max(1400, speed * 3);
    else if (e.l.ev === 'W' || e.l.ev === 6) d = speed * 2.2;
    else if (e.l.ev === 4 || e.l.ev === 'end') d = speed * 1.6;
    timer = setTimeout(step, d);
  }
  function finish() {
    if (finished) return; finished = true; draw();
    const mine = res.home === G.userId || res.away === G.userId, won = res.winner === G.userId;
    const so = res.superOver ? `<p class="gold">⚡ SUPER OVER! ${res.superOver.map(([a, b]) => `${a.short} ${a.runs}/${a.wk} v ${b.short} ${b.runs}/${b.wk}`).join(' · then ')}</p>` : '';
    $('#mcEq').innerHTML = '';
    $$('.mc-skip button').forEach(b => b.disabled = true);
    $('#mcEnd').innerHTML = `<div class="banner" style="margin-top:12px;background:${!mine ? `linear-gradient(135deg, ${TBY[res.winner].color}, ${shade(TBY[res.winner].color)})` : won ? 'linear-gradient(135deg,#1f7a4a,#0f3d26)' : 'linear-gradient(135deg,#7a1f2b,#3d0f16)'}">
      <h1>${!mine ? esc(TBY[res.winner].short) + ' WIN' : won ? '🎉 VICTORY!' : '😞 DEFEAT'}</h1><div style="font-size:18px">${esc(TBY[res.winner].name)} ${esc(res.margin)}</div>
      <div>Player of the Match: <b class="gold">${esc(res.motm ? res.motm.name : '-')}</b></div>${so}</div>
      <div class="row" style="justify-content:center"><button id="mcCard">📋 Full scorecard</button><button class="primary" id="mcCont">Continue →</button></div>`;
    $('#mcCard').onclick = () => { G.onModalClose = null; showScorecardThen(res, after); };
    $('#mcCont').onclick = () => { closeModal(); after && after(); };
    $('#mcEnd').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  draw(); step();
}
function showScorecardThen(res, after) {
  modal(scorecardHTML(res) + `<div class="row" style="justify-content:flex-end;margin-top:12px"><button class="primary" id="scCont">Continue →</button></div>`, { wide: true, locked: true });
  $('#scCont').onclick = () => { closeModal(); after && after(); };
}

/* =====================================================================
   END OF SEASON
   ===================================================================== */
function renderEnd() {
  G.screen = 'end'; autosave();
  const S = G.season;
  const megaNext = megaYear(S.year + 1); // no trade window before a mega auction
  const champ = TBY[S.champion];
  const fin = S.playoffs.find(f => f.stage === 'Final').result;
  const me = Season.finishFor(S, G.userId);
  const fc = G.forecast ? G.forecast.findIndex(f => f.id === G.userId) + 1 : null;
  const row = S.table[G.userId];
  const L = k => Season.leaders(S, k, 1)[0];
  const orange = L('runs'), purple = L('wkts'), mvp = L('mvp'), six = L('sixes'), sr = L('sr'), eco = L('econ');
  const emerging = Season.leaders(S, 'mvp', 300).filter(s => s.p.unc)[0];
  const hl = S.highlights;
  const verdict = fc ? (me.rank < fc ? `🚀 Overachieved! Forecast had you ${Season.ordinal(fc)}.` : me.rank > fc ? `📉 Underachieved. Forecast had you ${Season.ordinal(fc)}.` : `🎯 Exactly as the forecast predicted (${Season.ordinal(fc)}).`) : '';
  const myStars = G.season.teams[G.userId].squad.map(p => S.stats.get(p.id)).sort((a, b) => Season.mvpPts(b) - Season.mvpPts(a)).slice(0, 5);
  setTop(`${chip(G.userId)} <span>${me.emoji} ${esc(me.label)}</span>`);
  Trade.fixSel(myTeam(), false); // anyone on loan has gone back to his club
  G.loanNo = null;
  const award = (ic, title, s, val) => s ? `<div class="award"><div class="ic">${ic}</div><div><div class="muted" style="font-size:12px">${title}</div><div>${chip(s.team)} <b>${pl(s.p)}</b></div><div class="gold">${val}</div></div></div>` : '';
  $('#screen').innerHTML = `
  <div class="wrap">
    <div class="banner champ" style="background:linear-gradient(135deg, ${champ.color}, ${shade(champ.color)});color:${champ.fg}">
      ${FX.art.trophy}<h1>${esc(champ.name)} are IPL ${S.year} Champions!</h1>
      <div style="font-size:16px">Final at Narendra Modi Stadium: ${fin.inn[0].short} ${fin.inn[0].runs}/${fin.inn[0].wk} v ${fin.inn[1].short} ${fin.inn[1].runs}/${fin.inn[1].wk}. ${esc(TBY[fin.winner].short)} ${esc(fin.margin)}. POTM: ${esc(fin.motm.name)}</div>
      <div style="margin-top:8px"><button class="small" id="finalCard" style="background:#0006;color:#fff">📋 Final scorecard</button></div></div>
    <div class="grid2">
      <div>
        <div class="panel" style="text-align:center"><h3>Your season</h3>
          <div style="font-size:60px">${me.emoji}</div>
          <div style="font-size:26px;font-weight:900">${esc(me.label)}</div>
          <div class="muted">League: ${Season.ordinal(me.pos)} · ${row.w} W / ${row.l} L · ${row.pts} pts · NRR ${(Season.nrr(row) >= 0 ? '+' : '') + Season.nrr(row).toFixed(3)}</div>
          <p>${verdict}</p>
          <div style="text-align:left"><h3>Your top performers</h3>${myStars.map(s => `<div style="font-size:13px">⭐ <b>${pl(s.p)}</b>: ${s.r} runs${s.b ? ` (SR ${(s.r / s.b * 100).toFixed(0)})` : ''}${s.wk ? `, ${s.wk} wkts` : ''}${s.motm ? `, ${s.motm}× POTM` : ''}</div>`).join('')}</div>
        </div>
        <div class="panel" style="margin-top:14px"><h3>Season awards</h3><div class="awards">
          ${award('🟠', 'Orange Cap', orange, orange && `${orange.r} runs · SR ${(orange.r / orange.b * 100).toFixed(1)}`)}
          ${award('🟣', 'Purple Cap', purple, purple && `${purple.wk} wkts · Econ ${(purple.rc / purple.bb * 6).toFixed(2)}`)}
          ${award('⭐', 'Most Valuable Player', mvp, mvp && `${mvp.mvp} pts`)}
          ${award('💥', 'Most Sixes', six, six && `${six.f6} sixes`)}
          ${award('⚡', 'Super Striker (min 120 balls)', sr, sr && `SR ${(sr.r / sr.b * 100).toFixed(1)}`)}
          ${award('🧊', 'Best Economy (min 20 ov)', eco, eco && `Econ ${(eco.rc / eco.bb * 6).toFixed(2)}`)}
          ${award('🌱', 'Emerging Player (uncapped)', emerging, emerging && `${emerging.r} runs · ${emerging.wk} wkts`)}
          </div>
          <div style="margin-top:10px;font-size:13px">
            ${hl.hi ? `<div>📈 Highest total: ${chip(hl.hi.team)} ${hl.hi.runs}/${hl.hi.wk} v ${hl.hi.vs}</div>` : ''}
            ${hl.lo ? `<div>📉 Lowest all-out total: ${chip(hl.lo.team)} ${hl.lo.runs} v ${hl.lo.vs}</div>` : ''}
            ${hl.bestBowl ? `<div>🎯 Best figures: ${esc(hl.bestBowl.p.name)} (${hl.bestBowl.team}) ${hl.bestBowl.w}/${hl.bestBowl.r} v ${hl.bestBowl.vs}</div>` : ''}
            ${hl.bigWin ? `<div>💪 Biggest win: ${chip(hl.bigWin.team)} by ${hl.bigWin.m} runs v ${hl.bigWin.vs}</div>` : ''}
          </div></div>
      </div>
      <div>
        <div class="panel"><h3>Final league table</h3>${tableHTML(S)}
          <div style="margin-top:10px;font-size:13px">${S.playoffs.map(f => `<div class="result" data-po="${f.stage}"><span class="no">${f.stage.replace('Qualifier', 'Q').replace('Eliminator', 'ELIM')}</span>${chip(f.result.inn[0].team)} ${scoreStr(f.result.inn[0])} v ${chip(f.result.inn[1].team)} ${scoreStr(f.result.inn[1])}<span class="spacer"></span><b>${f.result.winner}</b></div>`).join('')}</div></div>
        <div class="panel" style="margin-top:14px">${statsHTML(S)}</div>
      </div>
    </div>
    ${megaNext ? `<p class="muted" style="text-align:center;margin:20px 0 -8px">IPL ${S.year + 1} is a mega-auction year. As in the real IPL, there's no trade window before a mega auction: clubs go straight to their retentions.</p>` : ''}
    <div class="row" style="justify-content:center;margin:20px 0 40px">
      <button class="primary bidbtn" id="toTrades">${megaNext ? `🃏 Off-season: retentions → IPL ${S.year + 1} mega auction` : `🔁 Off-season: trade window → IPL ${S.year + 1}`}</button>
      <button class="bidbtn" id="resim">🔄 Replay IPL ${S.year} (same squads)</button>
      <button class="bidbtn" id="editXI">✏️ Change XI & replay</button>
      <button class="bidbtn" id="newAuc">🆕 New auction</button>
    </div>
  </div>`;
  $('#finalCard').onclick = () => showScorecard(fin);
  // a title of your own gets fireworks; anyone else's, a shower of confetti in their colours
  setTimeout(() => S.champion === G.userId ? FX.fireworks(7) : FX.confetti({ count: 70, colors: [champ.color, champ.fg, '#ffcf4a', '#ffffff'] }), 350);
  $$('[data-po]').forEach(d => d.onclick = () => showScorecard(S.playoffs.find(f => f.stage === d.dataset.po).result));
  $('#toTrades').onclick = () => { window.scrollTo(0, 0); if (megaNext) toNextYear(S.year + 1); else openTradeWindow(); };
  $('#resim').onclick = () => { G.season = Season.create(G.teams, G.userId, G.year); G.newsSeen = 0; G.tab = 'results'; renderSeason(); };
  $('#editXI').onclick = () => renderPost();
  $('#newAuc').onclick = () => {
    modal(`<h2>Start a brand-new auction?</h2><p class="muted">All current squads and season results will be lost.</p>
      <div class="row" style="justify-content:flex-end"><button data-close>Cancel</button><button class="danger" id="confNew">Start new auction</button></div>`);
    $('#confNew').onclick = () => { G.userId = null; goHome(true); };
  };
}

/* =====================================================================
   OFF-SEASON TRADE WINDOW
   ===================================================================== */
function setYear(y) { G.year = y; const s = $('.logo .yr'); if (s) s.textContent = y; }
// players in a deal, each with his role and OVR (coloured by tier, like the OVR cards)
const names = ps => ps.map(p => `<b>${esc(p.name)}</b> <span class="tov ${ovrClass(p.ovr)}" title="${roleLabel(p)}, OVR ${p.ovr}">${roleShort(p)} ${p.ovr}</span>`).join(' + ');
function tradeLine(e) {
  const cash = e.give.length && e.get.length ? '' : e.get.length ? ' <span class="muted">(cash)</span>' : ' <span class="muted">(sold for cash)</span>';
  const left = e.get.length ? names(e.get) : '<span class="muted">cash</span>', right = e.give.length ? names(e.give) : '<span class="muted">cash</span>';
  return `<div class="trline ${e.a === G.userId || e.b === G.userId ? 'mine' : ''}">🔁 ${chip(e.a)} get ${left} · ${chip(e.b)} get ${right}${cash}</div>`;
}
const TRADE_RULES = `<ul class="rules-list">
  <li><b>When:</b> the window opens a month after the season and runs until a week before the auction, then reopens after the auction until a month before the next season. Nobody trades <b>during</b> an auction, and there's no window at all before a <b>mega</b> auction.</li>
  <li><b>Auction buys:</b> players bought at an auction can't be traded in the window straight after it. So after this game's mega auction, trading opens now, in the off-season.</li>
  <li><b>Deals:</b> a player-for-player swap, or a one-way <b>all-cash</b> deal. The player keeps his salary and purses adjust by the difference. Any transfer fee is private and doesn't touch the purse.</li>
  <li><b>Limits:</b> each player can be traded once per window. Squads stay at 18–25 with at most 8 overseas and at least one wicketkeeper, and no purse can go below zero.</li>
  <li><b>During the season:</b> no permanent trades. There's only the <b>mid-season loan window</b> (league matches 20–56) for players who have played fewer than 2 matches.</li></ul>`;
function openTradeWindow() {
  G.tradeWin = Trade.open(G.teams, G.userId, G.year + 1);
  G.tradeWin.news.forEach(e => G.tradeHistory.push({ ...e, year: G.year + 1 }));
  G.tr = { partner: null, give: new Set(), get: new Set(), resp: null };
  renderTrades();
  const nOff = G.tradeWin.offers.length; // read now: the window may be closed by the time the toast fires
  if (nOff) setTimeout(() => { if (G.screen === 'trades') toast(`📨 ${nOff} trade offer${nOff > 1 ? 's' : ''} waiting for you`, 3200); }, 400);
}
// the scout's panel: not run yet, its deals, or nothing found
function scoutHTML(win, U, found) {
  if (found == null) return `<p class="muted" style="margin-top:0">Your scout checks every club for players who would get into your XI, and finds the cheapest deal each club would actually accept.</p>
    <button class="primary" id="scoutBtn">🔭 Find deals for me</button>`;
  if (!found.length) return `<p class="muted" style="margin-top:0">No club would do a deal right now that makes your XI better. Your squad may already be one of the strongest.</p>
    <button class="small" id="scoutBtn">🔁 Scout again</button>`;
  return found.map((d, k) => {
    const cash = d.get.reduce((s, p) => s + Trade.salary(win.byId[d.from], p), 0);
    return `<div class="offer">${chip(d.from)} would give ${names(d.get)} for ${d.give.length ? 'your ' + names(d.give) : `<b class="gold">${fmt(cash)}</b> cash`}
      <span class="tag gain" title="How much your best XI improves (average rating across the 12)">XI +${(d.gain / 12).toFixed(1)} avg</span>
      <div class="row" style="margin-top:6px"><button class="small green" data-sgo="${k}">✅ Do the deal</button><button class="small ghost" data-sload="${k}">Load in builder</button></div></div>`;
  }).join('') + `<div class="row" style="margin-top:8px"><button class="small" id="scoutBtn">🔁 Scout again</button></div>`;
}
function renderTrades() {
  G.screen = 'trades'; autosave();
  const win = G.tradeWin, tr = G.tr, U = win.byId[G.userId], ny = win.year;
  const P = tr.partner && win.byId[tr.partner];
  setTop(`${chip(G.userId)} <span class="muted">Off-season · before IPL ${ny}</span> <b class="gold">${fmt(U.purse)}</b>`);
  const xiOf = T => new Set(Engine.autoSelect(T.squad).xi.map(p => p.id));
  const row = (T, p, kind, set, xi) => {
    const moved = win.moved.has(p.id);
    return `<label class="trow ${set.has(p.id) ? 'on' : ''} ${moved ? 'off' : ''}"><input type="checkbox" data-${kind}="${p.id}" ${set.has(p.id) ? 'checked' : ''} ${moved ? 'disabled' : ''}>
      <span class="nm">${flag(p)} ${pl(p)}${p.ovs ? ' <span class="muted">✈</span>' : ''}${xi.has(p.id) ? ' <span class="tag">XI</span>' : ''}${moved ? ' <span class="tag">traded</span>' : ''}</span>
      <span class="muted rl">${roleShort(p)}</span><b class="ov">${p.ovr}</b><span class="sal">${fmt(Trade.salary(T, p))}</span></label>`;
  };
  const ord = { WK: 0, BAT: 1, AR: 2, BOWL: 3 };
  const sortSq = sq => sq.slice().sort((a, b) => ord[a.role] - ord[b.role] || b.ovr - a.ovr);
  const give = U.squad.filter(p => tr.give.has(p.id)), get = P ? P.squad.filter(p => tr.get.has(p.id)) : [];
  const out = give.reduce((s, p) => s + Trade.salary(U, p), 0), inn = P ? get.reduce((s, p) => s + Trade.salary(P, p), 0) : 0;
  const why = P ? Trade.check(win, G.userId, P.id, give, get) : 'Pick a franchise to trade with.';
  const resp = tr.resp;
  $('#screen').innerHTML = `<div class="wrap">
    <div class="banner" style="background:linear-gradient(135deg,#243049,#121722)"><h1>🔁 Trade window</h1><div>Off-season before IPL ${ny} · swaps and all-cash deals</div></div>
    <div class="grid2">
      <div>
        <div class="panel">
          <h3>Build a trade</h3>
          <div class="tchips">${G.teams.filter(t => t.id !== G.userId).map(t => `<button class="small ${tr.partner === t.id ? 'on' : ''}" data-partner="${t.id}">${chip(t.id)}</button>`).join('')}</div>
          ${P ? `<div class="muted" style="font-size:12px;margin:6px 0">${esc(TBY[P.id].name)} · ${P.squad.length} players · ${P.squad.filter(p => p.ovs).length} overseas · purse ${fmt(P.purse)} · ${esc(TBY[P.id].persona.label)}</div>` : '<div class="muted" style="margin:6px 0">Choose a franchise above to see their squad.</div>'}
          <div class="grid2 even tr-cols">
            <div><h4>You give <span class="muted">(${U.squad.length} in squad)</span></h4><div class="trlist">${sortSq(U.squad).map(p => row(U, p, 'give', tr.give, xiOf(U))).join('')}</div></div>
            <div><h4>You get ${P ? chip(P.id) : ''}</h4><div class="trlist">${P ? sortSq(P.squad).map(p => row(P, p, 'get', tr.get, xiOf(P))).join('') : '<div class="muted">—</div>'}</div></div>
          </div>
          <div class="tr-sum">
            <div>You give ${give.length ? names(give) : '<span class="muted">nothing</span>'} <span class="muted">${fmt(out)}</span> · you get ${get.length ? names(get) : '<span class="muted">nothing</span>'} <span class="muted">${fmt(inn)}</span></div>
            <div class="muted">Your purse ${fmt(U.purse)} → <b class="${U.purse + out - inn < 0 ? 'red-t' : 'gold'}">${fmt(U.purse + out - inn)}</b> · squad ${U.squad.length} → <b>${U.squad.length - give.length + get.length}</b></div>
            ${why && (give.length || get.length) ? `<div class="errs" style="margin-top:6px">${esc(why)}</div>` : ''}
            <div class="row" style="margin-top:8px"><button class="primary" id="trPropose" ${why ? 'disabled' : ''}>📨 Propose trade</button><button id="trSuggest" ${P && (get.length || give.length) ? '' : 'disabled'}>🤝 ${get.length || !give.length ? 'What would they want?' : 'What would they give?'}</button><button class="small ghost" id="trClear" ${give.length || get.length ? '' : 'disabled'}>Clear</button></div>
            ${resp ? `<div class="tr-resp ${resp.ok ? 'ok' : resp.kind || 'no'}">${resp.html}${resp.interest != null ? `<div class="meter"><i style="width:${(resp.interest * 100).toFixed(0)}%"></i></div>` : ''}${resp.counter && P ? `<div class="counter">💬 <b>Counter-offer:</b> ${chip(P.id)} would do it if you give ${resp.counter.give.length ? names(resp.counter.give) : '<b>cash</b> (the salary)'} and get ${resp.counter.get.length ? names(resp.counter.get) : '<b>cash</b>'}. <button class="small" id="trCounter">Load it</button></div>` : ''}</div>` : ''}
          </div>
        </div>
      </div>
      <div>
        <div class="panel scout"><h3>🔭 Your scout</h3>${scoutHTML(win, U, tr.scout)}</div>
        <div class="panel" style="margin-top:14px"><h3>📨 Offers for you</h3>${win.offers.length ? win.offers.map((o, k) => `<div class="offer">${chip(o.from)} offer ${o.get.length ? names(o.get) : `<b class="gold">${fmt(o.give.reduce((s, p) => s + Trade.salary(U, p), 0))}</b> cash`} for your ${names(o.give)}
          <div class="row" style="margin-top:6px"><button class="small green" data-acc="${k}">✅ Accept</button><button class="small" data-dec="${k}">Decline</button><button class="small ghost" data-load="${k}">Load in builder</button></div></div>`).join('') : '<div class="muted">No offers right now.</div>'}</div>
        <div class="panel" style="margin-top:14px"><h3>📰 Trade news</h3>${win.log.length ? win.log.slice().reverse().map(tradeLine).join('') : '<div class="muted">Quiet so far.</div>'}</div>
        <div class="panel" style="margin-top:14px"><h3>📜 How IPL trades work</h3>${TRADE_RULES}</div>
      </div>
    </div>
    <div class="row" style="justify-content:center;margin:20px 0 40px"><button class="primary bidbtn" id="trDone">Close the window → IPL ${ny} squad</button></div>
  </div>`;
  $$('[data-partner]').forEach(b => b.onclick = () => { tr.partner = b.dataset.partner; tr.get.clear(); tr.resp = null; renderTrades(); });
  $$('[data-give]').forEach(c => c.onchange = () => { const id = +c.dataset.give; c.checked ? tr.give.add(id) : tr.give.delete(id); tr.resp = null; renderTrades(); });
  $$('[data-get]').forEach(c => c.onchange = () => { const id = +c.dataset.get; c.checked ? tr.get.add(id) : tr.get.delete(id); tr.resp = null; renderTrades(); });
  $('#trClear').onclick = () => { tr.give.clear(); tr.get.clear(); tr.resp = null; renderTrades(); };
  $('#trPropose').onclick = () => {
    const r = Trade.propose(win, G.userId, P.id, give, get);
    if (r.accepted) {
      const e = Trade.execute(win, G.userId, P.id, give, get);
      G.tradeHistory.push({ ...e, year: ny });
      tr.give.clear(); tr.get.clear(); tr.scout = null; // squads changed: the scout's list is out of date
      tr.resp = { ok: true, html: `✅ <b>Deal done!</b> ${get.length ? names(get) + ' join' + (get.length > 1 ? '' : 's') + ' you' : 'Sold'}${give.length ? `, ${names(give)} head${give.length > 1 ? '' : 's'} to ${chip(P.id)}` : ''}.` };
      toast(`🔁 Trade done with ${chip(P.id)}`);
    } else {
      // a refusal comes with the nearest deal they would do, when there's a sensible one
      const c = !r.legal ? null : get.length ? Trade.suggest(win, P.id, get, give) : Trade.bestReturn(win, P.id, give);
      tr.resp = { ok: false, html: `❌ ${esc(r.why)}`, interest: r.legal ? r.interest : null, counter: c && { give: c.give, get: c.get } };
    }
    renderTrades();
  };
  if ($('#trCounter')) $('#trCounter').onclick = () => { const c = resp.counter; tr.give = new Set(c.give.map(p => p.id)); tr.get = new Set(c.get.map(p => p.id)); tr.resp = null; renderTrades(); };
  $('#trSuggest').onclick = () => {
    if (get.length) { // buying: what would they take for these players?
      const sg = Trade.suggest(win, P.id, get);
      if (!sg) tr.resp = { ok: false, html: `🤷 ${chip(P.id)} won't part with ${names(get)} for anything sensible you can offer right now.` };
      else { tr.give = new Set(sg.give.map(p => p.id)); tr.resp = { ok: false, kind: 'hint', html: `🤝 ${chip(P.id)} would accept ${sg.give.length ? names(sg.give) : '<b>cash</b> (his salary)'} for ${names(get)}. Tap <b>Propose</b> to do the deal.` }; }
    } else { // selling: what would they hand back for these players?
      const sg = Trade.bestReturn(win, P.id, give);
      if (!sg) tr.resp = { ok: false, html: `🤷 ${chip(P.id)} don't want ${names(give)} right now.` };
      else { tr.get = new Set(sg.get.map(p => p.id)); tr.resp = { ok: false, kind: 'hint', html: `🤝 ${chip(P.id)} would give ${sg.get.length ? names(sg.get) : '<b>cash</b> (the salary)'} for ${names(give)}. Tap <b>Propose</b> to do the deal.` }; }
    }
    renderTrades();
  };
  // the offer list re-renders after each answer, so the 2nd click of a double-click would land on the NEXT offer
  const settled = e => e.detail <= 1 && Date.now() - (G.trAnswered || 0) > 400;
  $$('[data-acc]').forEach(b => b.onclick = ev => {
    if (!settled(ev)) return;
    G.trAnswered = Date.now();
    const o = win.offers[+b.dataset.acc]; if (!o) return;
    const bad = Trade.check(win, G.userId, o.from, o.give, o.get);
    if (bad) { toast('⚠️ ' + esc(bad)); win.offers.splice(+b.dataset.acc, 1); renderTrades(); return; }
    // squads may have changed since the offer was made, so the AI has to still want the deal
    if (!Trade.propose(win, G.userId, o.from, o.give, o.get).accepted) { toast(`${chip(o.from)} have withdrawn that offer`); win.offers.splice(+b.dataset.acc, 1); renderTrades(); return; }
    const e = Trade.execute(win, G.userId, o.from, o.give, o.get);
    G.tradeHistory.push({ ...e, year: ny }); tr.scout = null;
    toast(`🔁 Trade done with ${chip(o.from)}`); renderTrades();
  });
  // the scout: look for deals, then do one or load it into the builder to tweak it
  if ($('#scoutBtn')) $('#scoutBtn').onclick = () => { tr.scout = Trade.scout(win); renderTrades(); };
  $$('[data-sgo]').forEach(b => b.onclick = ev => {
    if (!settled(ev)) return;
    G.trAnswered = Date.now();
    const d = tr.scout && tr.scout[+b.dataset.sgo]; if (!d) return;
    if (!Trade.propose(win, G.userId, d.from, d.give, d.get).accepted) { toast(`${chip(d.from)} aren't up for that any more. Scouting again…`); tr.scout = Trade.scout(win); renderTrades(); return; }
    const e = Trade.execute(win, G.userId, d.from, d.give, d.get);
    G.tradeHistory.push({ ...e, year: ny });
    tr.resp = { ok: true, html: `✅ <b>Deal done!</b> ${names(d.get)} join${d.get.length > 1 ? '' : 's'} you${d.give.length ? `, ${names(d.give)} head${d.give.length > 1 ? '' : 's'} to ${chip(d.from)}` : ''}.` };
    tr.scout = Trade.scout(win); // the next-best deals for the new squad
    toast(`🔁 Trade done with ${chip(d.from)}`); renderTrades();
  });
  $$('[data-sload]').forEach(b => b.onclick = () => { const d = tr.scout[+b.dataset.sload]; tr.partner = d.from; tr.give = new Set(d.give.map(p => p.id)); tr.get = new Set(d.get.map(p => p.id)); tr.resp = null; renderTrades(); });
  $$('[data-dec]').forEach(b => b.onclick = ev => { if (!settled(ev)) return; G.trAnswered = Date.now(); Trade.decline(win, +b.dataset.dec); renderTrades(); });
  $$('[data-load]').forEach(b => b.onclick = () => { const o = win.offers[+b.dataset.load]; tr.partner = o.from; tr.give = new Set(o.give.map(p => p.id)); tr.get = new Set(o.get.map(p => p.id)); tr.resp = null; renderTrades(); });
  $('#trDone').onclick = () => toNextYear(ny);
}
// On to next season: AI clubs re-pick their XIs, the user's selection loses anyone who's gone.
// Then the retentions (mega year) or retain & release (mini year), and that year's auction.
function toNextYear(ny) {
  for (const T of G.teams) if (T.id !== G.userId) T.sel = Engine.autoSelect(T.squad);
  Trade.fixSel(myTeam(), false);
  setYear(ny); G.season = null; G.forecast = null; G.tradeWin = null; G.tab = 'results';
  window.scrollTo(0, 0);
  G.keep = null; renderRetain();
}

/* =====================================================================
   PLAYER PROFILE / TEAM VIEW / MID-SEASON XI
   ===================================================================== */
function showPlayer(id) {
  const p = PLAYERS[id]; if (!p) return;
  const S = AS();
  const sale = S.sales && S.sales.find(x => x.p.id === id);
  const st = G.season ? G.season.stats.get(id) : null;
  // where he is now, after any trades
  const now = G.teams && G.teams.find(t => t.squad.some(x => x.id === id));
  const moves = (G.tradeHistory || []).filter(e => e.give.concat(e.get).some(x => x.id === id));
  const nowLine = now && (moves.length || G.year !== 2027 || G.mode === 'real') ? `<p>📍 Now at ${chip(now.id)} on <b class="gold">${fmt(Trade.salary(now, p))}</b>${moves.map(e => { const toA = e.get.some(x => x.id === id); return ` · 🔁 ${toA ? e.b : e.a} → ${toA ? e.a : e.b} (${e.year} window)`; }).join('')}</p>` : '';
  let auctionLine = '';
  if (sale) auctionLine = `🔨 Sold to ${chip(sale.team)} for <b class="gold">${fmt(sale.price)}</b>${sale.how === 'rtm' ? ' <span class="tag rtm">RTM</span>' : sale.how === 'fill' ? ' <span class="muted">(squad top-up)</span>' : ''}`;
  else if (S.started && S.lot && S.lot.p.id === id && !S.lot.done) auctionLine = '🎙️ On the block right now!';
  else if (S.started && S.lots.slice(S.idx).some(e => e.p.id === id)) auctionLine = `⏳ Still to come in the auction (${esc(S.lots.slice(S.idx).find(e => e.p.id === id).set)})`;
  else if (S.started) auctionLine = '❌ Unsold';
  const seasonLine = st && st.m ? `<div class="statline" style="border-left-color:var(--accent)">🏏 IPL ${G.season.year}: ${st.m} matches · <b>${st.r}</b> runs${st.b ? ` @ SR ${(st.r / st.b * 100).toFixed(1)}` : ''}${st.inns ? ` · HS ${st.hs}${st.hsNo ? '*' : ''}` : ''} · ${st.f6} sixes${st.bb ? ` · <b>${st.wk}</b> wkts @ econ ${(st.rc / st.bb * 6).toFixed(2)}${st.best ? ` · best ${st.best.w}/${st.best.r}` : ''}` : ''}${st.motm ? ` · ${st.motm}× POTM` : ''}</div>` : '';
  modal(`<div style="display:flex;gap:12px;align-items:center">
      <div class="ovr ${ovrClass(p.ovr)}">${p.ovr}<small>OVR</small></div>
      <div><h2 style="margin:0">${flag(p)} ${esc(p.name)}</h2>
        <div class="pmeta">${roleLabel(p)} · ${COUNTRY[p.c].name}${p.ovs ? ' · <b class="gold">Overseas</b>' : ''}</div>
        <div class="pmeta">${p.bt ? BOWL_TYPE[p.bt] : 'Does not bowl'} · Bat rating ${p.batR}${p.bt ? ' · Bowl rating ' + p.bowlR : ''}</div></div></div>
    <div class="bars">${bar('Batting', p.bat, '#4fa3ff')}${bar('Power', p.pow, '#ff9f43')}${p.bt ? bar('Bowling', p.bowl, '#2fd27a') + bar('Control', p.eco, '#b57bff') : ''}</div>
    <div style="margin-top:8px">${tagsHTML(p)}</div>
    ${p.stat ? `<div class="statline">📊 ${esc(p.stat)}</div>` : ''}
    ${seasonLine}
    <p class="muted">2026 team: ${p.prev ? chip(p.prev) + ' ' + esc(TBY[p.prev].name) : 'Free agent'} · Base price ${fmt(baseOfP(p))}</p>
    ${auctionLine ? `<p>${auctionLine}</p>` : ''}${nowLine}
    <div class="row" style="justify-content:flex-end"><button data-close>Close</button></div>`);
}

function showSeasonTeam(id) {
  const S = G.season; const side = S.teams[id]; const t = TBY[id];
  const pr = side.prepared;
  const rows = side.squad.map(p => S.stats.get(p.id)).sort((a, b) => Season.mvpPts(b) - Season.mvpPts(a));
  const role = p => side.sel.impact && side.sel.impact.id === p.id ? '<span class="tag rtm">IMPACT</span>' : side.sel.xi.some(x => x.id === p.id) ? (side.sel.captain && side.sel.captain.id === p.id ? '<span class="tag">C</span>' : '') : '<span class="muted">bench</span>';
  const row = S.table[id];
  modal(`<h2>${chip(id, 'lg')} ${esc(t.name)}</h2>
    <p class="muted">${row.w}W ${row.l}L · ${row.pts} pts · NRR ${(Season.nrr(row) >= 0 ? '+' : '') + Season.nrr(row).toFixed(3)} · 🏟️ ${esc(t.venue)}</p>
    <div class="grid2 even">
      <div><h3>Batting</h3>${pr.lineup.map((p, i) => `<div style="font-size:13px">${i + 1}. ${pl(p)} <span class="muted">${p.batR}</span></div>`).join('')}</div>
      <div><h3>Bowling attack</h3>${pr.bowlers.slice(0, 6).map(p => `<div style="font-size:13px">${pl(p)} <span class="muted">${p.bt ? BOWL_TYPE[p.bt] : 'part-timer'}</span></div>`).join('')}
        ${pr.plan && pr.plan.partner ? `<div class="muted" style="font-size:12px;margin-top:6px">🔁 Impact pair: ${esc(pr.plan.flexBat.name)} (bat) ⇄ ${esc(pr.plan.flexBowl.name)} (bowl), depending on the toss</div>` : ''}</div>
    </div>
    <h3 style="margin-top:12px">Season stats</h3>
    <div class="scroll"><table><tr><th>Player</th><th class="num">M</th><th class="num">Runs</th><th class="num">SR</th><th class="num">Wkts</th><th class="num">Econ</th></tr>
      ${rows.map(s => `<tr><td>${flag(s.p)} ${pl(s.p)} ${role(s.p)}</td><td class="num">${s.m}</td><td class="num">${s.r}</td><td class="num">${s.b ? (s.r / s.b * 100).toFixed(0) : '–'}</td><td class="num">${s.wk}</td><td class="num">${s.bb ? (s.rc / s.bb * 6).toFixed(2) : '–'}</td></tr>`).join('')}</table></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px">${id === G.userId ? '<button id="stEdit">✏️ Change XI</button>' : ''}<button data-close>Close</button></div>`, { wide: true });
  if (id === G.userId) $('#stEdit').onclick = openXIModal;
}

/* ---------------- mid-season loans ---------------- */
const LOAN_RULES = `Open after league match ${Season.LOAN.open} until match ${Season.LOAN.close}. Players who have played <b>fewer than 2 matches</b> this season can join you on loan for the rest of the season. They then go back to their team and <b>can't play against their parent team</b>. Max ${Season.LOAN.perPair} loans from one franchise to another, and one loan per player. Salaries stay with the parent club and your purse isn't touched. Permanent trades only happen in the off-season.`;
G.loanCat = 'ALL';
function openLoans() {
  const S = G.season, me = S.teams[G.userId];
  if (G.loanNoAt !== S.idx) { G.loanNo = null; G.loanNoAt = S.idx; } // a refusal holds until the next match: form and injuries change minds
  const rows = [];
  for (const id of S.ids) if (id !== G.userId) for (const p of S.teams[id].squad) {
    if (G.loanCat !== 'ALL' && p.cat !== G.loanCat) continue;
    const st = S.stats.get(p.id) || { m: 0 };
    if (st.m >= Season.LOAN.maxMatches || S.loans.some(l => l.p === p) || (S.inj[p.id] || 0) > 0) continue;
    rows.push({ p, id, m: st.m });
  }
  rows.sort((a, b) => b.p.ovr - a.p.ovr);
  const mine = S.loans.filter(l => l.to === G.userId);
  modal(`<h2>🤝 Mid-season loan window</h2>
    <p class="muted" style="font-size:13px">${LOAN_RULES}</p>
    <div class="row" style="margin:6px 0">${chip(G.userId)} <span>Squad <b>${me.squad.length}/25</b> · ✈ <b>${me.squad.filter(p => p.ovs).length}/8</b> · now after match <b>${S.idx}</b></span></div>
    ${mine.length ? `<div class="news" style="text-align:left;max-width:none">On loan with you: ${mine.map(l => `<b>${esc(l.p.name)}</b> <span class="muted">from ${l.from}</span>`).join(', ')}</div>` : ''}
    <div class="filters" style="margin:10px 0">${[['ALL', 'All'], ['WK', 'Keepers'], ['BAT', 'Batters'], ['AR', 'All-rounders'], ['PACE', 'Pace'], ['SPIN', 'Spin']].map(([k, l]) => `<button class="small ${G.loanCat === k ? 'on' : ''}" data-lc="${k}">${l}</button>`).join('')}</div>
    <div class="scroll" style="max-height:420px"><table><tr><th>Team</th><th>Player</th><th>Role</th><th class="num">OVR</th><th class="num">M</th><th></th></tr>
    ${rows.slice(0, 50).map(r => `<tr><td>${chip(r.id)}</td><td>${flag(r.p)} ${pl(r.p)}${r.p.ovs ? ' <span class="muted">✈</span>' : ''}</td><td>${roleShort(r.p)}</td><td class="num"><b>${r.p.ovr}</b></td><td class="num">${r.m}</td>
      <td>${G.loanNo && G.loanNo[r.p.id] ? `<span class="muted" style="font-size:12px">${esc(G.loanNo[r.p.id])}</span>` : `<button class="small" data-borrow="${r.p.id}" data-from="${r.id}">Borrow</button>`}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No eligible players.</td></tr>'}</table></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button data-close>Close</button></div>`, { wide: true });
  $$('[data-lc]').forEach(b => b.onclick = () => { G.loanCat = b.dataset.lc; openLoans(); });
  $$('[data-borrow]').forEach(b => b.onclick = () => {
    const from = b.dataset.from, p = S.teams[from].squad.find(x => x.id === +b.dataset.borrow);
    const why = Season.loanCheck(S, p, from, G.userId);
    if (why) { toast('⚠️ ' + esc(why)); return; }
    // the lending club judges from the players it can actually pick (injured ones don't count)
    const j = Trade.lendJudge(from, S.teams[from].squad.filter(x => !Season.injured(S, x)), p, S.form);
    if (!j.ok) { (G.loanNo = G.loanNo || {})[p.id] = j.why; openLoans(); return; }
    Season.loan(S, p, from, G.userId);
    closeModal(); renderSeason();
    modal(`<h2>✅ ${esc(p.name)} joins on loan</h2><p>${chip(from)} have loaned <b>${esc(p.name)}</b> (${roleShort(p)} ${p.ovr}) to you for the rest of IPL ${S.year}. He can't play against ${from}.</p>
      <div class="row" style="justify-content:flex-end"><button data-close>Later</button><button class="primary" id="loanXI">✏️ Pick him in my XI</button></div>`);
    $('#loanXI').onclick = () => { closeModal(); openXIModal(); };
  });
}
function openXIModal() {
  const tm = myTeam(); G.editSeason = true;
  const backup = { ...tm.sel, xi: tm.sel.xi.slice(), batOrder: tm.sel.batOrder && tm.sel.batOrder.slice(), bowlPlan: tm.sel.bowlPlan && tm.sel.bowlPlan.slice() };
  modal(`<h2>✏️ Change your Playing XI</h2><p class="muted">Changes apply from your next match.</p><div id="selEditor"></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button id="xiCancel">Cancel</button><button class="primary" id="xiSave">Save XI</button></div>`, { wide: true, locked: true });
  renderSelEditor();
  // the editor changes the selection in place, and the season shares that object, so Cancel restores both
  $('#xiCancel').onclick = () => { tm.sel = backup; if (G.season) G.season.teams[G.userId].sel = backup; G.editSeason = false; closeModal(); };
  $('#xiSave').onclick = () => {
    const v = Engine.validateSelection(tm.sel);
    if (v.errs.length) { toast('⚠️ ' + esc(v.errs[0])); return; }
    const side = G.season.teams[G.userId];
    side.sel = tm.sel; side.prepared = Engine.prepare(side); G.editSeason = false;
    closeModal(); toast('✅ XI updated for the next match'); renderSeason();
  };
}

// Anonymous visit counts (Vercel Web Analytics: no cookies, nothing personal), only on the hosted site,
// so copies opened from a file or on localhost make no requests. The script and its reports are
// same-origin, which the Content Security Policy already allows.
if (/\.vercel\.app$/.test(location.hostname)) {
  const va = document.createElement('script');
  va.defer = true; va.src = '/_vercel/insights/script.js';
  document.head.appendChild(va);
}

// Offline support (see sw.js). Not used when the game is opened as a file or on
// localhost, so local edits always show up straight away.
if ('serviceWorker' in navigator && window.isSecureContext && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
  navigator.serviceWorker.onmessage = e => {
    if (e.data === 'sw-ready') toast('📴 Saved for offline play. The game now opens without internet.', 5000);
    if (e.data === 'sw-updated') toast('⬆️ Update downloaded. It loads next time you open the game.', 5000);
  };
  navigator.serviceWorker.register('sw.js').then(() => {
    const sw = navigator.serviceWorker.controller;
    if (sw) sw.postMessage('sw-check');
  }).catch(() => {});
}

// back from 🏠 Home: the mode (and team) you were playing; otherwise a mode you have a game in
(() => {
  let h = null; try { h = JSON.parse(sessionStorage.getItem('ipl-home')); sessionStorage.removeItem('ipl-home'); } catch (e) { }
  if (h && Save.SLOTS.includes(h.mode)) { G.mode = h.mode; if (TBY[h.team]) G.userId = h.team; }
  else if (!Save.info('real') && Save.info('fantasy')) G.mode = 'fantasy';
})();
renderHome();
