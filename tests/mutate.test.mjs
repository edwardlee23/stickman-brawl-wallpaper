// scripts/mutate.mjs (#779): the mutants it makes, the test files it picks for one, the accepted list,
// the exit codes, and that it never writes to wallpaper/. The runs use a small wallpaper of their own
// in a temporary folder, with the real loader and scripts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mutants, moved, change, applyAccepted, sample, diffLines, filesFor, parseArgs } from '../scripts/mutate.mjs';
import { alignRan } from '../scripts/mutate-hooks.mjs';
import { modules, stripModule } from './load-main.mjs';

const changes = text => mutants('a.js', text).map(change);
// The text with each mutant of these operators made, compared without its spaces
const bare = s => s.replace(/\s+/g, '');
const made = (text, ...ops) => mutants('a.js', text).filter(m => ops.includes(m.op)).map(m => bare(text.slice(0, m.at) + m.new + text.slice(m.at + m.old.length)));

test('numbers move by a quarter, whole ones by 1 or more', () => {
  assert.deepEqual([0, 1, 4, 30, 0.4, 1.45].map(moved), [1, 2, 5, 38, 0.5, 1.8125]);
  assert.deepEqual(changes('const a = 0.4;'), ['0.4 -> 0.5']);
});

test('comparisons turn, and a boundary at a whole number is made strict', () => {
  assert.deepEqual(changes('const a = b < c;'), ['< -> >=']);
  assert.deepEqual(changes('const a = b === c;'), ['=== -> !==']);
  assert.deepEqual(changes('const a = b <= c;'), ['<= -> >']);
  assert.deepEqual(changes('const a = b <= 2;'), ['<= -> >', '<= -> <', '2 -> 3']);
});

test('&& and || swap, and a condition is negated unless turning its one comparison does the same', () => {
  assert.deepEqual(changes('if (a && b) { }'), ['negate a && b', '&& -> ||', 'drop a &&', 'drop && b']);
  assert.deepEqual(changes('if (a()) { }'), ['negate a()']);
  assert.deepEqual(changes('if (a > b) { }'), ['> -> <=']);
  const [m] = mutants('a.js', 'if (a && b) { }');
  assert.equal(m.new, '!(a && b)');
});

test('each operand of an && or || is dropped once, and no more than the operand (#1048)', () => {
  for (const [text, ...want] of [
    ['x = a && b && c;', 'x = b && c;', 'x = a && c;', 'x = a && b;'],
    // && binds tighter: an operand of || holds the whole of its &&s
    ['x = a && b || c;', 'x = b || c;', 'x = a || c;', 'x = c;', 'x = a && b;'],
    ['x = a || b && c;', 'x = b && c;', 'x = a;', 'x = a || c;', 'x = a || b;'],
    ['x = a || b ? c : d;', 'x = b ? c : d;', 'x = a ? c : d;'],
    ['x = c ? !a.of(1)[2] && b : d;', 'x = c ? b : d;', 'x = c ? !a.of(1)[2] : d;'],
    ['f(a, b < 1 || (c, d), e);', 'f(a, (c, d), e);', 'f(a, b < 1, e);'],
    // A return, an arrow, a declaration, a loop's list and the head of an if come before the operand
    ['return a || b;', 'return b;', 'return a;'],
    ['const f = n => n || 1;', 'const f = n => 1;', 'const f = n => n;'],
    ['for (const c of a || b) { }', 'for (const c of b) { }', 'for (const c of a) { }'],
    ['if (a) b || c();', 'if (a) c();', 'if (a) b;'],
    ['if (a) { } !b && c();', 'if (a) { } c();', 'if (a) { } !b;'],
    ['const v = { k: 1 }[k] || 2;', 'const v = 2;', 'const v = { k: 1 }[k];'],
    ['x = a &&\n  b', 'x = b', 'x = a'],
    ['const f = o => o && { x: 1 };', 'const f = o => o;'],
  ]) assert.deepEqual(made(text, 'dropand', 'dropor'), want.map(bare), text);
  const ids = mutants('a.js', 'x = a && b || c;').map(m => m.id);
  assert.equal(new Set(ids).size, ids.length, ids.join(' '));
});

