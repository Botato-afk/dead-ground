// Synth building blocks shared by the sound effects (audio.js), the score (music.js), the
// finale's rock (rock.js) and the cutscene vehicle loops. Plain functions over an AudioContext;
// every voice is scheduled at time t and cleans itself up with stop().

export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export function osc(ctx, type, f, t, end, dest, detune = 0) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = f;
  o.detune.value = detune;
  o.connect(dest);
  o.start(t);
  o.stop(end);
  return o;
}

// one-shot gain envelope: silence up to peak over attack, on an 'exp' (sound effects) or 'lin'
// (music) curve, then an exponential decay back to silence
export function env(g, t, attack, peak, decay, curve = 'exp') {
  g.gain.setValueAtTime(0.0001, t);
  if (curve === 'lin') g.gain.linearRampToValueAtTime(peak, t + attack);
  else g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

// struck: straight in at peak, exponential decay to floor (the rock kit)
export function strike(g, t, peak, dur, floor = 0.001) {
  g.gain.setValueAtTime(peak, t);
  g.gain.exponentialRampToValueAtTime(floor, t + dur);
}

// curve 'hit' strikes, 'exp' / 'lin' use env
function shape(g, t, curve, attack, peak, dur) {
  if (curve === 'hit') strike(g, t, peak, dur);
  else env(g, t, attack, peak, dur, curve);
}

// ramp a param from wherever it is now to v, over rise seconds going up or fall going down
export function rampTo(p, v, t, rise, fall = rise) {
  p.cancelScheduledValues(t);
  p.setValueAtTime(p.value, t);
  p.linearRampToValueAtTime(v, t + (v > p.value ? rise : fall));
}

// fade a song's output to silence, then disconnect it (and any extra nodes) after ms
export function fadeOut(ctx, out, fade, ms, nodes = []) {
  rampTo(out.gain, 0, ctx.currentTime, fade);
  setTimeout(() => {
    out.disconnect();
    for (const n of nodes) n.disconnect();
  }, ms);
}

// delayed-onset sine LFO on an AudioParam (frequency in Hz or detune in cents)
export function vibrato(ctx, param, t, dur, rate, depth, delay = 0.3, tail = 0.2) {
  const lfo = ctx.createOscillator();
  lfo.frequency.value = rate;
  const lg = ctx.createGain();
  lg.gain.setValueAtTime(0, t);
  lg.gain.linearRampToValueAtTime(depth, t + delay);
  lfo.connect(lg).connect(param);
  lfo.start(t);
  lfo.stop(t + dur + tail);
}

// pitch-swept drum (kick, tom, boom, rock snare body): f0 falls to f1 over glide seconds
export function pitchDrum(ctx, dest, t, { type, f0, f1, glide, curve = 'lin', attack = 0, peak, decay, len }) {
  const o = ctx.createOscillator();
  if (type) o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + glide);
  const g = ctx.createGain();
  shape(g, t, curve, attack, peak, decay);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + len);
}

// a slice of the shared noise buffer through a filter, with a one-shot envelope (curve as in
// shape). Sound effects are `timed` (cutoff scheduled at t, optionally swept to freqEnd) and
// jitter the playback rate (rate + random * spread). Plays from a random offset up to `offset` s,
// looping round if the hit would outlast the buffer from there; music's linear swells stop tail
// after t + dur, the others also wait out their attack.
export function noiseBurst(ctx, buf, dest, t, { dur, peak, type, freq, q = 1, freqEnd, timed = false, curve = 'hit', attack = 0, rate = 1, spread = 0, offset = 1.5, loop, tail = 0.05 }) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const pr = spread ? rate + Math.random() * spread : 1;
  if (spread) src.playbackRate.value = pr;
  if (loop !== undefined) src.loop = loop;
  const f = ctx.createBiquadFilter();
  f.type = type;
  if (timed) {
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  } else f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  shape(g, t, curve, attack, peak, dur);
  src.connect(f).connect(g).connect(dest);
  const at = Math.random() * offset, end = t + dur + (curve === 'lin' ? 0 : attack) + tail;
  if (!loop && at + (end - t) * pr > buf.duration) src.loop = true;
  src.start(t, at);
  src.stop(end);
}

// continuous vehicle sound: looping noise through a lowpass, chopped by a square LFO; growl
// ({freq, cutoff, gain}) adds a low-passed sawtooth under it. Starts now, silent until out.gain
// is raised; sources are what to stop()
export function chopLoop(ctx, buf, dest, { cutoff, chop, rate, depth, growl }) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = cutoff;
  const ch = ctx.createGain();
  ch.gain.value = chop;
  const lfo = ctx.createOscillator();
  lfo.type = 'square';
  lfo.frequency.value = rate;
  const dg = ctx.createGain();
  dg.gain.value = depth;
  lfo.connect(dg).connect(ch.gain);
  const sources = [src, lfo];
  let gr = null, glp, gg;
  if (growl) {
    gr = ctx.createOscillator();
    gr.type = 'sawtooth';
    gr.frequency.value = growl.freq;
    glp = ctx.createBiquadFilter();
    glp.type = 'lowpass';
    glp.frequency.value = growl.cutoff;
    gg = ctx.createGain();
    gg.gain.value = growl.gain;
    sources.push(gr);
  }
  const out = ctx.createGain();
  out.gain.value = 0;
  src.connect(lp).connect(ch).connect(out);
  if (gr) gr.connect(glp).connect(gg).connect(out);
  out.connect(dest);
  for (const n of sources) n.start();
  return { out, lfo, growl: gr, sources };
}
