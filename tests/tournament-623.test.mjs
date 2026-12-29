// Tournament round rule (issue #623): a single-elimination bracket. Fighters are drawn into it at
// random; each match is one-on-one while the rest wait at the sides; the winner moves on; a count
// that is not a power of two gives byes; the last winner is the champion, and a new tournament
// is drawn. In teams mode it plays as Normal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, stubContext } from './load-main.mjs';

function load(count, opts = {}) {
  const { game, window } = loadMain({ search: '?count=' + count + '&mode=' + (opts.mode || 'ffa'), seed: opts.seed || 1, look: false, ...opts.load });
  window.wallpaperPropertyListener.applyUserProperties({ roundrules: { value: 'tournament' }, ...opts.props });
  return { game, we: window.wallpaperPropertyListener };
}
const knockOut = f => { f.hp = 0; f.state = 'ko'; };
const inBout = game => game.fighters.filter(f => f.state !== 'wait');
// Plays the match on now: the fighter of the two that loses is chosen by lose(a, b)
function playMatch(game, lose = (a, b) => b) {
  const [a, b] = inBout(game);
  knockOut(lose(a, b));
  game.checkRound(0);
  assert.ok(game.roundOver, 'the match did not end with one of its two knocked out');
  const text = game.winnerText;
  game.checkRound(5);
  return text;
}

for (const n of [3, 8, 16]) {
  test('Tournament with ' + n + ' fighters plays every match once, gives byes, crowns one champion and starts again', () => {
    const { game } = load(n);
    const size = 2 ** Math.ceil(Math.log2(n));
    for (let t = 0; t < 2; t++) {
      const T = game.tournament;
      assert.ok(T, 'no tournament under Tournament rules');
      const first = T.rounds[0];
      assert.equal(first.length, size / 2);
      const byes = first.filter(m => m.b === null || m.a === null);
      assert.equal(byes.length, size - n, 'byes');
      for (const m of byes) assert.equal(m.w, m.a ?? m.b, 'a bye moves its fighter on');
      const ids = Array.from(first).flatMap(m => [m.a, m.b]).filter(x => x !== null).sort((x, y) => x - y);
      assert.deepEqual(ids, [...Array(n).keys()], 'every fighter is drawn into the bracket once');
      const played = new Set();
      let champion = null;
      for (let k = 0; k < n - 1; k++) {
        const bout = inBout(game);
        assert.equal(bout.length, 2, 'two fighters in each match, the rest waiting');
        const key = bout.map(f => f.id).sort((x, y) => x - y).join('-');
        assert.ok(!played.has(key), 'match ' + key + ' played twice');
        played.add(key);
        const text = playMatch(game);
        if (k < n - 2) assert.match(text, / WINS!$/);
        else { champion = bout[0].id; assert.equal(text, '#' + (champion + 1) + ' CHAMPION!'); }
      }
      assert.equal(played.size, n - 1);
      assert.equal(T.champion, champion, 'the tournament names its champion');
      // A new tournament is drawn: everyone back in the bracket, no match decided but the byes
      const N = game.tournament;
      assert.notEqual(N, T, 'no new tournament after the final');
      assert.equal(N.champion, null);
      assert.ok(N.rounds.flat().every(m => m.w === null || m.a === null || m.b === null));
    }
  });
}

for (const n of [5, 8]) {
  test('Tournament with ' + n + ' fighters: those knocked out wait farther from the bout than those still in it (#1074)', () => {
    const { game } = load(n);
    const out = new Set();
    for (let k = 0; k < n - 2; k++) {
      // The first of the two loses one match, the second the next, so both sides of the bracket lose some
      playMatch(game, (a, b) => { const loser = k % 2 ? a : b; out.add(loser.id); return loser; });
      const far = ids => ids.map(f => Math.abs(f.x - game.worldW / 2));
      const waiting = game.fighters.filter(f => f.state === 'wait');
      const still = far(waiting.filter(f => !out.has(f.id))), gone = far(waiting.filter(f => out.has(f.id)));
      assert.equal(gone.length, k + 1, 'every fighter knocked out waits');
      // Two of the same place in the rows left and right stand equally far
      assert.ok(Math.max(...still) <= Math.min(...gone) + 0.01, 'after match ' + (k + 1) + ': still in at ' + still.map(Math.round) + ', knocked out at ' + gone.map(Math.round));
    }
  });
}

