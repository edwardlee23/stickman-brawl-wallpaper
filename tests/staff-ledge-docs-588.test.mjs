// The README's staff rule and the comment on standoffs on a ledge agree with the code (issue #588)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain, source, stubContext, lcg } from './load-main.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const flat = s => s.replace(/\s*\n\s*/g, ' ');
const STYLES = ['boxing', 'muaythai', 'taekwondo', 'judo', 'wrestling', 'sumo', 'capoeira', 'super', 'magic', 'ninjutsu'];
const off = names => Object.fromEntries(names.map(s => ['style' + s, { value: false }]));
const usable = names => loadMain({ properties: off(names), expose: 'window.__staffUsable = staffUsable;' }).window.__staffUsable();

test('a staff is usable with the striking styles off, unless every style is off, as the READMEs say', () => {
  assert.equal(usable(['boxing', 'muaythai', 'taekwondo']), false);
  assert.equal(usable(STYLES), true);
  for (const [f, re] of [
    ['README.md', /with boxing, Muay Thai and taekwondo all off, unless every style is off, fighters leave it on the floor/],
    ['README.zh-TW.md', /拳擊、泰拳和跆拳道都關掉（但不是所有流派都關掉）時，角色不撿 ?長棍/],
    ['README.zh-CN.md', /拳击、泰拳和跆拳道都关掉（但不是所有流派都关掉）时，角色不捡 ?长棍/],
    ['README.ja.md', /ボクシング、ムエタイ、テコンドーがすべてオフ（ただしすべての流派がオフのときを除く）のとき、キャラは棒を拾わず/],
  ]) assert.ok(re.test(flat(read(f))), f + ' does not state the staff rule as ' + re);
});

test('on a ledge a step in depth keeps the feet on its top, so main.js does not give that as a reason', () => {
  const { game } = loadMain({ ctx: stubContext(), random: lcg(3), properties: { platforms: { value: true } } });
  const [a, b] = game.fighters;
  const p = game.platforms[0];
  Object.assign(a, { state: 'idle', x: (p.x0 + p.x1) / 2, z: 30, alt: game.groundY(30) - p.y, vx: 0, cool: 99, retarget: 99, target: b, dash: 0, evade: 0 });
  Object.assign(b, { state: 'hit', x: p.x1 + 300, z: 30, alt: 0, st: 0, dur: 99, cool: 99, retarget: 99, target: a });
  for (const f of game.fighters) f.W = f.joints();
  const z0 = a.z;
  for (let i = 0; i < 60; i++) {
    a.vz = 40; a.vx = 0; a.x = (p.x0 + p.x1) / 2;
    a.update(1 / 60); a.W = a.joints();
    assert.ok(Math.abs(game.groundY(a.z) - a.alt - p.y) < 0.5, 'feet at ' + (game.groundY(a.z) - a.alt) + ', ledge top at ' + p.y);
    assert.equal(a.aloft(), false);
  }
  assert.ok(a.z - z0 > 20, 'depth moved ' + (a.z - z0));
  assert.ok(!source.includes('so a step in depth would step off it'), 'main.js still says a step in depth would step off a ledge');
});