test('each argument of Math.min and Math.max, and each bound of clamp, is dropped (#1124)', () => {
  for (const [text, ...want] of [
    ['x = Math.max(a, f(b, c) + 1, 40);', 'x = Math.max(-Infinity, f(b, c) + 1, 40);', 'x = Math.max(a, -Infinity, 40);', 'x = Math.max(a, f(b, c) + 1, -Infinity);'],
    ['x = Math.min(a, ...b);', 'x = Math.min(Infinity, ...b);', 'x = Math.min(a, Infinity);'],
    ['x = clamp(v, a, b);', 'x = clamp(v, -Infinity, b);', 'x = clamp(v, a, Infinity);'],
    ['x = Math.max(clamp(v, a, b), c);', 'x = Math.max(-Infinity, c);', 'x = Math.max(clamp(v, a, b), -Infinity);', 'x = Math.max(clamp(v, -Infinity, b), c);', 'x = Math.max(clamp(v, a, Infinity), c);'],
    // One argument is no choice between two; other calls, and the definition of clamp, have no bound to drop
    ['x = Math.max(...a); x = Math.hypot(a, b); x = o.max(a, b); x = o.clamp(v, a, b); const clamp = (v, a, b) => v;'],
  ]) assert.deepEqual(made(text, 'dropbound'), want.map(bare), text);
  assert.deepEqual(changes('x = Math.max(a, b);').slice(1), ['drop a', 'drop b']);
});

test('each term of a sum of numbers is turned and dropped, and a sign of its own turned (#1124)', () => {
  for (const [text, ...want] of [
    // The first term has no operator to turn: 0 takes its place
    ['x = a + b * c - d;', 'x = 0 + b * c - d;', 'x = a - b * c - d;', 'x = a - d;', 'x = a + b * c + d;', 'x = a + b * c;'],
    ['x = -Math.PI / 2;', 'x = +Math.PI / 2;'],
    ['f(-1, a);', 'f(+1, a);'],
    ['x = -a + b;', 'x = +a + b;', 'x = 0 + b;', 'x = -a - b;', 'x = -a;'],
    ['x = a * -b;', 'x = a * +b;'],
    // Turning the operator before a sign, or the sign, is the same change
    ['x = a - -b;', 'x = 0 - -b;', 'x = a + -b;', 'x = a;'],
    ['x = a - b ** 2;', 'x = 0 - b ** 2;', 'x = a + b ** 2;', 'x = a;'],
    ['x = 0 - a;', 'x = 0 + a;', 'x = 0;'],
    // What binds looser than + ends a term
    ['x = a < b + c && d;', 'x = a < 0 + c && d;', 'x = a < b - c && d;', 'x = a < b && d;'],
    ['x = a + b << c | d;', 'x = 0 + b << c | d;', 'x = a - b << c | d;', 'x = a << c | d;'],
    ['x = k in a + b;', 'x = k in 0 + b;', 'x = k in a - b;', 'x = k in a;'],
    ['x = a ? b : c[0] + d;', 'x = a ? b : 0 + d;', 'x = a ? b : c[0] - d;', 'x = a ? b : c[0];'],
    ['const f = n => n + 1;', 'const f = n => 0 + 1;', 'const f = n => n - 1;', 'const f = n => n;'],
    ['return a++ + b;', 'return 0 + b;', 'return a++ - b;', 'return a++;'],
    ['if (a) x = 1; else x += a + b;', 'if (a) x = 1; else x += 0 + b;', 'if (a) x = 1; else x += a - b;', 'if (a) x = 1; else x += a;'],
    ['x = a + // why\n  b; // c', 'x = 0 + // why\n  b; // c', 'x = a - // why\n  b; // c', 'x = a; // c'],
  ]) assert.deepEqual(made(text, 'sign', 'dropterm').sort(), want.map(bare).sort(), text);
  assert.deepEqual(changes('x = a + b;'), ['remove x = a + b', 'drop a', 'drop + b', 'turn + b']);
  assert.deepEqual(changes('return -a / 2;'), ['turn -a / 2', '2 -> 3']);
  const ids = mutants('a.js', 'x = -a + Math.max(b - c, clamp(d, -e, f + 1));').map(m => m.id);
  assert.equal(new Set(ids).size, ids.length, ids.join(' '));
});

