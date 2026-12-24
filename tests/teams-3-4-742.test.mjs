// Three and four teams (issue #742): Mode has "3 teams" and "4 teams" beside "Red vs Blue", which
// plays as it did. Neighbors start as enemies, nobody targets or hurts a teammate, the round ends
// when one team is left, the banner and the score name it, and the four colors can be told apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain, TITLES } from './load-main.mjs';
import { parse, contrast, over, closest } from './color-math.mjs';

const NAMES = ['RED', 'BLUE', 'YELLOW', 'GREEN'];
const COUNTS = Array.from({ length: 15 }, (_, i) => i + 2);
const MODES = [['teams3', 3], ['teams4', 4]];
const v = value => ({ value });

// A 2D context that keeps each text drawn with fillText, with its color, x and width: 0.6 of
// the font size a character
function recorder(texts) {
  const st = {}, width = t => String(t).length * 0.6 * Number(/([\d.]+)px/.exec(st.font || '10px')[1]);
  return new Proxy({}, {
    get: (_, k) => k === 'fillText' ? (text, x) => texts.push({ text, x, w: width(text), color: st.fillStyle })
      : k === 'measureText' ? text => ({ width: width(text) })
      : k === '__title' ? (text, x, y, color) => texts.push({ text, title: true, color })
      : k in st ? st[k] : () => ({ addColorStop() {} }),
    set: (_, k, x) => { st[k] = x; return true; },
  });
}
function load(mode, count, { props = {}, ...opts } = {}) {
  const texts = [];
  const { game, window } = loadMain({
    search: '?count=' + count + '&mode=' + mode, ctx: recorder(texts), look: false, ...opts,
    expose: 'window.__t = { Fighter, replayTagLeft };' + TITLES, properties: props,
  });
  return { game, window, draw() { texts.length = 0; game.render(); return texts.slice(); } };
}
// Knocks out every fighter that is not in team, and lets the round be judged
function leave(game, team) {
  for (const f of game.fighters) f.W ||= f.joints();
  for (const f of game.fighters) if (f.team !== team && f.alive) { f.hp = 0; f.ko(0, 0); }
  game.checkRound(0);
}

test('Mode offers 3 teams and 4 teams, and keeps the saved values ffa and teams', () => {
  const { properties } = JSON.parse(readFileSync(new URL('../wallpaper/project.json', import.meta.url), 'utf8')).general;
  assert.deepEqual(properties.gamemode.options.map(o => o.value), ['ffa', 'teams', 'teams3', 'teams4']);
  assert.equal(properties.gamemode.value, 'ffa');
});

test('mode=teams3 and mode=teams4 are read from the query string in any case, a word near them is not', () => {
  for (const [q, want] of [['teams3', 'teams3'], ['TEAMS4', 'teams4'], ['teams', 'teams'], ['teams2', 'ffa'], ['teams5', 'ffa'], ['constructor', 'ffa']]) {
    assert.equal(load(q, 6).game.cfg.mode, want, q);
  }
});

test('Red vs Blue deals and places its fighters as before, with only their depth random', () => {
  for (const n of COUNTS) {
    // The k-th random number is k / 1e6, so the fighters' depths tell how many each one takes:
    // one less than in free-for-all, where its place is moved at random too
    const step = mode => {
      let k = 0;
      const { fighters } = load(mode, n, { random: () => ++k / 1e6 }).game;
      return Array.from(fighters).slice(1).map((f, i) => Math.round((f.z - fighters[i].z) / 120 * 1e6));
    };
    assert.deepEqual(step('teams'), step('ffa').map(d => d - 1), n + ' fighters');
    const { game } = load('teams', n), W = game.worldW, per = Math.ceil(n / 2);
    assert.equal(game.fighters.length, n);
    game.fighters.forEach((f, i) => {
      const at = n + ' fighters, #' + (i + 1);
      assert.equal(f.team, i % 2, at);
      assert.equal(f.facing, i % 2 ? -1 : 1, at);
      assert.equal(f.x, 40 + (W - 80) * (Math.floor(i / 2) + 0.5) / per + (i % 2 ? 30 : -30), at);
    });
  }
});

