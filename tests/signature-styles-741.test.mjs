// Signature styles (issue #741): with the setting on, each fighter gets a main style of those that
// are on, picks its moves more often and keeps it from round to round. Off, nothing changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain } from './load-main.mjs';
import { SHOTS } from '../scripts/settings-shots.mjs';

const STYLES = ['boxing', 'muaythai', 'taekwondo', 'judo', 'wrestling', 'sumo', 'capoeira', 'super', 'magic', 'ninjutsu'];
const DT = 1 / 60;
const on = (...ids) => Object.fromEntries(STYLES.map(s => ['style' + s, { value: ids.includes(s) }]));

// The fight on its own generator, from ?seed=, as a browser runs it
function load({ seed = 1, count = 8, props = {}, ...o } = {}) {
  const w = loadMain({ search: '?mode=ffa&count=' + count + '&seed=' + seed, random: null, look: false,
    properties: { ...props }, ...o });
  w.set = p => w.window.wallpaperPropertyListener.applyUserProperties(p);
  return w;
}
const SIGNED = { signaturestyles: { value: true } };
const mains = game => Array.from(game.fighters, f => f.main);
const tally = list => { const n = {}; for (const s of list) n[s] = (n[s] || 0) + 1; return n; };
// Every fighter's place, state, move and health after each step
function record(game, seconds) {
  const out = [];
  for (let i = 0; i < seconds * 60; i++) {
    game.update(DT);
    out.push(game.fighters.map(f => [f.x, f.z, f.alt, f.hp, f.state, f.move ? f.move.id : '-'].join()).join(' '));
  }
  return out;
}

test('off, no fighter has a main style, and a fight is the one played after it was on and off again (#741)', () => {
  const plain = load(), touched = load();
  assert.deepEqual(mains(plain.game), Array(8).fill(null));
  // Turning it on and off deals and takes back the styles without drawing a number of the fight's
  touched.set(SIGNED); touched.set({ signaturestyles: { value: false } });
  assert.deepEqual(mains(touched.game), Array(8).fill(null));
  assert.deepEqual(record(touched.game, 30), record(plain.game, 30));
});

test('with one style on, or none, the fight is the one without the setting (#741)', () => {
  for (const styles of [on('sumo'), on('magic'), on()]) {
    const a = load({ props: styles }), b = load({ props: { ...styles, ...SIGNED } });
    assert.deepEqual(record(b.game, 30), record(a.game, 30));
  }
});

test('as few fighters as possible share a style, and the seed fixes who has which (#741)', () => {
  const orders = new Set();
  for (const seed of [1, 2, 3, 4]) for (const count of [2, 6, STYLES.length, 16]) {
    const list = mains(load({ seed, count, props: SIGNED }).game), n = Object.values(tally(list));
    assert.equal(n.length, Math.min(count, STYLES.length), count + ' fighters: ' + list);
    assert.ok(Math.max(...n) - Math.min(...n) <= 1, count + ' fighters: ' + list);
    assert.deepEqual(mains(load({ seed, count, props: SIGNED }).game), list);
    if (count === STYLES.length) orders.add(list.join());
  }
  assert.equal(orders.size, 4, 'the seeds deal alike');
  // Only the styles that are on are dealt
  const few = mains(load({ count: 6, props: { ...on('judo', 'magic', 'sumo'), ...SIGNED } }).game);
  assert.deepEqual(tally(few), { judo: 2, magic: 2, sumo: 2 });
});

test('a fighter keeps its main style from round to round (#741)', () => {
  const { game } = load({ props: SIGNED });
  const was = mains(game), first = game.fighters[0];
  assert.ok(was.every(s => STYLES.includes(s)), was.join());
  game.newRound(true);
  assert.notEqual(game.fighters[0], first);
  assert.deepEqual(mains(game), was);
});

