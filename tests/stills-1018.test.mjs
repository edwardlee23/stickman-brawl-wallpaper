// The stills of the settings whose captions name something a fight decides (issue #1018): the score after
// a red win, the king's crown, the boss's horns. record-settings.mjs --check replays the GIFs alone, and
// a change to any module of the fight can take a still's subject away from its seed. Each is played here
// as the recorder plays it, without a browser, up to the frame it is taken on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { SHOTS } from '../scripts/settings-shots.mjs';
import { FPS, fixedClock, pageQuery, exposeFighters } from '../scripts/record-demo.mjs';
import { setUpPage, startFrameAt } from '../scripts/record-settings.mjs';

function still(name) {
  const shot = SHOTS.find(s => s.name === name);
  const { game, window } = loadMain({
    search: pageQuery(shot.query + '&sound=0', shot.seed), random: null, patch: exposeFighters,
    prelude: fixedClock() + '\nglobalThis.requestAnimationFrame = cb => window.requestAnimationFrame(cb);',
  });
  setUpPage([shot.props, false, FPS], window);
  // The recorder steps once more for the frame it takes
  for (let i = 0; i <= startFrameAt(shot, null); i++) window.__step();
  return { game, fighters: [...window.__fighters()] };
}

test('the score in the picture of Show score is one after a red win (#509, #1018)', () => {
  const [red, blue] = still('show-score').game.score.wins;
  assert.ok(red > blue, 'RED ' + red + ' : ' + blue + ' BLUE');
});

// The one with the mark, standing where the whole of it shows: alive, not faded, and no other head over it
for (const [name, mark, on] of [['king', 'crown', f => f.king], ['boss', 'horns', f => f.boss]]) {
  test('the picture of ' + name + ' has the ' + mark + ' in view (#1018)', () => {
    const { game, fighters } = still(name), marked = fighters.filter(on);
    assert.equal(marked.length, 1);
    const [f] = marked, { x, y } = f.W.head;
    assert.ok(f.alive && !f.invis && f.alpha === 1, f.state);
    assert.ok(x > 40 && x < game.worldW - 40 && y > 40, 'its head is at ' + x + ', ' + y);
    for (const o of fighters) if (o !== f && o.alive) assert.ok(Math.hypot(o.W.head.x - x, o.W.head.y - y) > 30, '#' + o.id + ' stands over it');
  });
}