test('the breaks of #1123 are among the mutants of their lines (#1124)', () => {
  for (const [text, ...want] of [
    ['this.x = th.hx1 + this.facing * th.lie;', 'drop + this.facing * th.lie'],
    ['this.rot = -Math.PI / 2; this.fallSign = -1;', 'turn -Math.PI / 2', 'turn -1'],
    ['if (lies) { this.lie(-1, lies); return; }', 'turn -1'],
    ['const y = Math.min(th.hy0, Math.max(sh.y - 32, ceilingOver(feet, x - LIFT_HALF, x + LIFT_HALF) + 10, 40));',
      'drop ceilingOver(feet, x - LIFT_HALF, x + LIFT_HALF) + 10', 'drop 40'],
  ]) for (const c of want) assert.ok(changes(text).includes(c), c + ' of ' + text);
});

test('strings joined with + are left alone, and a sum of numbers beside a string is not (#1124)', () => {
  for (const text of ["x = '#' + id;", "x = a + b + 'px';", "x = a + (b ? 'c' : 'd') + e;", 'x = a + \x60b\x24{ c }\x60;', "x = a.map(b => b + b).join('');"]) {
    assert.deepEqual(made(text, 'sign', 'dropterm'), [], text);
  }
  for (const [text, ...want] of [
    ["x = '#' + (a + b);", "x = '#' + (0 + b);", "x = '#' + (a - b);", "x = '#' + (a);"],
    ["x = a.map(b => f(b + c)).join('');", "x = a.map(b => f(0 + c)).join('');", "x = a.map(b => f(b - c)).join('');", "x = a.map(b => f(b)).join('');"],
    // A string that is compared, a key or an argument is no term
    ["x = (a === 'b' ? 1 : 2) + S['c'] + f('d');", "x = 0 + S['c'] + f('d');", "x = (a === 'b' ? 1 : 2) - S['c'] + f('d');", "x = (a === 'b' ? 1 : 2) + f('d');",
      "x = (a === 'b' ? 1 : 2) + S['c'] - f('d');", "x = (a === 'b' ? 1 : 2) + S['c'];"],
  ]) assert.deepEqual(made(text, 'sign', 'dropterm').sort(), want.map(bare).sort(), text);
});

test('a statement that is only a call or an assignment is removed, and nothing else is', () => {
  assert.deepEqual(changes('f(a); this.x.y = g({ h: i }); n++; if (a()) b.c(); else d[e] = f;'),
    ['remove f(a)', 'remove this.x.y = g({ h: i })', 'remove n++', 'negate a()', 'remove b.c()', 'remove d[e] = f']);
  // Declarations, returns, a loop's head, an object's keys, methods and a default are no such statement
  assert.deepEqual(changes('const a = f(); let b; for (i = a; b; i++) { } return (a); const { c = d } = e; class F { g(h) { } get i() { } }'), []);
});

test('comments, strings and imports are left alone', () => {
  assert.deepEqual(changes("import { a } from './b.js';\n// if (a < 1) f();\n/* 2 */ const c = '3 < 4' + \x605 \x24{ d } 6\x60;\nexport { c };\n"), []);
});

test('a mutant\'s id gives its file, line, column and operator, and the module still parses with it', () => {
  assert.deepEqual(mutants('a.js', 'let a;\n  a = 1;').map(m => [m.id, m.code]), [['a.js:2:3:remove', 'a = 1;'], ['a.js:2:7:number', 'a = 1;']]);
  let n = 0;
  for (const { name, text } of modules) {
    for (const m of mutants(name, text)) {
      if (n++ % 25) continue;
      assert.equal(text.slice(m.at, m.at + m.old.length), m.old);
      const code = stripModule(name, text.slice(0, m.at) + m.new + text.slice(m.at + m.old.length));
      assert.doesNotThrow(() => new vm.Script('() => {' + code + '\n}'), m.id);
    }
  }
  assert.ok(n > 5000, n + ' mutants in wallpaper/');
});

test('a mutant runs the test files that execute its place, the quickest first', () => {
  const map = { slow: { seconds: 9, ran: [[0, 50]] }, quick: { seconds: 1, ran: [[10, 20], [30, 40]] }, other: { seconds: 0.1, ran: [[60, 70]] },
    text: { seconds: 2, ran: [] }, broken: { failed: true } };
  assert.deepEqual(filesFor(15, map), ['quick', 'slow']);
  assert.deepEqual(filesFor(20, map), ['slow']);
  // A file that reads the source as text joins the others, but alone does not make a place executed
  assert.deepEqual(filesFor(15, map, ['text', 'quick', 'broken']), ['quick', 'text', 'slow']);
  assert.deepEqual(filesFor(55, map, ['text']), []);
});