test('three and four teams are dealt main styles too, kept from round to round, and fight with them (#741, #742)', () => {
  for (const mode of ['teams3', 'teams4']) {
    const { game } = load({ count: STYLES.length, props: { gamemode: { value: mode }, ...SIGNED } });
    assert.equal(new Set(game.fighters.map(f => f.team)).size, +mode.at(-1), mode);
    const was = mains(game);
    assert.deepEqual([...was].sort(), [...STYLES].sort(), mode);
    game.newRound(true);
    assert.deepEqual(mains(game), was, mode);
    let own = 0, all = 0;
    const last = new WeakMap();
    for (let i = 0; i < 60 * 60; i++) {
      game.update(DT);
      for (const f of game.fighters) {
        const m = f.state === 'attack' ? f.move : null;
        if (m && m !== last.get(f) && !m.reactive) { all++; if (m.style === f.main) own++; }
        last.set(f, m);
      }
    }
    // Without the setting a tenth of the moves, on average, are of any one style
    assert.ok(all > 50 && own / all > 0.2, mode + ': ' + own + ' of ' + all + ' moves of the main style');
  }
});

test('a style turned off in mid-fight is dealt again to the fighters who had it, and to them alone (#741)', () => {
  for (const count of [6, 9, 16]) {
    const w = load({ count, props: SIGNED }), was = mains(w.game), gone = was[0], first = w.game.fighters[0];
    w.set({ ['style' + gone]: { value: false } });
    assert.equal(w.game.fighters[0], first, 'a new round began');
    const now = mains(w.game);
    for (const [i, s] of was.entries()) {
      if (s === gone) assert.ok(now[i] && now[i] !== gone, '#' + i + ' has ' + now[i]);
      else assert.equal(now[i], s, '#' + i);
    }
    // Turned on again, no style is shared more than it must be
    w.set({ ['style' + gone]: { value: true } });
    const n = tally(mains(w.game)), counts = STYLES.map(s => n[s] || 0);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, JSON.stringify(n));
  }
});

test('each fighter picks its main style clearly more often than the others do, and still picks other styles (#741)', () => {
  // picks[main][style]: the moves fighters of that main style started, reactions left out
  const picks = Object.fromEntries(STYLES.map(s => [s, Object.fromEntries(STYLES.map(t => [t, 0]))]));
  // Six seeds tell the styles apart, where three left Capoeira, 0.27 to 0.07 over 24 seeds, at 0.20 to 0.10 once.
  // They do not tell Specials, which every fighter picks often: over 24 seeds it is about 0.35 of its own
  // fighter's moves and 0.28 of the others', and in a few of them the two can come out level (#1013). The next test compares its exact shares
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { game } = load({ seed, count: STYLES.length, props: SIGNED }), was = new WeakMap();
    for (let i = 0; i < 60 * 150; i++) {
      game.update(DT);
      for (const f of game.fighters) {
        const m = f.state === 'attack' ? f.move : null;
        if (m && m !== was.get(f) && !m.reactive && m.style !== 'items') picks[f.main][m.style]++;
        was.set(f, m);
      }
    }
  }
  const share = (main, s) => picks[main][s] / Object.values(picks[main]).reduce((a, b) => a + b);
  for (const s of STYLES.filter(o => o !== 'super')) {
    const total = Object.values(picks[s]).reduce((a, b) => a + b);
    assert.ok(total > 60, s + ': only ' + total + ' moves');
    const own = share(s, s), theirs = STYLES.filter(o => o !== s).map(o => share(o, s)), next = Math.max(...theirs);
    assert.ok(own > 1.3 * next && own > next + 0.1, s + ': ' + own.toFixed(2) + ' of its own fighter, ' + next.toFixed(2) + ' of another');
    const others = STYLES.filter(o => o !== s && picks[s][o] > 0).length;
    assert.ok(own < 0.8 && others >= 4, s + ' picks ' + JSON.stringify(picks[s]));
  }
});

