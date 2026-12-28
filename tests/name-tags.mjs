// Name tags for the tests of issue #990: a fight whose tags are read from what it draws
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { logCanvas, textWidth } from './draw-log.mjs';

export const NAMES = ['ALEXANDER', 'BO', '火柴人格鬥火柴人格鬥火柴', 'DEE', 'EVELYN', 'FAY'];
// The most a tag may move in a frame beyond what its body does, in world units
export const FEW = 5;
export const v = value => ({ value });

// A fight run by the real frame loop. frame() draws one and returns the tag of each name in it: its left
// x, baseline y, width and text size, in world units
export function load({ scale = 100, count = 6, seed = 7, ...properties } = {}, size = {}) {
  const canvas = logCanvas();
  let next = null, t = 0;
  const { game, window } = loadMain({
    search: '?count=' + count + '&mode=ffa', seed, canvas, ...size,
    document: { createElement: () => logCanvas() },
    globals: { performance: { now: () => t }, requestAnimationFrame: cb => { next = cb; } },
    properties: { fighternames: v(NAMES.join(',')), figurescale: v(scale), platforms: v(true), reducemotion: v(true), ...properties },
    // drawn: the head and hip each body was last drawn with, in a replay its recorded ones
    expose: `window.__in = { replay, stepTag, takeBefore, renderBetween, recordReplay, renderReplay, resize };
      const drawTags = drawNameTags;
      drawNameTags = list => {
        window.__in.drawn = list.filter(f => f.V).map(f => ({ id: f.id, tag: f.tag, head: { ...f.V.head }, hip: { ...f.V.hip } }));
        drawTags(list);
      };
      window.__in.drawNameTags = drawNameTags;`,
  });
  const tags = () => {
    const found = new Map();
    for (const e of canvas.log) if (e.k === 'fillText' && NAMES.includes(e.a[0])) {
      const w = textWidth(e.a[0], e.font), size = Number(/([\d.]+)px/.exec(e.font)[1]);
      found.set(e.a[0], { x: e.textAlign === 'center' ? e.a[1] - w / 2 : e.a[1], y: e.a[2], w, size });
    }
    canvas.log.length = 0;
    return found;
  };
  return { game, canvas, I: window.__in, tags, frame(ms = 1000 / 60) { canvas.log.length = 0; next(t += ms); return tags(); } };
}
export const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export function onScreen(tag, game, where) {
  assert.ok(tag.x >= -1e-6 && tag.x + tag.w <= game.worldW + 1e-6 && tag.y - tag.size >= -1e-6, where + ': the tag leaves the screen');
}

// Holds fighter 0 where it stands, idle, with its head hy below the top of the screen
export function stand(w, hy, x = w.game.worldW / 4) {
  for (const [i, f] of w.game.fighters.entries()) Object.assign(f, { state: 'idle', x: i ? w.game.worldW - 20 * i : x, z: 60, alt: 0, cool: 99 });
  const [f] = w.game.fighters;
  f.W = f.joints(); f.V = null;
  f.alt = f.W.head.y - hy; f.W = f.joints();
  return f;
}
