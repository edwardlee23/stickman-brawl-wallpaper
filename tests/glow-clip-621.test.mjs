// A glow drawn with a compositing mode other than source-over (glowOpFor) is clipped to a box
// that holds it: unclipped, Chrome blurs and blends a layer the size of the whole canvas for each
// such stroke, about 5 ms apiece at 1080p in software (issue #621). The box must hold all the
// glow reaches, so the picture stays the same pixel for pixel. A context that keeps the state
// a canvas keeps (transform, compositing mode, blur, line width, clip) checks every such draw
// of a fight with every special style, music and flashes on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

function glowContext(report) {
  let st = { gco: 'source-over', blur: 0, lw: 1, a: 1, d: 1, e: 0, f: 0, clip: null };
  const stack = [];
  let pts = [], rect = null;
  const dev = (x, y) => [st.a * x + st.e, st.d * y + st.f];
  const methods = {
    save() { stack.push({ ...st }); },
    restore() { if (stack.length) st = stack.pop(); },
    setTransform(a, b, c, d, e, f) { Object.assign(st, typeof a === 'object' ? { a: a.a, d: a.d, e: a.e, f: a.f } : { a, d, e, f }); },
    getTransform() { return { a: st.a, b: 0, c: 0, d: st.d, e: st.e, f: st.f }; },
    translate(x, y) { st.e += st.a * x; st.f += st.d * y; },
    scale(x, y) { st.a *= x; st.d *= y; },
    beginPath() { pts = []; rect = null; },
    moveTo(x, y) { pts.push(dev(x, y)); },
    lineTo(x, y) { pts.push(dev(x, y)); },
    quadraticCurveTo(cx, cy, x, y) { pts.push(dev(cx, cy), dev(x, y)); },
    arc(x, y, r) { pts.push(dev(x - r, y - r), dev(x + r, y + r)); },
    ellipse(x, y, rx, ry) { pts.push(dev(x - rx, y - ry), dev(x + rx, y + ry)); },
    rect(x, y, w, h) { const p = dev(x, y), q = dev(x + w, y + h); rect = [p[0], p[1], q[0], q[1]]; pts.push(p, q); },
    clip() {
      const c = st.clip, r = rect;
      st.clip = c ? [Math.max(c[0], r[0]), Math.max(c[1], r[1]), Math.min(c[2], r[2]), Math.min(c[3], r[3])] : r;
    },
    stroke() { check(true); },
    fill() { check(false); },
    fillRect(x, y, w, h) { pts = [dev(x, y), dev(x + w, y + h)]; check(false); },
    strokeRect(x, y, w, h) { pts = [dev(x, y), dev(x + w, y + h)]; check(true); },
    measureText: t => ({ width: String(t).length * 8 }),
  };
  function check(stroke) {
    if (!(st.blur > 0) || st.gco === 'source-over') return;
    report.draws++;
    if (!st.clip) { report.bad.push('unclipped glow'); return; }
    // A layer that starts anywhere but the canvas's top left corner draws edges a little differently
    if (st.clip[0] !== 0 || st.clip[1] !== 0) { report.bad.push('glow clipped from ' + st.clip[0] + ',' + st.clip[1] + ', not the top left corner'); return; }
    // How far the blur reaches (Skia's Gaussian: under 0.9 b + 2 device pixels), and half a line
    const m = 0.9 * st.blur + 2 + (stroke ? st.lw * st.a / 2 : 0);
    for (const [x, y] of pts) {
      const c = st.clip;
      // Its top and left edges are the canvas's, past which nothing is drawn
      if (x + m > c[2] || y + m > c[3]) {
        report.bad.push('glow at ' + x.toFixed(1) + ',' + y.toFixed(1) + ' reaches past its clip ' + c.map(v => v.toFixed(1)).join(','));
        return;
      }
    }
  }
  const self = new Proxy({}, {
    get: (_, k) => methods[k] || (() => ({ addColorStop() {} })),
    set: (_, k, v) => {
      if (k === 'globalCompositeOperation') st.gco = v;
      else if (k === 'shadowBlur') st.blur = v;
      else if (k === 'lineWidth') st.lw = v;
      return true;
    },
  });
  return self;
}

for (const [width, height, dpr] of [[1280, 720, 1], [1920, 1080, 1.5]]) {
  test('every glow drawn with glowOpFor is clipped to a box that holds it, ' + width + ' x ' + height + ' at dpr ' + dpr + ' (#621)', () => {
    const report = { draws: 0, bad: [] };
    let next = null;
    const v = x => ({ value: x });
    loadMain({
      search: '?count=8&seed=3', random: null, width, height, dpr, ctx: glowContext(report),
      globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; } },
      properties: {
        reducemotion: v(false), audioreactive: v(true), items: v(true), platforms: v(true),
        styleboxing: v(false), stylemuaythai: v(false), styletaekwondo: v(false), stylejudo: v(false), stylewrestling: v(false),
        stylesumo: v(false), stylecapoeira: v(false),
      },
    });
    for (let i = 0, t = 0; i < 40 * 30; i++) next(t += 1000 / 30);
    assert.ok(report.draws > 100, 'only ' + report.draws + ' glows were drawn: the fight did not show the specials');
    assert.deepEqual(report.bad.slice(0, 5), []);
  });
}