test('coverage of a patched script lands on the lines of the script as it was', () => {
  const base = 'aa\nbb\ncc\ndd\nee\nff\n';
  const ranIn = (script, ...lines) => {
    const ran = new Uint8Array(script.length);
    for (const l of lines) ran.fill(1, script.indexOf(l), script.indexOf(l) + l.length);
    const out = alignRan(base, script, ran);
    return base.split('\n').filter((l, i) => l && out[i * 3] && out[i * 3 + 1]);
  };
  assert.deepEqual(ranIn(base, 'aa', 'dd'), ['aa', 'dd']);
  assert.deepEqual(ranIn('aa\nnew\nnew2\nbb\ncc\ndd\nee\nff\n', 'new', 'cc', 'ff'), ['cc', 'ff'], 'lines put in');
  assert.deepEqual(ranIn('aa\ndd\nee\nff\n', 'dd', 'ff'), ['dd', 'ff'], 'lines taken out');
  assert.deepEqual(ranIn('aa\nbb\ncc patched\ndd\nee\nff more\n', 'cc', 'ee', 'more'), ['cc', 'ee', 'ff'], 'lines changed');
});

test('the accepted list takes out what it names, reports an entry that names nothing, and wants a reason', () => {
  const all = mutants('a.js', 'const a = 0.4;\n  f(a);');
  const entry = { file: 'a.js', line: 'f(a);', change: 'remove f(a)', reason: 'no difference' };
  const gone = { ...entry, line: 'g(a);' };
  const r = applyAccepted(all, [entry, gone]);
  assert.deepEqual(r.left.map(change), ['0.4 -> 0.5']);
  assert.deepEqual(r.stale, [gone]);
  assert.throws(() => applyAccepted(all, [{ ...entry, reason: '' }]), /reason/);
});

test('an accepted entry takes out one mutant: of several alike in its line, the one nth names, and none without it (#1173)', () => {
  // Two alike in one line, and the same line again
  const all = mutants('a.js', 'f(0, x, 0);\nf(0, x, 0);').filter(m => m.op === 'number'), ids = all.map(m => m.id);
  const entry = { file: 'a.js', line: 'f(0, x, 0);', change: '0 -> 1', reason: 'no difference' };
  const taken = (...list) => { const { left } = applyAccepted(all, list); return ids.filter(id => !left.some(m => m.id === id)); };
  assert.equal(ids.length, 4);
  assert.deepEqual(taken({ ...entry, nth: 2 }), [ids[1]]);
  assert.deepEqual(taken({ ...entry, nth: 1 }, { ...entry, nth: 4 }), [ids[0], ids[3]]);
  const r = applyAccepted(all, [entry]);
  assert.equal(r.left.length, 4, 'an entry that fits several accepts none');
  assert.deepEqual(r.unclear, [{ entry, ids }]);
  assert.deepEqual(r.stale, []);
  const past = { ...entry, nth: 5 };
  assert.deepEqual(applyAccepted(all, [past, { ...entry, nth: 1 }]).stale, [past]);
  for (const nth of [0, -1, 1.5, '2', null]) assert.throws(() => applyAccepted(all, [{ ...entry, nth }]), /nth/, JSON.stringify(nth));
});

test('a sample is the same for the same seed, and another for another', () => {
  const list = Array.from({ length: 500 }, (_, i) => i), s = sample(list, 20, 1);
  assert.equal(new Set(s).size, 20);
  assert.deepEqual(sample(list, 20, 1), s);
  assert.notDeepEqual(sample(list, 20, 2), s);
  assert.equal(sample([1, 2], 20, 1).length, 2);
});

test('a diff gives the lines it adds or changes, in the modules only', () => {
  const d = diffLines('+++ b/wallpaper/a.js\n@@ -3 +3,2 @@ x\n-a\n+b\n+c\n@@ -9,2 +10,0 @@\n-d\n-e\n@@ -20,0 +19 @@\n+f\n+++ b/wallpaper/project.json\n@@ -1 +1 @@\n+++ /dev/null\n@@ -1 +0,0 @@\n');
  assert.deepEqual([...d].map(([f, s]) => [f, [...s]]), [['a.js', [3, 4, 19]]]);
});

