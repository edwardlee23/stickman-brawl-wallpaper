// A crate, a barrel, a broken prop's planks and the substitution's log can be seen on every Plain
// background: where their wood does not stand 3:1 against it, their outline does (issue #960). What
// is drawn on the wood stays dark, and so does the outline wherever the wood stands out by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas } from './draw-log.mjs';
import { parse, contrast } from './color-math.mjs';

const WOOD = '#a0703f', DARK = '#5a3d22';
const canvas = logCanvas();
const { window } = loadMain({ canvas, expose: 'window.__in = { cfg, drawProp, drawFx, FLOOR };' });
const { cfg, drawProp, drawFx, FLOOR } = window.__in;
const DEFAULT = cfg.bg;
const prop = (kind, hp) => () => drawProp({ kind, s: FLOOR, x: 300, z: 20, w: 28, h: 30, hp });
// What draws each thing, how many strokes make its outline, and how many more lie on its wood
const THINGS = {
  crate: [prop('crate', 2), 1, 2],
  'cracked crate': [prop('crate', 1), 1, 3],
  barrel: [prop('barrel', 2), 1, 2],
  'cracked barrel': [prop('barrel', 1), 1, 3],
  plank: [() => drawFx({ type: 'planks', x: 300, y: 300, t: 0, dur: 1.6, bits: [{ vx: 0, vy: 0, tl: 1, len: 10, spin: 0 }] }, 1), 1, 0],
  log: [() => drawFx({ type: 'log', x: 300, y: 300, dir: 1, t: 0, dur: 1 }, 0), 2, 1],
};
// The stroke colors of a thing drawn on background color bg, told apart as its outline and the
// lines on its wood: a log's grain is its one stroke of an open line, between its two outlines
function strokes(name, bg, theme = 'plain') {
  Object.assign(cfg, { bg, bgTheme: theme });
  canvas.log.length = 0;
  // Whatever was drawn before left the context in its own colors and widths
  Object.assign(canvas.getContext(), { fillStyle: '#123456', strokeStyle: '#123456', globalAlpha: 0.3, lineWidth: 9, lineJoin: 'bevel' });
  THINGS[name][0]();
  assert.ok(canvas.log.some(e => e.k.startsWith('fill') && e.fillStyle === WOOD), name + ': no wood');
  const cols = canvas.log.filter(e => e.k.startsWith('stroke')).map(e => e.strokeStyle), [, edges, inner] = THINGS[name];
  assert.equal(cols.length, edges + inner, name + ': ' + cols.length + ' strokes');
  return name === 'log' ? { edge: [cols[0], cols[2]], inner: [cols[1]] } : { edge: cols.slice(0, edges), inner: cols.slice(edges) };
}

test('on a grid of Plain backgrounds the wood or its whole outline stands 3:1 or more (#960)', () => {
  const faint = [];
  let moved = 0;
  for (let r = 0; r < 18; r++) for (let g = 0; g < 18; g++) for (let b = 0; b < 18; b++) {
    const bg = [r * 15, g * 15, b * 15], wood = contrast(parse(WOOD), bg);
    for (const name of Object.keys(THINGS)) {
      const { edge, inner } = strokes(name, 'rgb(' + bg + ')');
      for (const c of edge) {
        if (c !== DARK) moved++;
        const best = Math.max(wood, contrast(parse(c), bg));
        if (best < 3) faint.push(name + ' on ' + bg + ': ' + c + ', ' + best.toFixed(2) + ':1');
      }
      for (const c of inner) assert.equal(c, DARK, name + ' on ' + bg + ': a line on the wood');
    }
  }
  assert.equal(faint.length, 0, faint.length + ' too faint, as ' + faint[0]);
  assert.ok(moved > 0, 'no outline moved');
});

// The widths the outline and the lines on the wood are drawn at, all at full strength, whatever was drawn before
test('each thing keeps the weight of its lines, and none is see-through (#960)', () => {
  const WIDTHS = { crate: [1.4, 1, 1], 'cracked crate': [1.4, 1, 1, 1.2], barrel: [1.4, 1.6, 1.6], 'cracked barrel': [1.4, 1.6, 1.6, 1.2], plank: [0.8], log: [1.2, 1.2, 1.2] };
  for (const name of Object.keys(THINGS)) {
    strokes(name, DEFAULT);
    const wood = canvas.log.filter(e => e.k.startsWith('stroke') || e.fillStyle === WOOD), drawn = wood.filter(e => e.k.startsWith('stroke'));
    assert.deepEqual(drawn.map(e => e.lineWidth), WIDTHS[name], name);
    for (const e of wood) assert.equal(e.globalAlpha, 1, name);
    if (name !== 'plank' && name !== 'log') for (const e of drawn) assert.equal(e.lineJoin, 'round', name);
  }
});

test('on the default, white and every drawn background the outline keeps its color (#960)', () => {
  const on = [[DEFAULT, 'plain'], ['rgb(255,255,255)', 'plain'], ...['dojo', 'rooftop', 'comic', 'daynight'].map(t => ['rgb(102,102,102)', t])];
  for (const [bg, theme] of on) for (const name of Object.keys(THINGS)) {
    const { edge, inner } = strokes(name, bg, theme);
    assert.deepEqual([...new Set([...edge, ...inner])], [DARK], name + ' on ' + bg + ', ' + theme);
  }
});

test('the line on the log is drawn alone, not with the path drawn before it (#970)', () => {
  const ctx = canvas.getContext();
  ctx.beginPath(); ctx.moveTo(1, 1); ctx.lineTo(2, 2);
  canvas.log.length = 0;
  THINGS.log[0]();
  const [line] = canvas.log.filter(e => e.k === 'stroke');
  assert.equal(line.path.length, 1, line.path.length + ' lines in its path');
});
