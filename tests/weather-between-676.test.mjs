// Rain and snow are drawn between steps as the fighters are (issue #676): renderBetween(u) draws
// the weather u of the way through the last step, so it falls smoothly at any refresh rate,
// Speed and slow motion instead of jumping a whole step at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';

const T_LINE = 'const light = lightBackdrop(), t = weatherT, wide = worldW + 60;';

function load(weather) {
  return loadMain({
    window: { __wt: [] },
    patch: src => {
      if (!src.includes(T_LINE)) throw new Error('weather.js no longer has ' + T_LINE);
      return src.replace(T_LINE, () => T_LINE + ' window.__wt.push(t);');
    },
    expose: 'window.__in = { takeBefore, update, renderBetween, STEP, get weatherT() { return weatherT; } };',
    properties: { weather: { value: weather } },
  });
}

for (const weather of ['rain', 'snow']) {
  test(`${weather} is drawn between the last two steps, as the fighters are (issue #676)`, () => {
    const { window } = load(weather);
    const I = window.__in;
    for (let i = 0; i < 30; i++) { I.takeBefore(); I.update(I.STEP); }
    const end = I.weatherT;
    assert.ok(end > 0, 'the weather has not fallen');
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      window.__wt.length = 0;
      I.renderBetween(u);
      assert.equal(window.__wt.length, 1, 'the weather was not drawn once');
      assert.ok(Math.abs(window.__wt[0] - (end - I.STEP * (1 - u))) < 1e-9,
        `at u = ${u} the weather was drawn at ${window.__wt[0]}, expected ${end - I.STEP * (1 - u)}`);
      // Drawing leaves the weather's own clock where the step left it
      assert.equal(I.weatherT, end);
    }
  });
}
