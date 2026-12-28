// Background themes at any screen size (#725, #726): the dojo's row of windows is centered on
// the wall, and every theme's scenery is sized from the screen's height, so the same aspect
// ratio gives the same picture at 720p, 1080p, 1440p and 4K, whatever the Figure size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

// A 2D context that logs every method call as [name, ...args] and every property set as
// ['=name', value]; methods return the same recorder, so gradients log their stops too
function recorder(log) {
  const self = new Proxy(function () {}, {
    get: (_, k) => (k === Symbol.toPrimitive ? () => '' : (...args) => { log.push([k, ...args]); return self; }),
    set: (_, k, v) => { log.push(['=' + String(k), v]); return true; },
  });
  return self;
}

// The calls that painted the backdrop cache for theme at width x height (at 23:00, so Day and
// night shows its stars and lit windows)
function backdrop(theme, width, height, props = {}) {
  const made = [];
  let next = null;
  const document = {
    createElement: () => {
      const c = { log: [], width: 0, height: 0, style: {} };
      c.getContext = () => recorder(c.log);
      made.push(c);
      return c;
    },
  };
  const { window } = loadMain({
    search: '?count=2', width, height, document, random: null,
    canvas: { getContext: () => recorder([]), style: {}, width: 0, height: 0 },
    window: { addEventListener: () => {} },
    globals: { performance: { now: () => 0 }, requestAnimationFrame: cb => { next = cb; }, Math, Object, Set, Map, JSON, Array, Number, String, Infinity, NaN },
  });
  window.__stickmanBrawl.bg.now = () => new Date(2026, 0, 1, 23, 0);
  window.wallpaperPropertyListener.applyUserProperties({ backgroundtheme: { value: theme }, ...props });
  next(16);
  return made.find(c => c.log.length).log;
}
// The fill style set last before log[i]
const fillAt = (log, i) => {
  for (let k = i; k >= 0; k--) if (log[k][0] === '=fillStyle') return typeof log[k][1] === 'string' ? log[k][1] : 'gradient';
};

test('the dojo centers its row of windows: the gaps at both ends are equal (#725)', () => {
  for (const [width, height] of [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3440, 1440], [3840, 2160], [1080, 1920], [720, 1280]]) {
    const log = backdrop('dojo', width, height);
    const panels = log.filter((e, i) => e[0] === 'fillRect' && fillAt(log, i) === '#29231a');
    const at = width + 'x' + height;
    assert.ok(panels.length >= 3, at + ': ' + panels.length + ' windows');
    const left = Math.min(...panels.map(e => e[1]));
    const right = width - Math.max(...panels.map(e => e[1] + e[3]));
    assert.ok(left > 0 && right > 0, at + ': a window touches the edge (' + left + ', ' + right + ')');
    assert.ok(Math.abs(left - right) <= 1, at + ': left gap ' + left + ', right gap ' + right);
  }
});

// The drawing calls of a log with every size divided by the screen's height, and the style
const DRAW = new Set(['fillRect', 'arc', 'moveTo', 'lineTo', 'createLinearGradient']);
// each is drawn in; an arc's angles are not sizes and stay as they are
const shape = (log, h) => log.map((e, i) => [e[0], fillAt(log, i), ...e.slice(1).map((v, k) => (typeof v === 'number' && !(e[0] === 'arc' && k > 2) ? v / h : v))])
  .filter(e => DRAW.has(e[0]));

test('each theme draws the same picture, scaled, at 720p, 1080p, 1440p and 4K (#726)', () => {
  for (const theme of ['dojo', 'rooftop', 'comic', 'daynight', 'arena']) {
    const want = shape(backdrop(theme, 1280, 720), 720);
    for (const [width, height] of [[1920, 1080], [2560, 1440], [3840, 2160]]) {
      const got = shape(backdrop(theme, width, height), height), at = theme + ' at ' + width + 'x' + height;
      const count = op => [got, want].map(s => s.filter(e => e[0] === op && e[1] !== undefined).length);
      for (const op of DRAW) assert.equal(...count(op), at + ': number of ' + op);
      assert.equal(got.length, want.length, at);
      got.forEach((e, i) => {
        assert.equal(e[0], want[i][0], at + ' call ' + i);
        assert.equal(e[1], want[i][1], at + ' call ' + i + ' style');
        e.slice(2).forEach((v, k) => assert.ok(Math.abs(v - want[i][k + 2]) < 1e-6, at + ' call ' + i + ': ' + e + ' against ' + want[i]));
      });
    }
  }
});

test('the scenery keeps its size whatever the Figure size (#726)', () => {
  // The skyline's buildings (their widths) and the comic dots (their places and sizes)
  const buildings = log => log.filter((e, i) => e[0] === 'fillRect' && fillAt(log, i) === '#0a0c14').map(e => e[3]);
  const dots = log => log.filter(e => e[0] === 'arc').map(e => e.slice(1, 4));
  for (const size of [60, 150]) {
    const props = { figurescale: { value: size } };
    assert.deepEqual(buildings(backdrop('rooftop', 1920, 1080, props)), buildings(backdrop('rooftop', 1920, 1080)), 'rooftop at ' + size + '%');
    assert.deepEqual(dots(backdrop('comic', 1920, 1080, props)), dots(backdrop('comic', 1920, 1080)), 'comic at ' + size + '%');
  }
});