test('Tournament: the bracket is drawn at random, from the seed', () => {
  const draw = seed => load(8, { seed }).game.tournament.rounds[0].map(m => m.a + ',' + m.b).join(' ');
  assert.equal(draw(1), draw(1));
  const seen = new Set([1, 2, 3, 4, 5].map(draw));
  assert.ok(seen.size > 1, 'every seed draws the same bracket');
});

test('Tournament: a double knockout or a time-out plays the match again', () => {
  const { game } = load(4);
  const ids = () => inBout(game).map(f => f.id).sort().join('-');
  const before = ids();
  for (const f of inBout(game)) knockOut(f);
  game.checkRound(0);
  assert.equal(game.winnerText, 'DRAW');
  game.checkRound(5);
  assert.equal(ids(), before, 'a draw moves the bracket on');
  game.checkRound(151);
  assert.equal(ids(), before, 'a time-out moves the bracket on');
  assert.equal(game.tournament.rounds.flat().filter(m => m.w !== null).length, 0);
});

test('Tournament: a new Fighters count starts a new tournament; another setting keeps it', () => {
  const { game, we } = load(8);
  playMatch(game);
  const T = game.tournament;
  we.applyUserProperties({ figurescale: { value: 150 } });
  assert.equal(game.tournament, T, 'a figure size change dropped the tournament');
  we.applyUserProperties({ fightercount: { value: 5 } });
  assert.notEqual(game.tournament, T);
  assert.equal(game.tournament.rounds[0].flatMap(m => [m.a, m.b]).filter(x => x !== null).length, 5);
});

test('Tournament in teams mode plays as Normal', () => {
  const { game } = load(8, { mode: 'teams', props: { gamemode: { value: 'teams' } } });
  assert.equal(game.tournament, null);
  assert.equal(game.fighters.filter(f => f.state === 'wait').length, 0);
});

test('Tournament: the waiting fighters do not step in during a match', () => {
  const { game } = load(6);
  const [a] = inBout(game);
  knockOut(a);
  game.checkRound(0);
  assert.equal(inBout(game).length, 2, 'a waiting fighter stepped in');
});

// The bracket is drawn only with Show score on, inside the screen at every figure size and shape
function texts(props, width = 1280, height = 720) {
  const drawn = [];
  const ctx = new Proxy({}, { get: (o, k) => k === 'fillText' ? (t, x, y) => drawn.push(t) : k === 'measureText' ? t => ({ width: String(t).length * 5 }) : () => ({ addColorStop() {} }), set: () => true });
  const { game, we } = load(5, { props, load: { ctx, width, height } });
  drawn.length = 0;
  game.render();
  return { drawn, game, we };
}
test('Tournament: the bracket shows only with Show score on', () => {
  const off = texts({ showscore: { value: false } }).drawn;
  const on = texts({ showscore: { value: true } }).drawn;
  assert.ok(on.length >= off.length + 5, 'no bracket labels drawn with Show score on');
  assert.ok(!off.some(t => /^#\d+$/.test(t)), 'bracket labels drawn with Show score off');
});
test('Tournament: a switch to any team mode drops the tournament and takes its bracket off the screen (#788)', () => {
  for (const mode of ['teams', 'teams3', 'teams4']) {
    const { drawn, game, we } = texts({ showscore: { value: true } });
    assert.ok(game.tournament && drawn.some(t => /^#\d+$/.test(t)), 'no bracket before the switch');
    we.applyUserProperties({ gamemode: { value: mode } });
    assert.equal(game.tournament, null, mode + ': the tournament goes on');
    assert.equal(game.bracketBox(), null, mode + ': the bracket keeps its place');
    drawn.length = 0;
    game.render();
    assert.ok(drawn.length, mode + ': no score drawn');
    assert.deepEqual(drawn.filter(t => /^#\d+$/.test(t)), [], mode + ': bracket labels still drawn');
  }
});
for (const [w, h] of [[1280, 720], [1280, 1024], [720, 1280], [3840, 2160]]) {
  for (const scale of [50, 100, 200]) {
    test('Tournament: the bracket fits inside a ' + w + 'x' + h + ' screen at ' + scale + '% figure size, below the score line', () => {
      const { game } = texts({ showscore: { value: true }, figurescale: { value: scale } }, w, h);
      const b = game.bracketBox();
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h, JSON.stringify(b));
      assert.ok(b.y >= 28 * (scale / 100) * h / 540, 'the bracket reaches up into the score line: ' + JSON.stringify(b));
      assert.ok(b.w <= w * 0.4 + 1 && b.h <= h * 0.45 + 1, 'the bracket covers too much: ' + JSON.stringify(b));
    });
  }
}