test('bad arguments are refused', () => {
  const o = parseArgs(['--file', 'wallpaper/a.js', '--lines', '2-5', '--sample', '3', '--seed', '9', '--jobs', '2', '--list']);
  assert.deepEqual([o.file, o.lines, o.sample, o.seed, o.jobs, o.list], ['a.js', [2, 5], 3, 9, 2, true]);
  assert.deepEqual(parseArgs(['--file', 'a.js', '--lines', '7']).lines, [7, 7]);
  for (const argv of [[], ['--list'], ['--lines', '1-2'], ['--file', 'a.js', '--lines', '5-2'], ['--file'], ['--sample', '0'], ['--sample', 'x'],
    ['--changed', '--seed', '1.5'], ['--changed', '--jobs', '0'], ['--id', '--list'], ['--sample', '3', '--report'], ['--all'], ['a.js']]) {
    assert.throws(() => parseArgs(argv), Error, argv.join(' '));
  }
});

// ---------- Runs over a small wallpaper ----------
let dir;
const put = (f, text) => { fs.mkdirSync(join(dir, f, '..'), { recursive: true }); fs.writeFileSync(join(dir, f), text); };
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a], { cwd: dir, stdio: 'pipe' });
const run = (...a) => {
  const r = spawnSync(process.execPath, [join(dir, 'scripts/mutate.mjs'), ...a], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
};
const MAIN = `import { rand } from './util.js';
const low = n => n < 40;
function never() { return low(1); }
function frame() { }
window.__stickmanBrawl = { low, never };
requestAnimationFrame(frame);
`;
const RULE = MAIN.replace('low, never', 'low, never, high: n => n > 70');
const testOf = (name, body) => `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain, source } from './load-main.mjs';
test('${name}', () => { const { game } = loadMain(); ${body} });
`;
const wallpaper = () => {
  const folder = join(dir, 'wallpaper');
  return fs.readdirSync(folder).map(f => join(folder, f)).map(f => [f, fs.readFileSync(f, 'utf8'), fs.statSync(f).mtimeMs]);
};

before(() => {
  dir = fs.mkdtempSync(join(tmpdir(), 'mutate-test-'));
  for (const f of ['scripts/mutate.mjs', 'scripts/mutate-hooks.mjs', 'scripts/shard.mjs', 'tests/load-main.mjs', 'tests/module-scan.mjs']) {
    put(f, fs.readFileSync(fileURLToPath(new URL('../' + f, import.meta.url)), 'utf8'));
  }
  put('package.json', '{ "type": "module" }');
  put('.gitignore', 'node_modules/\n');
  put('.gitattributes', '* -text\n');
  put('scripts/mutate-accepted.json', '[]');
  put('wallpaper/util.js', 'const fightRand = (a, b) => b;\nconst rand = (a, b) => fightRand(a, b);\nexport { rand };\n');
  put('wallpaper/main.js', MAIN);
  put('tests/low.test.mjs', testOf('low', 'assert.ok(game.low(39)); assert.ok(!game.low(40));'));
  git('init', '-q'); git('add', '.'); git('commit', '-q', '-m', 'a'); git('update-ref', 'refs/remotes/origin/main', 'HEAD');
});
after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20 }));   // Windows may hold what a test just killed had open

test('--changed names a rule no test looks at, and not once one does; wallpaper/ is left as it was', () => {
  assert.equal(run('--changed').code, 0, 'nothing changed');
  put('wallpaper/main.js', RULE);
  const was = wallpaper();
  // The rule on a line every load executes, called by no test: its place never runs
  let r = run('--changed');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /no test runs {3}main\.js:5:\d+:number {2}\[70 -> 88\]/);
  // Called, but not looked at closely
  put('tests/high.test.mjs', testOf('high', 'assert.ok(game.high(100));'));
  r = run('--changed');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /survived {7}main\.js:5:\d+:number {2}\[70 -> 88\]/);
  assert.match(r.out, /3 mutants: 2 noticed, 1 survived, 0 where no test runs/);
  assert.match(r.out, /running 1 of 2 test files/, 'the other file\'s coverage is kept');
  put('tests/high.test.mjs', testOf('high', 'assert.ok(game.high(71)); assert.ok(!game.high(70));'));
  r = run('--changed');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /3 mutants: 3 noticed/);
  assert.deepEqual(wallpaper(), was);
});

