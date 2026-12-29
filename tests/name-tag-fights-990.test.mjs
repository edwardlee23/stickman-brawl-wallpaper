// Name tags keep to their heads over longer times (issue #990): a fighter breathing on a ledge, and whole
// fights with their replays. The rules of a tag's place are in name-tag-hop-990.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NAMES, FEW, v, load, far, onScreen, stand } from './name-tags.mjs';

for (const showhealth of [false, true]) test('the tag of a fighter breathing on a ledge at 200% stays with its head for 10 s, health bars ' + (showhealth ? 'on' : 'off'), () => {
  const w = load({ scale: 200, count: 2, showhealth: v(showhealth) });
  // Heads around 32.5, where the tag above the bar would touch the top of the screen
  for (const hy of [30, 32, 32.5, 33, 34, 36]) {
    const f = stand(w, hy), { alt } = f;
    let was = null, sway = 0;
    w.I.stepTag(f, 1);
    for (let i = 0; i < 600; i++) {
      // Its guard sways the head by 4 up and down, on top of the breath
      f.time += 1 / 60; f.alt = alt + 2 * Math.sin(i / 8);
      f.W = f.joints(); f.stepLook(1 / 60); f.V = f.viewJoints();
      w.I.stepTag(f, 1 / 60);
      w.game.render();
      const tag = w.tags().get(NAMES[0]), head = f.V.head;
      onScreen(tag, w.game, 'head at ' + hy);
      if (was) {
        assert.ok(far(tag, was.tag) <= far(head, was.head) + FEW, 'head at ' + hy + ', step ' + i + ': the tag moved ' + far(tag, was.tag));
        sway += far(tag, was.tag) - far(head, was.head);
      }
      was = { tag, head: { ...head } };
    }
    // Once beside the bar it stays there: a sway of the head is no reason to go back
    assert.ok(sway < 45, 'head at ' + hy + ': the tag moved ' + sway + ' more than the head in 10 s');
  }
});

// Every fighter of real fights: a tag goes where its body goes. A tag is placed across by the head, and up by
// the head or the hip, whichever is higher, so the farther of the two counts there; a body that jumped, or was
// out of sight, takes its tag along
for (const scale of [100, 150, 200]) test('in a fight at ' + scale + '% no tag moves more than ' + FEW + ' farther in a frame than its body, in a replay too', () => {
  const w = load({ scale, seed: 29, knockoutreplay: v(true), roundtime: v(0) }), prev = new Map();
  let n = 0, replayed = 0, slid = 0;
  // A minute, and on to the end of the round for a replay
  for (let i = 0; i < 60 * 60 || (replayed <= 100 && i < 60 * 180); i++) {
    const tags = w.frame(), playing = w.I.replay.phase === 'play';
    for (const f of w.I.drawn) {
      const name = NAMES[f.id], tag = tags.get(name), p = prev.get(name);
      if (!tag) { prev.delete(name); continue; }
      onScreen(tag, w.game, name + ', frame ' + i);
      const now = { tag, head: f.head, hip: f.hip, playing };
      if (p && p.playing === playing) {
        const by = Math.hypot(now.head.x - p.head.x, Math.max(Math.abs(now.head.y - p.head.y), Math.abs(now.hip.y - p.hip.y)));
        if (by < 40) {
          n++; if (playing) replayed++;
          if (tag.x !== p.tag.x && Math.abs((tag.x - now.head.x) - (p.tag.x - p.head.x)) > 1) slid++;
          assert.ok(far(tag, p.tag) <= by + FEW, name + ', frame ' + i + (playing ? ' of a replay' : '') + ': the tag moved ' + far(tag, p.tag).toFixed(1) + ', its body ' + by.toFixed(1));
        }
      }
      prev.set(name, now);
    }
  }
  assert.ok(n > 5000, 'only ' + n + ' tags seen');
  assert.ok(replayed > 100 && slid > 50, replayed + ' in a replay, ' + slid + ' on their way');
});