for (const [mode, teams] of MODES) {
  test(mode + ': fighters are spread over the screen, each neighbor an enemy, for 2 to 16 fighters', () => {
    for (const [width, height, scale] of [[1280, 720, 100], [720, 1280, 200]]) {
      for (const n of COUNTS) {
        const { game } = load(mode, n, { width, height, props: { figurescale: v(scale) } });
        const at = n + ' fighters, ' + width + ' x ' + height, row = [...game.fighters].sort((a, b) => a.x - b.x);
        assert.equal(new Set(row.map(f => f.team)).size, Math.min(teams, n), at);
        for (let i = 1; i < n; i++) assert.notEqual(row[i].team, row[i - 1].team, at + ': ' + row.map(f => f.team));
        // Fighters face right and left in turn, as with two teams, not each team one way (#788)
        assert.deepEqual(Array.from(game.fighters, f => f.facing), Array.from(game.fighters, (_, i) => (i % 2 ? -1 : 1)), at + ': facing');
        const gap = (game.worldW - 80) / n;
        for (const [i, f] of row.entries()) assert.ok(Math.abs(f.x - (40 + gap * (i + 0.5))) < 1e-6, at + ': #' + (f.id + 1) + ' at ' + f.x);
        // As even as the count allows
        const size = Array.from({ length: Math.min(teams, n) }, (_, t) => row.filter(f => f.team === t).length);
        assert.ok(Math.max(...size) - Math.min(...size) <= 1, at + ': ' + size);
      }
    }
  });

  test(mode + ': nobody targets or hurts a teammate, for 2 to 16 fighters', () => {
    let hits = 0;
    for (const n of COUNTS) {
      const { game, window } = load(mode, n, { seed: n });
      const { Fighter } = window.__t, takeHit = Fighter.prototype.takeHit;
      Fighter.prototype.takeHit = function (by, ...a) {
        const from = by.owner || by;
        hits++;
        assert.notEqual(from.team, this.team, n + ' fighters: #' + (from.id + 1) + ' hit teammate #' + (this.id + 1));
        return takeHit.call(this, by, ...a);
      };
      for (let t = 0; t < 6; t += 1 / 60) {
        game.update(1 / 60);
        for (const f of game.fighters) {
          if (f.alive && f.target) assert.notEqual(f.target.team, f.team, n + ' fighters: #' + (f.id + 1) + ' targets teammate #' + (f.target.id + 1));
        }
      }
    }
    assert.ok(hits > 100, hits + ' hits');
  });

  test(mode + ': the round goes on while two teams stand and ends when one is left, which the banner and the score name', () => {
    for (const n of COUNTS) {
      const sides = Math.min(teams, n);
      for (let team = 0; team < sides; team++) {
        const { game, draw } = load(mode, n, { props: { showscore: v(true) } });
        for (const f of game.fighters) f.W = f.joints();
        const other = (team + 1) % sides, at = n + ' fighters, ' + NAMES[team];
        for (const f of game.fighters) if (f.team !== team && f.team !== other) { f.hp = 0; f.ko(0, 0); }
        game.checkRound(0);
        assert.equal(game.roundOver, false, at + ': two teams stand');
        leave(game, team);
        assert.equal(game.roundOver, true, at);
        assert.equal(game.winnerText, NAMES[team] + ' WINS!', at);
        assert.deepEqual([...game.score.wins], Array.from({ length: sides }, (_, t) => +(t === team)), at);
        const drawn = draw(), color = game.colorOf(game.fighters[team], true);
        assert.equal(drawn.find(o => o.title).text, NAMES[team] + ' WINS!', at);
        assert.equal(drawn.find(o => o.title).color, color, at);
        const line = drawn.filter(o => !o.title && NAMES.some(s => o.text.includes(s)));
        assert.equal(line.find(o => o.text.includes(NAMES[team])).color, color, at);
        assert.ok(line.find(o => o.text.includes(NAMES[team])).text.includes('1'), at + ': ' + line.map(o => o.text));
      }
    }
  });
}

test('the score lists each team that has a fighter, two teams as RED n : m BLUE', () => {
  const line = (mode, n) => {
    const { game, draw } = load(mode, n, { props: { showscore: v(true) } });
    [5, 3, 0, 12].forEach((w, t) => { if (t < game.score.wins.length) game.score.wins[t] = w; });
    return draw().map(o => o.text).join('|');
  };
  assert.equal(line('teams', 8), 'RED 5| : |3 BLUE');
  assert.equal(line('teams3', 8), 'RED 5|BLUE 3|YELLOW 0');
  assert.equal(line('teams4', 8), 'RED 5|BLUE 3|YELLOW 0|GREEN 12');
  // Fewer fighters than teams: only the teams that have one
  assert.equal(line('teams4', 3), 'RED 5|BLUE 3|YELLOW 0');
  assert.equal(line('teams4', 2), 'RED 5| : |3 BLUE');
  assert.equal(line('teams3', 2), 'RED 5| : |3 BLUE');
});

