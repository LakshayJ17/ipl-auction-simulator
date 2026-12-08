'use strict';
/* =====================================================================
   FX: the game's animations and drawings. Pure decoration: nothing here
   changes the game. Everything is skipped when the player has asked their
   system for reduced motion.
   ===================================================================== */
const FX = (() => {
  const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const layer = () => {
    let l = document.getElementById('fx');
    if (!l) { l = document.createElement('div'); l.id = 'fx'; l.setAttribute('aria-hidden', 'true'); document.body.appendChild(l); }
    return l;
  };
  const PALETTE = ['#ffcf4a', '#ff8a00', '#ff2d7a', '#5b8cff', '#2ee6a6', '#ffffff', '#b98cff'];

  // a burst of confetti from a point (x, y in viewport px), or from the top of the screen
  function confetti({ x, y, count = 90, colors = PALETTE, spread = 1 } = {}) {
    if (calm()) return;
    const l = layer(), W = innerWidth, H = innerHeight;
    for (let i = 0; i < count; i++) {
      const p = document.createElement('i');
      p.className = 'cf' + (Math.random() < .3 ? ' round' : Math.random() < .5 ? ' strip' : '');
      const ox = x != null ? x : Math.random() * W, oy = y != null ? y : -20;
      const ang = x != null ? Math.random() * Math.PI * 2 : Math.PI / 2 + (Math.random() - .5) * .6;
      const v = (x != null ? 180 + Math.random() * 380 : 120 + Math.random() * 200) * spread;
      const dx = Math.cos(ang) * v, dy = Math.sin(ang) * v - (x != null ? 260 : 0);
      p.style.left = ox + 'px'; p.style.top = oy + 'px';
      p.style.background = colors[i % colors.length];
      p.style.setProperty('--dx', dx.toFixed(0) + 'px');
      p.style.setProperty('--dy', (dy + H * (x != null ? .55 : 1.05)).toFixed(0) + 'px');
      p.style.setProperty('--r', ((Math.random() - .5) * 1440).toFixed(0) + 'deg');
      p.style.animationDuration = (1.6 + Math.random() * 1.6).toFixed(2) + 's';
      p.style.animationDelay = (Math.random() * .15).toFixed(2) + 's';
      l.appendChild(p);
      p.addEventListener('animationend', () => p.remove());
    }
  }
  // a few rockets bursting over the screen
  function fireworks(n = 5, colors) {
    if (calm()) return;
    for (let k = 0; k < n; k++) setTimeout(() => {
      confetti({ x: innerWidth * (.15 + Math.random() * .7), y: innerHeight * (.18 + Math.random() * .3), count: 46, spread: .8,
        colors: colors || [PALETTE[k % PALETTE.length], '#ffffff', PALETTE[(k + 2) % PALETTE.length]] });
    }, k * 380);
  }
  function shake(el) {
    if (!el || calm()) return;
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  }
  // replay a CSS animation class on an element
  function replay(el, cls) {
    if (!el || calm()) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  }

  // what the game calls when a lot is sold
  function sold({ mine, steal, record }) {
    const st = document.getElementById('stage');
    shake(st);
    if (calm() || !st) return;
    const r = st.getBoundingClientRect();
    if (mine) confetti({ x: r.left + r.width / 2, y: r.top + r.height * .4, count: 120 });
    else if (record) confetti({ x: r.left + r.width / 2, y: r.top + r.height * .4, count: 70, colors: ['#ffcf4a', '#fff3c4', '#ff8a00'] });
    else if (steal) confetti({ x: r.left + r.width / 2, y: r.top + r.height * .4, count: 50, colors: ['#5ee7ff', '#b98cff', '#ffffff'] });
  }

  // Watch the screen: each new screen slides in, the player card flips in for each lot,
  // and the bidder's paddle goes up when the lead changes.
  function watch() {
    const screen = document.getElementById('screen');
    if (!screen) return;
    const last = new WeakMap(); // the game redraws these often: only animate real changes
    const changed = t => { const v = t.innerHTML; if (last.get(t) === v) return false; last.set(t, v); return true; };
    new MutationObserver(muts => {
      for (const m of muts) {
        if (m.target === screen) { const w = screen.firstElementChild; if (w) replay(w, 'enter'); continue; }
        const t = m.target;
        if (t.id === 'pcard' && t.querySelector('.pc-main') && changed(t)) replay(t, 'flip');
        else if (t.id === 'bidder' && changed(t) && t.firstElementChild) replay(t, 'raise');
        else if (t.id === 'curbid' && changed(t)) replay(t, 'tick');
      }
    }).observe(screen, { childList: true, subtree: true });
  }

  /* ---------------- drawings ---------------- */
  // home screen: a gavel coming down on a cricket ball under the floodlights
  const hero = `<svg class="hero-art" viewBox="0 0 320 170" role="img" aria-label="A gavel striking a cricket ball">
    <defs>
      <radialGradient id="hgBall" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ff7a7a"/><stop offset=".55" stop-color="#d11f2e"/><stop offset="1" stop-color="#6d0b14"/></radialGradient>
      <linearGradient id="hgGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff1b0"/><stop offset=".5" stop-color="#ffcf4a"/><stop offset="1" stop-color="#b3720b"/></linearGradient>
      <radialGradient id="hgGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffcf4a" stop-opacity=".55"/><stop offset="1" stop-color="#ffcf4a" stop-opacity="0"/></radialGradient>
      <clipPath id="hgClip"><circle cx="128" cy="104" r="46"/></clipPath>
    </defs>
    <ellipse class="ha-glow" cx="150" cy="96" rx="120" ry="70" fill="url(#hgGlow)"/>
    <ellipse cx="128" cy="158" rx="58" ry="7" fill="#000" opacity=".35"/>
    <g class="ha-ball"><circle cx="128" cy="104" r="46" fill="url(#hgBall)"/>
      <g clip-path="url(#hgClip)" fill="none" stroke="#fff5f5"><path d="M86 70 C112 84 140 112 150 154" stroke-width="9" stroke-dasharray="1.6 5" opacity=".9"/><path d="M86 70 C112 84 140 112 150 154" stroke-width="1.6"/></g>
      <ellipse cx="112" cy="86" rx="12" ry="7" fill="#fff" opacity=".28" transform="rotate(-30 112 86)"/></g>
    <g class="ha-gavel"><g transform="translate(212 52) rotate(-40)">
      <rect x="-5" y="12" width="10" height="70" rx="5" fill="url(#hgGold)"/>
      <rect x="-30" y="-16" width="60" height="32" rx="8" fill="url(#hgGold)"/>
      <rect x="-36" y="-20" width="11" height="40" rx="4" fill="#d98a0b"/><rect x="25" y="-20" width="11" height="40" rx="4" fill="#d98a0b"/></g></g>
    <g class="ha-spark" stroke="#ffcf4a" stroke-width="4" stroke-linecap="round"><path d="M168 70 l10 -10"/><path d="M160 58 l3 -14"/><path d="M178 86 l14 -3"/></g>
    <g class="ha-stars" fill="#fff"><circle cx="40" cy="40" r="2"/><circle cx="276" cy="30" r="2.4"/><circle cx="292" cy="118" r="1.6"/><circle cx="24" cy="120" r="1.6"/><circle cx="60" cy="18" r="1.2"/></g>
  </svg>`;

  // champions screen: a trophy with a shine running across it
  const trophy = `<svg class="trophy" viewBox="0 0 120 140" role="img" aria-label="Trophy">
    <defs>
      <linearGradient id="tgGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff4c2"/><stop offset=".45" stop-color="#ffcf4a"/><stop offset="1" stop-color="#a4610a"/></linearGradient>
      <linearGradient id="tgShine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <clipPath id="tgClip"><path d="M30 14 h60 v22 c0 26 -14 42 -30 46 c-16 -4 -30 -20 -30 -46 z"/></clipPath>
    </defs>
    <path d="M30 22 h-14 c0 20 8 30 20 32 M90 22 h14 c0 20 -8 30 -20 32" fill="none" stroke="url(#tgGold)" stroke-width="6" stroke-linecap="round"/>
    <path d="M30 14 h60 v22 c0 26 -14 42 -30 46 c-16 -4 -30 -20 -30 -46 z" fill="url(#tgGold)"/>
    <rect class="tg-shine" x="-40" y="10" width="30" height="80" fill="url(#tgShine)" clip-path="url(#tgClip)" transform="skewX(-18)"/>
    <rect x="54" y="82" width="12" height="20" fill="url(#tgGold)"/>
    <rect x="38" y="100" width="44" height="10" rx="3" fill="url(#tgGold)"/>
    <rect x="30" y="110" width="60" height="18" rx="4" fill="#5a3410"/>
    <path d="M60 30 l5 10 l11 2 l-8 8 l2 11 l-10 -5 l-10 5 l2 -11 l-8 -8 l11 -2 z" fill="#fff6d6" opacity=".9"/>
  </svg>`;

  return { confetti, fireworks, shake, replay, sold, watch, art: { hero, trophy } };
})();
FX.watch(); // loaded just before app.js, so the very first screen slides in too
