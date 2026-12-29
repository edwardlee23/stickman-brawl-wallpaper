// A name tag goes round the end of its health bar, not across it (issue #1035): it went from above the bar
// to beside it in a straight line, and the text, in the bar's own color, lay over the bar on the way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NAMES, v, load, crosses, stand } from './name-tags.mjs';

const TAG = 0.85;   // A tag's alpha in full
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, what + ': ' + a + ', not ' + b);

// The issue's runs, with its names
const names = ['ALEXANDERSON', 'LYNX', 'MAXIMILIAN', 'BO', 'EVELYN', 'FAY'];
for (const [scale, platforms] of [[200, true], [200, false], [100, true]]) {
  test('in 60 s of a fight at ' + scale + '%, ledges ' + (platforms ? 'on' : 'off') + ', no name lies across its health bar', () => {
    const w = load({ scale, names, platforms: v(platforms), roundtime: v(0), knockoutreplay: v(true) });
    let n = 0, moved = 0, faint = 0;
    for (let i = 0; i < 60 * 60; i++) {
      const tags = w.frame();
      for (const d of w.I.drawn) {
        const tag = tags.get(names[d.id]);
        if (!tag) continue;
        n++;
        if (d.tag % 1) moved++;
        if (tag.alpha < TAG / 2) faint++;
        else assert.ok(!crosses(tag, d.bar), names[d.id] + ', frame ' + i + ': over the bar, at ' + d.tag);
        assert.ok(tag.alpha === 0 || !crosses(tag, d.bar), names[d.id] + ', frame ' + i + ': faint over the bar');
      }
    }
    assert.ok(n > 5000 && moved > 20, n + ' tags, ' + moved + ' on their way');
    // It gets out of the way in time but for the fastest leaps
    assert.ok(faint < n * 0.02, faint + ' of ' + n + ' tags faded out');
  });
}

// Fighter 0's tag drawn at a place of the loop round its bar, its head hy below the top of the screen
function drawnAt(w, f, at) {
  f.tag = at; w.canvas.log.length = 0; w.I.drawNameTags([f]);
  return { ...w.tags().get(NAMES[0]), bar: w.I.drawn.length ? w.I.drawn[0].bar : null };
}
function posed(hy, scale = 100) {
  const w = load({ count: 2, scale }), f = stand(w, hy);
  f.V = f.W;   // drawn lists the bodies that have drawn joints
  return { w, f };
}

test('a tag goes all the way across before it goes down beside the bar, at one pace, and stays in full', () => {
  const { w, f } = posed(60), above = drawnAt(w, f, 0), right = drawnAt(w, f, 1), left = drawnAt(w, f, -1);
  near(above.y, above.bar.y - 3, 'above'); near(right.y, right.bar.y + 5, 'beside');
  near(right.x, right.bar.x + 29, 'right'); near(left.x + left.w, left.bar.x - 3, 'left');
  for (const [end, sign] of [[right, 1], [left, -1]]) {
    let was = above, turned = false;
    const step = (Math.abs(end.x - above.x) + 8) / 50;
    for (let i = 1; i <= 50; i++) {
      const tag = drawnAt(w, f, sign * i / 50);
      assert.ok(!crosses(tag, tag.bar), 'over the bar at ' + sign * i / 50);
      assert.equal(tag.alpha, TAG);
      near(Math.abs(tag.x - was.x) + Math.abs(tag.y - was.y), step, 'its step at ' + sign * i / 50);
      if (tag.y > above.y + 1e-6) { near(tag.x, end.x, 'across'); turned = true; }
      was = tag;
    }
    assert.ok(turned);
  }
});

test('a tag at the top of the screen changes sides under its bar, clear of it and in full', () => {
  const { w, f } = posed(22), turn = w.game.worldW - 16 - 12 * 9;
  w.I.stepTag(f, 1);
  assert.equal(f.tag, 1);
  f.x += turn + 5 - f.W.head.x; f.W = f.V = f.joints();
  const seen = [];
  for (let i = 0; i < 60; i++) {
    w.I.stepTag(f, 1 / 60);
    const tag = drawnAt(w, f, f.tag);
    assert.ok(!crosses(tag, tag.bar), 'over the bar at ' + f.tag);
    near(tag.alpha, TAG, 'faded at ' + f.tag);
    seen.push(f.tag);
  }
  assert.ok(seen.some(at => Math.abs(at - 2) < 0.05), 'it did not pass under the bar');
  assert.equal(seen.at(-1), 3);
  const under = drawnAt(w, f, 2);
  near(under.x + under.w / 2, f.W.head.x, 'under, centred');
  near(under.y, under.bar.y + 4.5 + 7.2, 'under');
  assert.ok(drawnAt(w, f, 1.5).x > under.x && drawnAt(w, f, 2.5).x < under.x, 'on the wrong side');
  // Round and round: 4 later it stands in the same place, and goes on from there
  for (const at of [-0.5, 0.5, 1, 2.5]) {
    const a = drawnAt(w, f, at), b = drawnAt(w, f, at + 8);
    near(a.x, b.x, 'across at ' + at); near(a.y, b.y, 'up at ' + at);
  }
  f.x = 100; f.W = f.V = f.joints();
  for (const top of [0, 4, 8]) { f.tag = top + 0.5; w.I.stepTag(f, 1); assert.equal(f.tag, top + 1); }
});