test('a test that fails because its patch no longer fits does not count as noticing', () => {
  const ID = 'main.js:2:22:number';   // 40, in low
  put('tests/low.test.mjs', testOf('low', "assert.ok(game.low(1)); assert.ok(source.includes('n < 40'), 'main.js no longer has n < 40');"));
  let r = run('--id', ID);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /survived .*1 of them could not patch/);
  // The accepted list takes it out of a wider run; the entry for a line that is gone is reported
  put('scripts/mutate-accepted.json', JSON.stringify([{ file: 'main.js', line: 'const low = n => n < 40;', change: '40 -> 50', reason: 'a test' },
    { file: 'main.js', line: 'gone();', change: 'remove gone()', reason: 'a test' }]));
  r = run('--file', 'main.js', '--lines', '2');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /1 mutants: 1 noticed.*1 more accepted/);
  assert.match(r.out, /accepted, but gone: main\.js: gone\(\);/);
  // One that fits two mutants is refused by name, and the mutants stay in the run
  put('wallpaper/main.js', MAIN.replace('n < 40;', 'n < 40 && n < 40;'));
  put('scripts/mutate-accepted.json', JSON.stringify([{ file: 'main.js', line: 'const low = n => n < 40 && n < 40;', change: '40 -> 50', reason: 'a test' }]));
  r = run('--file', 'main.js', '--lines', '2', '--list');
  assert.match(r.out, /accepted, but unclear: main\.js: const low = .* fits main\.js:2:22:number main\.js:2:32:number; say which with "nth"/);
  assert.equal(r.out.match(/^main\.js:2:\d+:number /gm).length, 2, r.out);
  put('wallpaper/main.js', MAIN);
});

test('--report adds what the tests let through to a file and exits 0; with nothing tested it exits 2 (#970)', () => {
  const file = join(dir, 'summary.md'), report = (...a) => run('--file', 'main.js', ...a, '--report', file);
  put('scripts/mutate-accepted.json', '[]');
  put('wallpaper/main.js', RULE);
  put('tests/low.test.mjs', testOf('low', 'assert.ok(game.low(39)); assert.ok(!game.low(40));'));
  put('tests/high.test.mjs', testOf('high', 'assert.ok(game.high(100));'));
  put('tests/red.test.mjs', testOf('red', 'assert.ok(false);'));
  put('summary.md', 'before\n');
  let r = report();
  assert.equal(r.code, 0, r.out);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^before\n/, 'the file is added to');
  assert.match(text, /^\d+ mutants: \d+ noticed, [1-9]\d* survived, [1-9]\d* where no test runs/m);
  assert.match(text, /^survived {7}main\.js:5:\d+:number {2}\[70 -> 88\]/m);
  assert.match(text, /^no test runs {3}main\.js:3:\d+:number {2}\[1 -> 2\]/m);
  assert.match(text, /fail with no mutant: tests\/red\.test\.mjs/);
  // A place no test runs, and one no mutant can be made at
  for (const line of ['3', '4']) {
    r = report('--lines', line);
    assert.equal(r.code, 2, 'line ' + line + ': ' + r.out);
    assert.match(r.out, /no mutant could be tested/);
  }
  fs.rmSync(join(dir, 'tests/red.test.mjs'));
});

