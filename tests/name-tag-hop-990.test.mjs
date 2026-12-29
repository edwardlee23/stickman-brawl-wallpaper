// A name tag goes from above its health bar to beside it, and back, at a pace of its own (issue #990): at a
// Figure size of 175% to 200% a head on a ledge stood right where the tag changed sides, so breathing
// sent the text about 45 to the side and back, over and over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NAMES, FEW, v, load, far, onScreen, stand } from './name-tags.mjs';

test('the tag of a fighter jumping to the top of the screen at 100% goes beside the bar and back at its own pace', () => {
  const w = load({ count: 2 }), { game } = w;
  const f = stand(w, 60), alt = f.alt;
  let was = null, beside = false;
  for (let i = 0; i < 120; i++) {
    // Up 50 and down again in 1.5 s, then half a second on the ground
    f.alt = alt + 50 * Math.sin(Math.PI * Math.min(i / 90, 1));
    f.W = f.joints(); f.V = null;
    w.I.stepTag(f, 1 / 60);
    w.game.render();
    const tag = w.tags().get(NAMES[0]), head = f.W.head;
    onScreen(tag, game, 'step ' + i);
    if (was) assert.ok(far(tag, was.tag) <= far(head, was.head) + FEW, 'step ' + i + ': the tag moved ' + far(tag, was.tag));
    beside ||= Math.abs(tag.x - head.x - 16) < 1e-6;
    was = { tag, head };
  }
  assert.ok(beside, 'the tag never got beside the bar');
  assert.ok(Math.abs(was.tag.x + was.tag.w / 2 - was.head.x) < 1e-6, 'the tag did not come back above the bar');
});

test('a tag beside the bar goes left of it near the right wall, and back right over 12 in from there', () => {
  const w = load({ count: 2 }), { game } = w;
  // The longest name takes 12 em of 9 and the 16 from the head to it; the head turns back 24 before
  const fits = game.worldW - 16 - 12 * 9;
  const f = stand(w, 25, game.worldW / 2);
  const go = x => { f.x += x - f.W.head.x; f.W = f.joints(); f.V = null; w.I.stepTag(f, 1); return f.tag; };
  assert.equal(go(fits - 25), 1);
  assert.equal(go(fits - 1), 1);
  // Under the bar: 3 is left of it, and 1 right (#1035)
  assert.equal(go(fits + 1), 3);
  assert.equal(go(fits - 23), 3);
  assert.equal(go(fits - 25), 1);
});

test('in a world too narrow for the longest name on either side, a tag goes to the side with more room', () => {
  const w = load({ count: 2 }, { width: 300, height: 1080 }), mid = w.game.worldW / 2, f = stand(w, 25, mid);
  for (const [x, side] of [[mid - 3, 1], [mid + 3, -1]]) {
    f.x += x - f.W.head.x; f.W = f.joints(); f.V = null; f.tag = undefined;
    w.I.stepTag(f, 1 / 60);
    assert.equal(f.tag, side, 'head at ' + x + ' of ' + w.game.worldW);
  }
});

test('a tag takes a third of a second to go round the end of the bar', () => {
  const w = load({ count: 2 }), f = stand(w, 25);
  f.tag = 0;
  w.I.stepTag(f, 0.125);
  assert.equal(f.tag, 0.375);
});

test('a tag stands on its baseline whatever was drawn before it', () => {
  const w = load({ count: 2 }), f = stand(w, 60);
  w.canvas.getContext('2d').textBaseline = 'top';
  w.canvas.log.length = 0; w.I.drawNameTags([f]);
  assert.deepEqual(w.canvas.log.map(e => e.textBaseline), ['alphabetic']);
});

test('a tag comes back in its place, not on its way, once its fighter is seen again', () => {
  const w = load({ count: 2 }), f = stand(w, 25);
  w.I.stepTag(f, 1 / 60);
  assert.equal(f.tag, 1);
  f.invis = true; w.I.stepTag(f, 1 / 60);
  f.invis = false; f.alt -= 60; f.W = f.joints(); w.I.stepTag(f, 1 / 60);
  assert.equal(f.tag, 0);
});

test('a tag is drawn on its way between two steps, live and in a replay', () => {
  const w = load({ count: 2, knockoutreplay: v(true) }), f = stand(w, 25);
  w.I.takeBefore(); f.V = f.V1 = f.W; f.tag = 0; w.I.takeBefore(); f.tag = 0.5; w.I.recordReplay();
  w.I.renderBetween(0.5);
  const seen = [w.I.drawn.find(d => d.id === f.id).tag];
  f.tag = 1; w.I.recordReplay();
  w.I.replay.pos = w.I.replay.buf.length - 1.5; w.I.renderReplay();
  seen.push(w.I.drawn.find(d => d.id === f.id).tag);
  assert.deepEqual(seen, [0.25, 0.75]);
  assert.equal(f.tag, 1, 'drawing changed the fight');
});

test('a resize puts each tag in its place at once', () => {
  const w = load({ count: 2 }), f = stand(w, 25);
  f.tag = 0.5;
  w.I.resize();
  assert.equal(f.tag, undefined);
});
