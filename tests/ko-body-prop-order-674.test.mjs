// A knocked-out body is drawn among the props by depth, as a living fighter is: in front of a
// prop it is drawn after it, behind one before it (issue #674)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, mulberry32, stubContext } from './load-main.mjs';

const DT = 1 / 120;

// Three fighters and the Props setting on, with a log of what drawScene() draws, in order:
// ['prop', p] for a prop, ['body', f] for a fighter
function load() {
  const { game, window } = loadMain({
    search: '?count=3', random: mulberry32(1), stiff: true, ctx: stubContext(),
    globals: { performance: { now: () => 0 } },
    properties: { props: { value: true } },
    expose: `window.__drawn = [];
      drawProp = (orig => p => { window.__drawn.push(['prop', p]); orig(p); })(drawProp);
      drawFighter = (orig => f => { window.__drawn.push(['body', f]); orig(f); })(drawFighter);`,
  });
  for (let i = 0; i < 4; i++) game.update(DT);
  game.fx.length = 0; game.shots.length = 0;
  assert.ok(game.props.length > 0, 'no props laid out');
  game.props.splice(1);
  return {
    game, prop: game.props[0],
    // The place in the draw order of each of the things given
    order(...things) {
      window.__drawn.length = 0; game.render();
      return things.map(t => window.__drawn.findIndex(d => d[1] === t));
    },
  };
}

test('a knocked-out body in front of a prop is drawn after it (#674)', () => {
  const w = load(), [ko, a, b] = w.game.fighters;
  ko.state = 'ko'; ko.z = w.prop.z + 16;
  a.z = w.prop.z + 30; b.z = w.prop.z + 40;
  const [p, k] = w.order(w.prop, ko);
  assert.ok(p >= 0 && k >= 0, 'prop or body not drawn');
  assert.ok(k > p, 'the knocked-out body (z ' + ko.z + ') is drawn before the prop (z ' + w.prop.z + ')');
});

test('a knocked-out body behind a prop is still drawn before it (#674)', () => {
  const w = load(), [ko, a, b] = w.game.fighters;
  ko.state = 'ko'; ko.z = w.prop.z - 10;
  a.z = w.prop.z + 30; b.z = w.prop.z + 40;
  const [p, k] = w.order(w.prop, ko);
  assert.ok(k < p, 'the knocked-out body behind the prop is drawn over it');
});

test('a living fighter behind a prop stays under it with a knocked-out body in front of it (#674)', () => {
  const w = load(), [ko, a, b] = w.game.fighters;
  ko.state = 'ko'; ko.z = w.prop.z + 16;
  a.z = w.prop.z - 10; b.z = w.prop.z + 40;
  const [p, k, fa, fb] = w.order(w.prop, ko, a, b);
  assert.ok(fa < p, 'the living fighter behind the prop is drawn over it');
  assert.ok(p < k && p < fb, 'a body in front of the prop is drawn under it');
});

test('with no prop between them a knocked-out body is still drawn under the living (#674)', () => {
  const w = load(), [ko, a, b] = w.game.fighters;
  ko.state = 'ko'; ko.z = w.prop.z + 30;
  a.z = w.prop.z + 16; b.z = w.prop.z + 20;
  const [k, fa, fb] = w.order(ko, a, b);
  assert.ok(k < fa && k < fb, 'the knocked-out body is drawn over a living fighter');
});
