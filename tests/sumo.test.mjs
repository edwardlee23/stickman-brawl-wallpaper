// The Sumo style (issue #622): a ninth fighting style of shoves, open-hand slap barrages
// (tsuppari), a charge (tachiai), a stomp (shiko) and a belt throw, which push an opponent out
// toward a wall or off a ledge (ring-outs). Its moves are martial-arts moves like the others:
// keyframed poses, reach from the pose, combos, parries and the AI's picking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain, lcg } from './load-main.mjs';

const SUMO = ['tsuppari', 'harite', 'oshidashi', 'tachiai', 'shiko', 'uwatenage'];
const DT = 1 / 60;
const project = JSON.parse(readFileSync(new URL('../wallpaper/project.json', import.meta.url), 'utf8'));

function only(game, style) {
  for (const s of Object.keys(game.cfg.styles)) game.cfg.styles[s] = s === style;
}

test('the Sumo style has its six moves, each a martial-arts move with a reach of its own', () => {
  const { game } = loadMain({ look: false });
  const sumo = game.MOVES.filter(m => m.style === 'sumo');
  assert.deepEqual([...sumo.map(m => m.id)].sort(), [...SUMO].sort());
  for (const m of sumo) {
    assert.ok(!m.type, m.id + ' is a special');
    assert.ok(m.range[0] >= 2 && m.range[1] > m.range[0], m.id + ' range ' + m.range);
  }
  // The belt throw is a grab; the rest are strikes with a hand, forearm or foot
  assert.equal(game.MOVES.find(m => m.id === 'uwatenage').grab, 'belt');
  for (const id of SUMO.filter(id => id !== 'uwatenage')) assert.match(game.MOVES.find(m => m.id === id).hit, /^[hef][FB]$/, id);
});

test('Sumo is on by default and the panel turns it off and on (#622)', () => {
  const { game, window } = loadMain({ look: false });
  assert.equal(game.cfg.styles.sumo, true);
  window.wallpaperPropertyListener.applyUserProperties({ stylesumo: { value: false } });
  assert.equal(game.cfg.styles.sumo, false);
  window.wallpaperPropertyListener.applyUserProperties({ stylesumo: { value: true } });
  assert.equal(game.cfg.styles.sumo, true);
  const p = project.general.properties.stylesumo;
  assert.deepEqual([p.type, p.value, p.text], ['bool', true, 'ui_stylesumo']);
  for (const lang of ['en-us', 'zh-cht', 'zh-chs', 'ja-jp']) assert.ok(project.general.localization[lang].ui_stylesumo, lang);
});

test('with only Sumo on, a fighter picks every Sumo move and nothing else', () => {
  const { game } = loadMain({ look: false });
  const [a, e] = game.fighters;
  only(game, 'sumo');
  const seen = new Set();
  for (let i = 0; i < 400; i++) seen.add(game.pickMove(a, e).id);
  assert.deepEqual([...seen].sort(), [...SUMO].sort());
});

test('slaps chain into slap barrages and run on into a shove', () => {
  const { game } = loadMain({ look: false });
  assert.ok(game.COMBO_NEXT.tsuppari.includes('harite') && game.COMBO_NEXT.tsuppari.includes('tsuppari'));
  assert.ok(game.COMBO_NEXT.harite.includes('tsuppari'));
  for (const id of ['tsuppari', 'harite', 'tachiai']) assert.ok(game.COMBO_NEXT[id].includes('oshidashi'), id);
  for (const ids of Object.values(game.COMBO_NEXT)) for (const id of ids) assert.ok(game.MOVES.some(m => m.id === id), id);
});

test('a shove that knocks its target off its feet sends it out flat, toward the wall (a ring-out)', () => {
  // Math.random at 0: the knockdown roll always launches
  const { game } = loadMain({ look: false, random: 0 });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 600, z: 50, alt: 0, facing: 1, state: 'idle' });
  Object.assign(e, { x: 630, z: 50, alt: 0, facing: -1, state: 'idle', hp: 1000 });
  a.W = a.joints(); e.W = e.joints();
  e.takeHit(a, game.MOVES.find(m => m.id === 'oshidashi'), 'body', e.bodyPoint());
  assert.equal(e.state, 'launched');
  assert.ok(e.vx > 600, 'pushed out at ' + e.vx);
  assert.ok(e.va < 160, 'thrown up at ' + e.va + ', not driven out flat');
});

test('the belt throw lifts and swings its target out the way the thrower faces', () => {
  const { game } = loadMain({ look: false, random: 0.5 });
  const [a, e] = game.fighters;
  Object.assign(a, { x: 600, z: 50, alt: 0, facing: 1, state: 'idle' });
  Object.assign(e, { x: 620, z: 50, alt: 0, facing: -1, state: 'idle', hp: 1000 });
  a.W = a.joints(); e.W = e.joints();
  a.move = game.MOVES.find(m => m.id === 'uwatenage');
  a.applyGrab(e);
  assert.equal(e.state, 'launched');
  assert.ok(e.vx > 0, 'swung back at ' + e.vx);
  assert.ok(e.hp < 1000);
});

// The acceptance of #622: with only Sumo on, a five-minute fight runs to knockouts, and every
// Sumo move lands in it
test('with only Sumo on, a five-minute fight runs to knockouts with every Sumo move landing (#622)', () => {
  const { game, window } = loadMain({ search: '?count=4&mode=ffa', random: lcg(622), look: false });
  const props = {};
  for (const s of Object.keys(game.cfg.styles)) props['style' + s] = { value: s === 'sumo' };
  window.wallpaperPropertyListener.applyUserProperties(props);
  for (let i = 0; i < 5 * 60 * 60; i++) game.update(DT);
  assert.ok(game.stats.ko >= 3, game.stats.ko + ' knockouts');
  const missing = SUMO.filter(id => !(game.stats.hits[id] > 0));
  assert.deepEqual(missing, [], 'landed ' + JSON.stringify(game.stats.hits));
  // and nothing but Sumo was thrown
  assert.deepEqual(Object.keys(game.stats.att).filter(id => !SUMO.includes(id)), []);
});
