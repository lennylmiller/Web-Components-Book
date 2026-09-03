/**
 * The sounds on todo.html, synthesised: nothing is fetched. Every function
 * takes the AudioContext rather than owning one, because a context may only
 * be created inside a user gesture and the page is where the gestures are.
 * A null context, or an engine without Web Audio, makes every sound a
 * silent no-op and everything else still runs.
 *
 *   boing(audio, down)   the ricochet spring; down for a tick, up for an untick
 *   tick(audio, step)    one short blip per numeral of the countdown, rising
 *   explode(audio, delays)  the bangs, one per burst, capped so that two rows
 *                        detonating together do not turn to mush
 */

import { STEPS, TICK_HZ } from './demolition.js';

/**
 * Two rows can be counting down at once, and two blasts a hundred
 * milliseconds apart are noise. Only the first explosion inside this window
 * makes a sound; the second is visual only.
 */
export const EXPLOSION_GAP = 500;

let lastExplosion = -Infinity;

/** A spring: a sine whose pitch sweeps and wobbles as it settles. */
export function boing(audio, down) {
  if (!audio) return;
  try {
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const wobble = audio.createOscillator();
    const wobbleGain = audio.createGain();
    const gain = audio.createGain();
    const [from, to] = down ? [880, 140] : [140, 880];
    const [wobbleFrom, wobbleTo] = down ? [14, 4] : [4, 14];

    osc.type = 'sine';
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + 0.45);

    wobble.type = 'sine';
    wobble.frequency.setValueAtTime(wobbleFrom, t);
    wobble.frequency.exponentialRampToValueAtTime(wobbleTo, t + 0.45);
    wobbleGain.gain.setValueAtTime(120, t);
    wobbleGain.gain.exponentialRampToValueAtTime(10, t + 0.45);
    wobble.connect(wobbleGain).connect(osc.frequency);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.35, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);

    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    wobble.start(t);
    osc.stop(t + 0.5);
    wobble.stop(t + 0.5);
  } catch { /* no Web Audio: the bounce still happens */ }
}

/** One short blip, ~40 ms, higher for each numeral so the countdown tightens. */
export function tick(audio, step) {
  if (!audio) return;
  try {
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(TICK_HZ[STEPS - step] ?? TICK_HZ[0], t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.3, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.05);
  } catch { /* no Web Audio: the countdown still runs */ }
}

const noiseBuffers = new WeakMap();

/** Half a second of white noise, built once per context. */
const noiseFor = audio => {
  let buffer = noiseBuffers.get(audio);
  if (!buffer) {
    const length = Math.round(audio.sampleRate * 0.5);
    buffer = audio.createBuffer(1, length, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(audio, buffer);
  }
  return buffer;
};

/**
 * One bang, `delay` ms from now: white noise through a lowpass whose cutoff
 * sweeps down, plus a low sine thump, under a very fast attack and a ~400 ms
 * decay.
 */
export function bang(audio, delay = 0) {
  if (!audio) return;
  try {
    const t = audio.currentTime + Math.max(0, delay) / 1000;

    const noise = audio.createBufferSource();
    noise.buffer = noiseFor(audio);
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200, t);
    filter.frequency.exponentialRampToValueAtTime(180, t + 0.4);
    const noiseGain = audio.createGain();
    noiseGain.gain.setValueAtTime(0.0001, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.5, t + 0.008);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    noise.connect(filter).connect(noiseGain).connect(audio.destination);
    noise.start(t);
    noise.stop(t + 0.45);

    const thump = audio.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(95, t);
    thump.frequency.exponentialRampToValueAtTime(38, t + 0.3);
    const thumpGain = audio.createGain();
    thumpGain.gain.setValueAtTime(0.0001, t);
    thumpGain.gain.exponentialRampToValueAtTime(0.6, t + 0.006);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    thump.connect(thumpGain).connect(audio.destination);
    thump.start(t);
    thump.stop(t + 0.4);
  } catch { /* no Web Audio: the blast is silent */ }
}

/**
 * The bangs for one explosion, one per burst at that burst's delay. Returns
 * whether it sounded: false with no context, and false when another
 * explosion sounded less than EXPLOSION_GAP ms ago.
 */
export function explode(audio, delays, now = performance.now()) {
  if (!audio) return false;
  if (now - lastExplosion < EXPLOSION_GAP) return false;
  lastExplosion = now;
  for (const delay of delays) bang(audio, delay);
  return true;
}
