// The specials live in a module of their own, specials.js (issue #743): one function per special's
// type, taking the fighter and the step, in a table updAttack calls. What they do is checked by the
// tests of each special; these check that the table is complete and that the fighter runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain, modules } from './load-main.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const load = () => {
  const { game, window } = loadMain({ expose: 'window.__in = { SPECIAL_RUN, MOVE_BY };' });
  return { game, ...window.__in };
};

// A module past this many lines has more than one subject: fighter.js had four when it had no room left
// under a limit of its own (#1084)
const MOST_LINES = 1200;
test('every module is under ' + MOST_LINES + ' lines (#1084)', () => {
  const long = modules.map(m => [m.name, m.text.split('\n').length - 1]).filter(([, n]) => n >= MOST_LINES);
  assert.deepEqual(long, [], 'move a subject into a module of its own');
});

test('the hits are in hits.js and the walls in walls.js, which a fighter is built on (#1084)', () => {
  const { window } = loadMain({ expose: 'window.__in = { Fighter, HittingBody, WalledBody };' });
  const { Fighter, HittingBody, WalledBody } = window.__in;
  assert.ok(Fighter.prototype instanceof HittingBody && HittingBody.prototype instanceof WalledBody);
  for (const name of ['checkHit', 'landHit', 'takeHit', 'applyGrab']) assert.ok(Object.hasOwn(HittingBody.prototype, name), name);
  for (const name of ['keepOnLedge', 'inWalls', 'headInWalls', 'alongLedge']) assert.ok(Object.hasOwn(WalledBody.prototype, name), name);
  // A method left behind in the fighter would run instead of the one that moved
  for (const { prototype } of [HittingBody, WalledBody]) {
    for (const name of Object.getOwnPropertyNames(prototype)) {
      if (name !== 'constructor') assert.ok(!Object.hasOwn(Fighter.prototype, name), name + ' is in fighter.js too');
    }
  }
  for (const name of ['hits', 'walls']) assert.match(read('AGENTS.md'), new RegExp('^\\| `wallpaper/' + name + '\\.js` \\|', 'm'), "AGENTS.md's layout table names " + name + '.js');
});

test('the specials are in specials.js (#743)', () => {
  assert.ok(modules.some(m => m.name === 'specials.js'), 'specials.js is not loaded');
  const fighter = read('wallpaper/fighter.js');
  assert.doesNotMatch(fighter, /^ {2}u_\w+\(/m, 'a special is still a method of the fighter');
  assert.match(read('AGENTS.md'), /^\| `wallpaper\/specials\.js` \|/m, "AGENTS.md's layout table names specials.js");
});

test('every special has its function in the table, and the table has no other (#743)', () => {
  const { SPECIAL_RUN, MOVE_BY } = load();
  const types = new Set(Object.values(MOVE_BY).map(m => m.type).filter(Boolean));
  assert.ok(types.size >= 17, [...types].join(' '));
  assert.deepEqual(Object.keys(SPECIAL_RUN).sort(), [...types].sort());
  for (const [type, run] of Object.entries(SPECIAL_RUN)) assert.equal(typeof run, 'function', type);
});

test("a fighter's attack runs its special's function from the table, with itself and the step (#743)", () => {
  const { game, SPECIAL_RUN, MOVE_BY } = load();
  const [a, e] = game.fighters;
  for (const type of Object.keys(SPECIAL_RUN)) {
    const calls = [];
    SPECIAL_RUN[type] = (...args) => { calls.push(args); };
    a.target = e;
    a.startMove(Object.values(MOVE_BY).find(m => m.type === type), true);
    a.updAttack(0.016);
    assert.equal(calls.length, 1, type);
    assert.equal(calls[0][0], a, type);
    assert.equal(calls[0][1], 0.016, type);
  }
});