test('the score of four teams stays on screen and clear of the REPLAY tag, on narrow screens too', () => {
  for (const [width, height, scale] of [[1280, 720, 100], [1280, 720, 200], [1280, 1024, 200], [720, 1280, 100], [720, 1280, 200], [400, 900, 200]]) {
    const { game, window, draw } = load('teams4', 16, { width, height, props: { showscore: v(true), figurescale: v(scale) } });
    game.score.wins.fill(1234);
    const drawn = draw(), at = width + ' x ' + height + ' at ' + scale + '%';
    assert.equal(drawn.length, 4, at);
    assert.ok(drawn[0].x >= 14 - 1e-6, at + ': starts at ' + drawn[0].x);
    const end = drawn[3].x + drawn[3].w, tag = window.__t.replayTagLeft();
    assert.ok(end <= tag, at + ': ends at ' + end + ', the tag starts at ' + tag);
    for (let i = 1; i < 4; i++) assert.ok(drawn[i].x > drawn[i - 1].x + drawn[i - 1].w, at + ': two teams overlap');
  }
});

test('changing between team modes starts the tally over', () => {
  const { game, window } = load('teams4', 8);
  leave(game, 3);
  assert.deepEqual([...game.score.wins], [0, 0, 0, 1]);
  window.wallpaperPropertyListener.applyUserProperties({ gamemode: v('teams3') });
  assert.deepEqual([...game.score.wins], [0, 0, 0]);
  window.wallpaperPropertyListener.applyUserProperties({ gamemode: v('ffa') });
  assert.deepEqual([...game.score.wins], Array(8).fill(0));
});

test('round rules for free-for-all play as Normal with 3 and 4 teams', () => {
  for (const [mode] of MODES) for (const rules of ['king', 'ladder', 'tournament']) {
    const { game } = load(mode, 8, { props: { roundrules: v(rules) } });
    assert.ok(game.fighters.every(f => f.state !== 'wait' && !f.king), mode + ' ' + rules);
    assert.equal(game.tournament, null, mode + ' ' + rules);
  }
});

test('the simulated color blindness finds the old RED and GREEN alike, and leaves normal vision as it is (#865)', () => {
  const d = (cols, vision) => +closest(cols, vision).d.toFixed(1), RG = ['#ff6b6b', '#51cf66'], YG = ['#ffd43b', '#51cf66'];
  assert.deepEqual([d(RG), d(RG, 'deutan'), d(RG, 'protan')], [71.6, 3.5, 21.1]);
  assert.deepEqual([d(YG), d(YG, 'deutan'), d(YG, 'protan')], [32.5, 14.8, 9]);
});

test('the four team colors differ by 9.6 or more on the dark default, 9 on the light background, to the color-blind too (#865), and stand 3:1 on both', () => {
  for (const [name, bg, apart] of [['dark', [17, 19, 24], 9.6], ['light', [241, 235, 219], 9]]) {
    const { game, draw } = load('teams4', 4, { props: { backgroundcolor: v(bg.map(x => x / 255).join(' ')) } });
    draw();
    const cols = Array.from(game.fighters, f => game.colorOf(f));
    for (const vision of ['normal', 'deutan', 'protan']) {
      const c = closest(cols, vision);
      assert.ok(c.d >= apart, name + ', ' + vision + ': ' + cols[c.i] + ' and ' + cols[c.j] + ' differ by ' + c.d.toFixed(2));
    }
    for (const col of cols) {
      const r = contrast(over(col, 0.85, bg), bg);
      assert.ok(r >= 3, name + ': ' + col + ' stands ' + r.toFixed(2) + ':1');
    }
    // Text inside a black outline keeps the light colors on any backdrop
    const text = Array.from(game.fighters, f => game.colorOf(f, true));
    assert.deepEqual(text.slice(0, 2), ['#ff6b6b', '#4dabf7']);
    for (const col of text) assert.ok(contrast(parse(col), [0, 0, 0]) >= 4.5, col);
  }
});
