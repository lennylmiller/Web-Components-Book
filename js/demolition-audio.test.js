/**
 * The sound module against a fake AudioContext, under Node's own runner:
 *
 *   node --test 'js/**\/*.test.js'
 *
 * The fake records the graph each sound builds, so a test can say what was
 * scheduled without a speaker. The load-bearing test is the explosion cap:
 * two rows detonating together must make one sound, not mush.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { EXPLOSION_GAP, bang, boing, explode, tick } from './demolition-audio.js';

const param = () => {
  const events = [];
  const record = kind => (value, time) => { events.push({ kind, value, time }); };
  return {
    events,
    setValueAtTime: record('set'),
    exponentialRampToValueAtTime: record('exp'),
    linearRampToValueAtTime: record('lin'),
  };
};

const fakeContext = () => {
  const nodes = [];
  const node = type => {
    const n = { kind: type, started: [], stopped: [], connections: [] };
    n.connect = target => { n.connections.push(target); return target; };
    n.start = t => n.started.push(t);
    n.stop = t => n.stopped.push(t);
    nodes.push(n);
    return n;
  };
  return {
    nodes,
    currentTime: 10,
    sampleRate: 48000,
    destination: { type: 'destination' },
    createOscillator: () => Object.assign(node('oscillator'), { frequency: param() }),
    createGain: () => Object.assign(node('gain'), { gain: param() }),
    createBiquadFilter: () => Object.assign(node('filter'), { frequency: param() }),
    createBufferSource: () => node('source'),
    createBuffer: (channels, length) => ({ getChannelData: () => new Float32Array(length) }),
  };
};

test('every sound is a silent no-op without a context', () => {
  assert.doesNotThrow(() => { boing(null, true); tick(null, 3); bang(null); });
  assert.equal(explode(null, [0, 50]), false);
});

test('boing: pitch falls for a tick and rises for an untick', () => {
  for (const [down, from, to] of [[true, 880, 140], [false, 140, 880]]) {
    const audio = fakeContext();
    boing(audio, down);
    const osc = audio.nodes.find(n => n.kind === 'oscillator');
    assert.equal(osc.frequency.events[0].value, from);
    assert.equal(osc.frequency.events[1].value, to);
    assert.deepEqual(osc.started, [10]);
  }
});

test('tick: one blip per numeral, rising across 3, 2, 1', () => {
  const pitches = [3, 2, 1].map(step => {
    const audio = fakeContext();
    tick(audio, step);
    return audio.nodes.find(n => n.kind === 'oscillator').frequency.events[0].value;
  });
  assert.ok(pitches[0] < pitches[1] && pitches[1] < pitches[2]);
});

test('bang: noise through a falling lowpass plus a thump, at the given delay', () => {
  const audio = fakeContext();
  bang(audio, 80);
  const source = audio.nodes.find(n => n.kind === 'source');
  const filter = audio.nodes.find(n => n.kind === 'filter');
  const thump = audio.nodes.find(n => n.kind === 'oscillator');
  assert.deepEqual(source.started, [10.08]);
  assert.deepEqual(thump.started, [10.08]);
  assert.ok(filter.frequency.events[0].value > filter.frequency.events[1].value, 'the cutoff sweeps down');
  assert.equal(source.connections[0], filter);
});

test('explode: one bang per burst, and a second explosion inside the gap is silent', () => {
  const audio = fakeContext();
  assert.equal(explode(audio, [0, 55, 120], 1000), true);
  assert.equal(audio.nodes.filter(n => n.kind === 'source').length, 3);
  assert.equal(explode(audio, [0, 55, 120], 1000 + EXPLOSION_GAP - 1), false);
  assert.equal(audio.nodes.filter(n => n.kind === 'source').length, 3);
  assert.equal(explode(audio, [0], 1000 + EXPLOSION_GAP), true);
  assert.equal(audio.nodes.filter(n => n.kind === 'source').length, 4);
});
