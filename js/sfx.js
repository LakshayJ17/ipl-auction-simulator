'use strict';
/* =====================================================================
   SFX: the auction room's sounds, all made on the fly with the Web Audio
   API (no sound files to download, so they work offline too). Mute with
   the 🔊 button in the top bar or the M key; the choice is remembered.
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
    out = ctx.createGain(); out.gain.value = 1; out.connect(comp);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }
  // iPhones: play through the silent switch, like a game or video does (Safari 17+)
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { }
  // Phones only count the END of a tap (touchend / pointerup / click) as permission to play,
  // so listen for all of them; iOS can also leave the context 'interrupted' after a call or app switch.
  const unlock = () => { if (!on) return; const c = audio(); if (c && c.state !== 'running' && c.state !== 'closed') c.resume().catch(() => { }); };
  ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(ev => addEventListener(ev, unlock, { capture: true, passive: true }));
  const ready = () => {
    if (!on || !ctx || document.visibilityState === 'hidden') return false;
    if (ctx.state !== 'running') { ctx.resume().catch(() => { }); return false; }
    return true;
  };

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
  // soft, rounded notes only (sine waves with a gentle fade): no hiss, no buzz
  const bell = (f, at = 0, gain = .18, len = .6) => { tone(f, len, { at, gain, attack: .012 }); tone(f * 2, len * .6, { at, gain: gain * .18, attack: .012 }); };
  const chime = (notes, at = 0, step = .11, gain = .16, len = .7) => notes.forEach((f, i) => bell(f, at + i * step, gain, len));
  // the gavel: one muffled wooden tap
  const tap = (at = 0, gain = .35) => { tone(150, .14, { at, gain, slide: 90, attack: .003 }); noise(.03, { at, type: 'lowpass', f: 900, gain: gain * .4, attack: .002 }); };

  const play = fn => (...a) => { if (!ready()) return; try { fn(...a); } catch (e) { } };
  // Kept deliberately sparse: a lot can see 40+ bids, so other clubs' bids, the going-once calls
  // and new lots make no sound. Only your own bid and the result of each lot do.
  return {
    get on() { return on; },
    toggle() { on = !on; try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { } if (on) { unlock(); setTimeout(() => this.bid(true), 60); } return on; },
    lot() { },
    call() { },
    // your paddle goes up: one soft pluck
    bid: play(mine => { if (mine) bell(880, 0, .22, .25); }),
    // SOLD: a gavel tap and a short chime; a brighter one when he's yours or it's a record
    sold: play(({ mine, record } = {}) => {
      tap();
      if (mine) chime([523, 659, 784, 1047], .08, .1, .15, .8);
      else if (record) chime([659, 784, 988], .08, .1, .12, .6);
      else bell(659, .08, .14, .45);
    }),
    // UNSOLD: two quiet falling notes
    unsold: play(() => { bell(392, 0, .14, .35); bell(330, .16, .14, .5); }),
    // a Right to Match card: two notes asking a question
    rtm: play(() => chime([659, 880], 0, .12, .12, .5)),
  };
})();
