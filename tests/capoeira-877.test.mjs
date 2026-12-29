// The Capoeira style (issue #877): a tenth fighting style of a headbutt, sweeps, spinning kicks and
// kicks out of a cartwheel and a handstand. Its moves are martial-arts moves like the others, but
// some put a hand on the floor and turn the body over, so fk() rests a pose on its hands too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain, lcg } from './load-main.mjs';

const CAPOEIRA = ['cabecada', 'rasteira', 'armada', 'meialua', 'aubatido', 'bananeira'];
const ON_HANDS = ['rasteira', 'meialua', 'aubatido', 'bananeira'];   // A hand on the floor as they strike
const DT = 1 / 60;
const project = JSON.parse(readFileSync(new URL('../wallpaper/project.json', import.meta.url), 'utf8'));
const { game: G } = loadMain({ look: false });
const move = id => G.MOVES.find(m => m.id === id);
const low = (J, ks) => Math.max(...ks.map(k => J[k].y));

test('the Capoeira style has its six moves, each a strike with a reach of its own', () => {
  const own = G.MOVES.filter(m => m.style === 'capoeira');
  assert.deepEqual([...own.map(m => m.id)].sort(), [...CAPOEIRA].sort());
  for (const m of own) {
    assert.ok(!m.type && !m.grab, m.id);
    assert.ok(m.range[0] >= 4 && m.range[1] > m.range[0] + 15 && m.range[1] < 75, m.id + ' range ' + m.range);
  }
});

test('Capoeira is on by default and the panel turns it off and on', () => {
  const { game, window } = loadMain({ look: false });
  for (const on of [true, false, true]) {
    window.wallpaperPropertyListener.applyUserProperties({ stylecapoeira: { value: on } });
    assert.equal(game.cfg.styles.capoeira, on);
  }
  assert.equal(G.cfg.styles.capoeira, true);
  const p = project.general.properties.stylecapoeira;
  assert.deepEqual([p.type, p.value, p.text], ['bool', true, 'ui_stylecapoeira']);
});

test('a hand is on the floor at the strike of the moves thrown from it, and the feet are over the head of an inverted body', () => {
  for (const id of ON_HANDS) for (const k of ['A', 'F']) {
    const J = G.fk(move(id)[k]);
    assert.ok(low(J, ['hB', 'hF']) > -1, id + ' ' + k + ' hand at ' + low(J, ['hB', 'hF']));
  }
  for (const id of ['aubatido', 'bananeira']) {
    const J = G.fk(move(id).A);
    assert.ok(low(J, ['fB', 'fF']) < J.head.y - 30, id + ' has its feet down');
  }
  // They go over through a pose with the hands down and the feet still on the floor
  for (const id of ['aubatido', 'bananeira']) {
    const J = G.fk(move(id).V);
    assert.ok(low(J, ['hB', 'hF']) > -4 && low(J, ['fB', 'fF']) > -4 && J.hip.y < -35, id);
  }
});

// Judo and Wrestling have a move each that ends on its fighter's back (#1092), its feet up
test('with Capoeira, Judo and Wrestling off no pose of a fight rests on a hand, so fk() leaves every other pose where it was', () => {
  const { game } = loadMain({ search: '?count=8&mode=ffa', random: lcg(877), look: false });
  game.cfg.styles.capoeira = game.cfg.styles.judo = game.cfg.styles.wrestling = false;
  for (let i = 0; i < 60 * 60; i++) {
    game.update(DT);
    for (const f of game.fighters) if (f.alive) {
      const J = game.fk(f.pose);
      assert.ok(low(J, ['fB', 'fF', 'kB', 'kF']) > -1e-9, f.state + ' ' + (f.move && f.move.id));
    }
  }
});

// The acceptance of #877
test('with only Capoeira on, a five-minute fight runs to knockouts with every move landing and nobody sunk in the floor', () => {
  const { game, window } = loadMain({ search: '?count=4&mode=ffa', random: lcg(877), look: false });
  const props = {};
  for (const s of Object.keys(game.cfg.styles)) props['style' + s] = { value: s === 'capoeira' };
  window.wallpaperPropertyListener.applyUserProperties(props);
  let sunk = 0;
  for (let i = 0; i < 5 * 60 * 60; i++) {
    game.update(DT);
    for (const f of game.fighters) if (f.alive && f.state === 'attack' && f.alt === 0) {
      for (const k in f.W) sunk = Math.max(sunk, f.W[k].y - game.groundY(f.z));
    }
  }
  assert.ok(game.stats.ko >= 3, game.stats.ko + ' knockouts');
  assert.deepEqual(CAPOEIRA.filter(id => !(game.stats.hits[id] > 0)), [], 'landed ' + JSON.stringify(game.stats.hits));
  assert.deepEqual(Object.keys(game.stats.att).filter(id => !CAPOEIRA.includes(id)), []);
  assert.ok(sunk < 0.5, 'a joint ' + sunk.toFixed(1) + ' under the floor');
});