test('the coverage kept is thrown away when any file a test may read changes, and not when only a test file does (#1019)', () => {
  const ID = 'main.js:2:22:number';   // 40, in low
  const title = t => put('wallpaper/project.json', JSON.stringify({ title: t }));
  const low = testOf('low', "assert.ok(game.low(1)); assert.equal(JSON.parse(readFileSync(new URL('../wallpaper/project.json', import.meta.url), 'utf8')).title, 'a');");
  put('tests/low.test.mjs', "import { readFileSync } from 'node:fs';\n" + low);
  put('tests/high.test.mjs', testOf('high', 'assert.ok(game.high(100));'));
  put('README.md', 'a\n');
  title('a');
  git('add', '.');
  let r = run('--id', ID);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /survived {7}main\.js:2:22:number/);
  // The test now fails with no mutant, so its failure says nothing about the mutant
  title('b');
  r = run('--id', ID);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /fail with no mutant: tests\/low\.test\.mjs/);
  assert.match(r.out, / 0 noticed/);
  title('a');
  run('--id', ID);
  assert.doesNotMatch(run('--id', ID).out, /coverage: running/, 'nothing changed');
  const steps = [
    ['a README', 2, () => put('README.md', 'b\n')],
    ['a file of bytes that are no text', 2, () => fs.writeFileSync(join(dir, 'demo.gif'), Buffer.from([0xff]))],
    ['another such byte', 2, () => fs.writeFileSync(join(dir, 'demo.gif'), Buffer.from([0xfe]))],
    ['a list in scripts/', 2, () => put('scripts/shard-times.json', '{}')],
    ['a tracked file taken away', 2, () => fs.rmSync(join(dir, 'README.md'))],
    ['a test file', 1, () => put('tests/high.test.mjs', testOf('high', 'assert.ok(game.high(99));'))],
  ];
  for (const [what, n, step] of steps) {
    step();
    assert.match(run('--id', ID).out, new RegExp('coverage: running ' + n + ' of 2 test files'), what);
  }
  // No test reads the accepted list, which gets its entries after a run
  put('scripts/mutate-accepted.json', '[ ]');
  assert.doesNotMatch(run('--id', ID).out, /coverage: running/, 'the accepted list');
});

test('it exits 2 on bad arguments, an unknown module or an unknown mutant', () => {
  for (const argv of [[], ['--all'], ['--file', 'none.js'], ['--id', 'main.js:1:1:turn']]) assert.equal(run(...argv).code, 2, argv.join(' '));
});

test('a run killed while a mutant runs leaves wallpaper/ as it was', async () => {
  const mark = join(dir, 'mark');
  // In the mutant (40 -> 50) the test leaves a mark and stays busy for a moment
  put('tests/low.test.mjs', testOf('low', "if (!game.low(45)) return; (await import('node:fs')).writeFileSync(new URL('../mark', import.meta.url), ''); for (const t = Date.now(); Date.now() - t < 1000;);")
    .replace('() => {', 'async () => {'));
  const was = wallpaper();
  const p = spawn(process.execPath, [join(dir, 'scripts/mutate.mjs'), '--id', 'main.js:2:22:number'], { stdio: 'ignore' });
  const closed = new Promise(r => p.once('close', r));
  while (!fs.existsSync(mark) && p.exitCode === null) await new Promise(r => setTimeout(r, 20));
  assert.ok(fs.existsSync(mark), 'the mutant ran');
  p.kill('SIGKILL');
  await closed;
  assert.deepEqual(wallpaper(), was);
  await new Promise(r => setTimeout(r, 1200));   // The test's own process ends by itself before the folder goes
});

test('an interrupt leaves nothing in the temp folder (#1174)', () => {
  const temp = join(dir, 'node_modules', 'temp'), mark = join(temp, 'mark');
  fs.mkdirSync(temp, { recursive: true });
  // While it is run for its coverage, the test leaves a mark and stays busy until the mark goes, as it may outlive the run
  put('tests/low.test.mjs', testOf('low', `(await import('node:fs')).writeFileSync(process.env.MARK, ''); const { existsSync } = await import('node:fs'); for (const t = Date.now(); existsSync(process.env.MARK) && Date.now() - t < 60000;);`)
    .replace('() => {', 'async () => {'));
  // The signal comes from inside: on Windows one from another process ends it with no handler run
  const interrupt = "import fs from 'node:fs'; setInterval(() => { if (!fs.existsSync(process.env.MARK)) return; console.log('there: ' + fs.readdirSync(process.env.TEMP)); process.emit('SIGINT'); }, 20);";
  const r = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(interrupt), join(dir, 'scripts/mutate.mjs'), '--id', 'main.js:2:22:number'],
    { encoding: 'utf8', env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp, MARK: mark } });
  fs.rmSync(mark, { force: true });
  assert.equal(r.status, 130, r.stdout + r.stderr);
  assert.match(r.stdout, /there: .*mutate-/, 'the coverage was not under way');
  assert.deepEqual(fs.readdirSync(temp).filter(f => f.startsWith('mutate-')), []);
});