// The share of style s among the moves fighter 0 picks with that main style, over evenly spread rolls,
// where every move is open to it
const share = (main, s) => {
  let roll = 0, own = 0;
  const N = 500, { game, window } = loadMain({ random: () => roll, look: false, expose: 'window.__in = { pickMove };' });
  const [a, b] = game.fighters;
  Object.assign(a, { x: 300, z: 60, facing: 1, target: b, main }); Object.assign(b, { x: 500, z: 60, facing: -1, target: a });
  for (let i = 0; i < N; i++) { roll = (i + 0.5) / N; if (window.__in.pickMove(a, b).style === s) own++; }
  return own / N;
};

// Tuned over thousands of rounds, which no test here can play: whoever changes one runs
// node scripts/balance.mjs --case "main styles" and changes it here too
test('each main style weighs what gave all ten about as many wins (#1013)', () => {
  const want = { boxing: 60, muaythai: 55, taekwondo: 60, judo: 110, wrestling: 120, sumo: 65, capoeira: 60, super: 26, magic: 60, ninjutsu: 80 };
  const { game } = loadMain(), specials = [game.SUPER, game.MAGIC, game.NINJA].flat();
  const weight = s => game.MOVES.filter(m => m.style !== s).reduce((n, m) => n + m.w, 0) + specials.filter(m => m.style !== s).reduce((n, m) => n + 1.6 * m.w, 0);
  for (const s of STYLES) {
    const own = share(s, s), w = own / (1 - own) * weight(s);
    assert.ok(Math.abs(w - want[s]) < 0.05 * want[s], s + ' weighs ' + w.toFixed(1) + ', not ' + want[s]);
  }
});

test('Specials weighs less as a main style than the others, yet is still picked more by its own fighter (#793)', () => {
  const others = STYLES.filter(s => s !== 'super'), own = share('super', 'super');
  // Every fighter picks them often, so a ratio near 1 is still seen; more would let their fighters win more (#1013)
  for (const s of others) {
    assert.ok(own < 0.8 * share(s, s), 'Specials ' + own + ' of its own fighter, ' + s + ' ' + share(s, s));
    assert.ok(own > 1.1 * share(s, 'super'), 'Specials ' + own + ' of its own fighter, ' + share(s, 'super') + ' of one of ' + s);
  }
});

// Two fighters standing 30 apart, fighter 0 with the given main style, and a staff in its hands with staff
function pair(main, random, staff) {
  const { game, window } = loadMain({ random, look: false, expose: 'window.__in = { followUp };' });
  const [a, b] = game.fighters;
  Object.assign(a, { x: 600, z: 60, facing: 1, target: b, main, held: staff ? { kind: 'staff', n: 3 } : null }); Object.assign(b, { x: 630, z: 60, facing: -1, target: a });
  for (const f of [a, b]) f.W = f.joints();
  return { game, a, b, followUp: window.__in.followUp };
}
const ROLLS = Array.from({ length: 40 }, (_, i) => i / 40);
// The styles act() has fighter 0 start a move of, over every roll
const started = (main, act, staff) => new Set(ROLLS.map(r => { const p = pair(main, r, staff); act(p); return p.a.move && p.a.move.style; }));

test('the follow-up of a teleport prefers the main style, and takes any other without one there (#741)', () => {
  const follow = ({ a, followUp }) => followUp(a);
  assert.ok(started(null, follow).size > 2);
  assert.deepEqual([...started('muaythai', follow)], ['muaythai']);
  assert.deepEqual([...started('ninjutsu', follow)], ['ninjutsu']);
  assert.ok(started('judo', follow).size > 2, 'judo has no follow-up');
});

// The styles with strikes a staff swing can stand for
const STAFF_STYLES = ['boxing', 'capoeira', 'judo', 'muaythai', 'sumo', 'taekwondo', 'wrestling'];

test('the counter of a parry prefers the main style (#741)', () => {
  const parry = ({ game, a, b }) => { b.startMove(game.MOVE_BY.jab, true); a.parry(b, { x: 615, y: 300 }); };
  assert.ok(started(null, parry).size > 1);
  for (const s of ['boxing', 'sumo']) assert.deepEqual([...started(s, parry)], [s]);
  // With a staff held, each strike becomes a staff swing of its own style (#787)
  assert.deepEqual([...started(null, parry, true)].sort(), STAFF_STYLES);
  for (const s of STAFF_STYLES) assert.deepEqual([...started(s, parry, true)], [s], s + ' with a staff');
});

