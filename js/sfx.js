'use strict';
/* =====================================================================
   SFX: the auction room's sounds, all made on the fly with the Web Audio
   API (no sound files to download, so they work offline too). Off with
   the 🔊 button in the auction room or the M key; the choice is remembered.
   ===================================================================== */
const SFX = (() => {
  const KEY = 'ipl-sound';
  let on = true; try { on = localStorage.getItem(KEY) !== 'off'; } catch (e) { }
  let ctx = null, out = null, noiseBuf = null;

  // Browsers only allow sound after the player has touched the page: the context starts on the first tap or key.
  function audio() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor(); comp.connect(ctx.destination);
    out = ctx.createGain(); out.gain.value = 0.55; out.connect(comp);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }
  const unlock = () => { const c = audio(); if (c && c.state === 'suspended') c.resume(); };
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, unlock, { capture: true, passive: true }));
  const ready = () => on && ctx && ctx.state === 'running' && document.visibilityState !== 'hidden';

  // a note: frequency (optionally sliding), with a quick attack and an exponential fade
  function tone(f, dur, { type = 'sine', gain = .3, at = 0, slide, attack = .005, lp } = {}) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (lp) { const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = lp; o.connect(f2); node = f2; }
    node.connect(g); g.connect(out); o.start(t); o.stop(t + dur + .05);
  }
  // filtered noise: claps, whooshes, the crowd
  function noise(dur, { type = 'bandpass', f = 1000, to, q = 1, gain = .3, at = 0, attack = .005, hold = 0 } = {}) {
    const t = ctx.currentTime + at, s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true;
    fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    if (to) fl.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack);
    if (hold) g.gain.setValueAtTime(gain, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(out); s.start(t); s.stop(t + dur + .05);
  }
  // the auctioneer's gavel on the block: a wooden thud
  const knock = (at = 0, big = 1) => {
    tone(170 * big, .16, { at, gain: .7, slide: 70 });
    noise(.07, { at, type: 'lowpass', f: 1400, gain: .45 * big });
    tone(620, .05, { at, type: 'triangle', gain: .12 });
  };
  // a crowd reacting: a swell of filtered noise with a murmur on top
  const crowd = (at = 0, len = 1.4, gain = .16) => {
    noise(len, { at, f: 900, q: .6, gain, attack: .25, hold: len * .3 });
    noise(len * .9, { at: at + .05, f: 2400, q: 1.2, gain: gain * .45, attack: .3, hold: len * .2 });
  };
  const arp = (notes, { at = 0, step = .09, type = 'triangle', gain = .2, len = .5 } = {}) =>
    notes.forEach((f, i) => tone(f, len, { at: at + i * step, type, gain }));

  const play = fn => (...a) => { if (!ready()) return; try { fn(...a); } catch (e) { } };
  return {
    get on() { return on; },
    toggle() { on = !on; try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { } if (on) { unlock(); setTimeout(() => this.lot(), 60); } return on; },
    // a new player steps up: a whoosh
    lot: play(() => { noise(.45, { f: 350, to: 3200, q: 1.4, gain: .12, attack: .2 }); tone(660, .25, { at: .28, gain: .06 }); }),
    // a paddle goes up: a clack; yours gets a bright ding as well
    bid: play(mine => {
      noise(.045, { f: 2600, q: 2, gain: .28 }); tone(880 + Math.random() * 120, .06, { type: 'triangle', gain: .08 });
      if (mine) { tone(1320, .35, { at: .03, gain: .13 }); tone(1980, .3, { at: .05, gain: .06 }); }
    }),
    // going once, twice, thrice: a gavel knock, more urgent each time
    call: play(step => {
      knock(0, 1 + (step - 1) * .08);
      if (step === 3) { knock(.14, 1.15); tone(220, .5, { at: .05, type: 'sawtooth', gain: .05, lp: 900 }); }
    }),
    // SOLD: the final bang, the room reacts; a fanfare when he's yours, more of everything for a record
    sold: play(({ mine, record, steal } = {}) => {
      knock(0, 1.25); knock(.11, 1.3);
      crowd(.12, mine || record ? 1.8 : 1.1, mine || record ? .2 : .1);
      if (mine) {
        arp([523, 659, 784, 1047], { at: .2, step: .1, type: 'sawtooth', gain: .07 });
        arp([523, 659, 784, 1047], { at: .2, step: .1, type: 'triangle', gain: .16, len: .7 });
        tone(1047, 1, { at: .6, type: 'triangle', gain: .14 }); tone(1319, 1, { at: .6, gain: .08 });
      } else if (record) arp([784, 988, 1175, 1568], { at: .2, step: .08, gain: .14, len: .6 });
      else if (steal) arp([1568, 1175], { at: .2, step: .1, gain: .1, len: .4 });
      else tone(784, .45, { at: .18, type: 'triangle', gain: .08 });
    }),
    // UNSOLD: a sad "womp womp"
    unsold: play(() => {
      knock(0, .9);
      tone(392, .32, { at: .15, type: 'triangle', gain: .14, slide: 349 });
      tone(330, .6, { at: .45, type: 'triangle', gain: .14, slide: 247 });
      noise(.5, { at: .2, f: 500, q: .7, gain: .05, attack: .2 });
    }),
    // a Right to Match card comes out: a card flip and a chime
    rtm: play(() => { noise(.12, { f: 3500, to: 1200, q: 1.5, gain: .2 }); arp([880, 1109, 1319], { at: .1, step: .07, gain: .12 }); }),
  };
})();