test('a tag comes back above the bar on the way that is on screen', () => {
  const { w, f } = posed(60), { worldW } = w.game;
  const goes = (x, at) => { f.x += x - f.W.head.x; f.W = f.V = f.joints(); f.tag = at; w.I.stepTag(f, 0.01); return Math.sign(f.tag - at); };
  // Round the right end by the left wall, round the left one by the right wall
  assert.equal(goes(60, 1.5), -1);
  assert.equal(goes(60, 2.5), -1);
  assert.equal(goes(worldW - 20, 1.5), 1);
  assert.equal(goes(worldW - 20, 2.5), 1);
  // Beside the bar it goes straight back up, whichever side it would go to now
  for (const x of [60, worldW - 20]) {
    assert.equal(goes(x, 1), -1);
    assert.equal(goes(x, 3), 1);
    assert.equal(goes(x, 5), -1);
  }
  f.tag = 3; w.I.stepTag(f, 1);
  assert.equal(f.tag, 4);
});

test('a tag sets out for the side of the bar as its fighter leaps for the top, or gets up on a ledge there', () => {
  const { w, f } = posed(100);
  const goal = o => { Object.assign(f, { state: 'idle', va: 0, tag: 0 }, o); w.I.stepTag(f, 0.01); return f.tag; };
  assert.equal(goal({}), 0);
  const room = f.W.head.y - 20.5, leap = up => Math.sqrt(2 * 1400 * up);
  // It turns aside where the text would touch the top edge: under 9 of room at the peak, or on the ledge
  assert.equal(goal({ state: 'air', va: leap(room - 12) }), 0);
  assert.ok(goal({ state: 'air', va: leap(room - 6) }) > 0);
  assert.ok(goal({ state: 'launched', va: leap(room - 6) }) > 0);
  assert.equal(goal({ state: 'air', va: -leap(room - 6) }), 0);
  // A ledge at the height of the jump ceiling, the body lying on it with its head far down
  const { alt } = f;
  f.surfaceAlt = () => w.game.groundY(f.z) - 110;
  assert.ok(goal({ state: 'getup' }) > 0);
  assert.equal(goal({ state: 'down' }), 0, 'lying, it stays above');
  assert.equal(f.alt, alt);
  // It turns to the side that has room where it will stand, not where its head lies
  f.x = w.game.worldW - 60;
  assert.ok(f.W.head.x < w.game.worldW / 2);
  assert.ok(goal({ state: 'getup' }) < 0);
});

test('a tag on its way fades as the bar comes within 2 of it, and one in place does not', () => {
  // At the top of the screen the text stands on 9, so a bar at y is y - 9 under it
  for (const [y, share] of [[8, 0], [9, 0], [10, 0.5], [11, 1]]) {
    const { w, f } = posed(20.5 + y);
    near(drawnAt(w, f, 0.1).alpha, TAG * share, 'the bar at ' + y);
    assert.equal(drawnAt(w, f, 0).alpha, TAG);
    assert.equal(drawnAt(w, f, 1).alpha, TAG);
  }
  // Pushed over the bar by a wall, it still shows in place, but not beside a body getting up
  const { w, f } = posed(60);
  f.x = w.game.worldW - 20; f.W = f.V = f.joints();
  assert.ok(crosses(drawnAt(w, f, 1), drawnAt(w, f, 1).bar));
  assert.equal(drawnAt(w, f, 1).alpha, TAG);
  f.state = 'getup';
  assert.equal(drawnAt(w, f, 1).alpha, 0);
});

test('a tag has the color of its bar, and stays above it down to the last bit of room there', () => {
  const { w, f } = posed(33), ctx = w.canvas.getContext('2d');
  ctx.fillStyle = '#123456';
  f.tag = 0; w.canvas.log.length = 0; w.I.drawNameTags([f]);
  assert.notEqual(w.canvas.log.at(-1).fillStyle, '#123456');
  w.I.stepTag(f, 0.01);
  assert.equal(f.tag, 0);
});

test('a frame drawn again draws its tags on their way the same', () => {
  const { w, f } = posed(60);
  assert.deepEqual(drawnAt(w, f, 0.4), drawnAt(w, f, 0.4));
  f.tag = 0.4; w.game.render();
  assert.equal(f.tag, 0.4);
});