test('a strike that meets a strike prefers the main style (#741)', () => {
  // The roll that has a warned fighter meet the strike, then one for which strike it throws
  const meet = (main, staff) => {
    const out = new Set();
    for (const r of ROLLS) {
      const rolls = [];
      const { game, a, b } = pair(main, () => (rolls.length ? rolls.shift() : 0.5), staff);
      b.x = 640; b.W = b.joints(); a.nextMove = null;
      rolls.push(0.64, r);
      b.startMove(game.MOVE_BY.hook); b.warnStrike();
      out.add(a.move && a.move.style);
    }
    return out;
  };
  assert.deepEqual([...meet(null)].sort(), ['boxing', 'sumo']);
  for (const s of ['boxing', 'sumo']) assert.deepEqual([...meet(s)], [s]);
  assert.deepEqual([...meet(null, true)].sort(), STAFF_STYLES);
  for (const s of STAFF_STYLES) assert.deepEqual([...meet(s, true)], [s], s + ' with a staff');
});

test('the next strike of a combo prefers the main style (#741)', () => {
  const next = main => {
    const out = new Set();
    for (let x = 612; x <= 660; x += 4) for (const r of ROLLS) {
      const { game, a, b } = pair(main, r);
      b.x = x;
      a.startMove(game.MOVE_BY.lowkick, true);
      b.setState('hit'); b.dur = 0.5; a.chain = b;
      if (a.chainOn()) out.add(x + ' ' + a.move.style);
    }
    return out;
  };
  const free = next(null), styles = new Set([...free].map(k => k.split(' ')[1]));
  assert.ok(styles.size > 1, [...free].join());
  for (const s of styles) {
    const own = next(s);
    // Where a strike of the main style reaches, no other is thrown; elsewhere the choice is as before
    const at = new Set([...free].filter(k => k.endsWith(' ' + s)).map(k => k.split(' ')[0]));
    assert.deepEqual([...own].sort(), [...free].filter(k => k.endsWith(' ' + s) || !at.has(k.split(' ')[0])).sort(), s);
  }
});

// "Much more often" holds for every main style but Specials, whose own fighter picks them no more than with
// the setting off: the test on its weight above pins that the others pick them less (#1013)
test('every README says that Specials are the exception to a main style picked much more often (#1049)', () => {
  const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const labels = JSON.parse(read('wallpaper/project.json')).general.localization;
  for (const [file, lang, name] of [['README.md', 'en-us', 'Specials'], ['README.zh-TW.md', 'zh-cht', '必殺技'], ['README.zh-CN.md', 'zh-chs', '必杀技'], ['README.ja.md', 'ja-jp', '必殺技']]) {
    assert.ok(labels[lang].ui_stylesuper.includes(name), 'the panel no longer calls Specials ' + name);
    const section = read(file).split('\n### ').find(s => s.startsWith(labels[lang].ui_signaturestyles));
    assert.ok(section?.includes(name), file + ' does not name ' + name + ' under ' + labels[lang].ui_signaturestyles);
  }
});

test('the picture names each fighter after the style it was dealt (#741)', () => {
  const NAMES = { boxing: 'Boxing', muaythai: 'Muay Thai', taekwondo: 'Taekwondo', judo: 'Judo', wrestling: 'Wrestling', sumo: 'Sumo', capoeira: 'Capoeira',
    super: 'Specials', magic: 'Magic', ninjutsu: 'Ninjutsu' };
  const shot = SHOTS.find(s => s.name === 'signature-styles');
  const { game } = loadMain({ search: shot.query + '&seed=' + shot.seed, random: null, properties: shot.props });
  assert.equal(shot.props.fighternames.value, mains(game).map(s => NAMES[s]).join(', '));
});
