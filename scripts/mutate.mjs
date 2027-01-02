// Changes one thing at a time in wallpaper/ and runs the tests that execute it, to find the rules no
// test looks at (#779). A change (a mutant) is made in memory only, by tests/load-main.mjs from the
// variable STICKMAN_MUTANT: no file in wallpaper/ is written, also when a run is interrupted.
//
//   node scripts/mutate.mjs --changed                     the lines this branch changes against origin/main
//   node scripts/mutate.mjs --file reach.js --lines 20-60 one place (without --lines, the whole file)
//   node scripts/mutate.mjs --sample 20 --seed 7          20 mutants of all; the same seed, the same ones
//   node scripts/mutate.mjs --id reach.js:31:14:turn      one mutant again
//   ... --list                                            print the mutants and run nothing
//   ... --jobs 3                                          test processes at once (3)
//   ... --report <file>                                   add what the tests let through to file, as Markdown
//
// The mutants: a number moved by a quarter (a whole one by 1 or more), a comparison turned, <= and >=
// against a whole number made strict, && and || swapped, one operand of an && or || dropped, an if's
// condition negated, a statement that is only a call or an assignment removed, one argument of Math.min or
// Math.max or one bound of clamp dropped, and one term of a sum turned or dropped (#1124). + also joins
// strings: a sum with a string literal among its terms, or whose results join() puts together, is left alone.
//
// First every test file runs once with coverage, to learn what each executes; the result is kept in
// node_modules/.cache/. A changed test file runs again alone; a change to any other file git does not
// ignore (wallpaper/, a script, a README, a picture; not the accepted list) empties the cache, since any
// test may read it (#1019).
// A mutant then runs the test files that execute its place, the quickest first, and stops at the first
// that fails. A test that patches the modules by their text can fail because the text changed ("no longer
// has ..."), which says nothing about behavior: such a failure does not count, and the next file runs.
//
// scripts/mutate-accepted.json lists survivors that need no test, each with its reason:
//   { "file": "reach.js", "line": "<the line, trimmed>", "change": "<as printed>", "nth": 2, "reason": "..." }
// An entry accepts one mutant. Where its line and change fit several (two numbers alike in a line, or the
// line twice in the file), nth says which, counted from 1 in the file's order; without it the entry accepts
// none of them and the run says so. Two that are both accepted have an entry each (#1173).
//
// Exits 0 when the tests notice every mutant, 1 when one survives or no test executes its place, and
// 2 on bad arguments or when it cannot run. With --report, as the weekly workflow runs it, what the tests
// let through is in the file and no failure: it exits 0, and 2 also when no mutant could be tested, so a
// failed run means the run itself broke (#970).
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { modules, source, stripModule, lcg } from '../tests/load-main.mjs';
import { tokenize } from '../tests/module-scan.mjs';
import { testFiles } from './shard.mjs';
import { FAIL } from './mutate-hooks.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOKS = pathToFileURL(path.join(REPO, 'scripts', 'mutate-hooks.mjs')).href;
const CACHE = path.join(REPO, 'node_modules', '.cache', 'mutate.json');
// What a test says when the text it patches is gone
const ANCHOR = /no longer (has|ends|sets?|draws)\b|anchor not found|nothing to hook onto|update SIM_ANCHOR/;

// ---------- The mutants ----------
const TURN = { '<': '>=', '>': '<=', '<=': '>', '>=': '<', '===': '!==', '!==': '===', '==': '!=', '!=': '==' };
const ASSIGN = /^([-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)?=$/;
// What an operand of && or || cannot reach past at its own depth, but for the operators themselves
const BOUND = new Set([',', ';', '?', ':', '=>', '...']);
const BOUND_WORDS = new Set(['return', 'throw', 'else', 'case', 'do', 'yield', 'of']);
const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'return', 'throw', 'typeof', 'new', 'delete', 'void', 'await',
  'yield', 'super', 'do', 'else', 'case', 'default', 'break', 'continue', 'const', 'let', 'var', 'function', 'class', 'import', 'export', 'try', 'catch']);

// What binds looser than the + and - of a sum, besides the operators above
const LOOSER = new Set(['&&', '&', '|', '^', '<<', '>>', '>>>', ...Object.keys(TURN)]);
const LOOSER_WORDS = new Set(['in', 'instanceof']);
// What stands in for an argument dropped, by its place: a number that never decides
const NEVER = { min: () => 'Infinity', max: () => '-Infinity', clamp: n => [null, '-Infinity', 'Infinity'][n] };

// A number moved far enough for a test with some tolerance to see it
export function moved(n) {
  return Number.isInteger(n) ? n + Math.max(1, Math.round(n / 4)) : Number((n * 1.25).toPrecision(6));
}

// Every mutant of one module, in the order of its text
export function mutants(file, text) {
  const t = tokenize(text), out = [], lines = text.split('\n');
  const close = new Map(), open = new Map(), inside = [];   // Matching brackets, and the bracket each token is in
  const stack = [];
  t.forEach((k, i) => {
    if (k.type === 'punct' && ')]}'.includes(k.value)) { const o = stack.pop(); close.set(o, i); open.set(i, o); }
    inside[i] = stack.at(-1);
    if (k.type === 'punct' && '([{'.includes(k.value)) stack.push(i);
  });
  const is = (i, v) => t[i]?.type === 'punct' && t[i].value === v;
  const name = (i, v) => t[i]?.type === 'name' && (v === undefined || t[i].value === v);
  const add = (op, i, to, by) => {
    const { line, at } = t[i];
    out.push({ id: [file, line, at - text.lastIndexOf('\n', at - 1), op].join(':'), file, line, op, at, old: text.slice(at, to), new: by, code: lines[line - 1].trim() });
  };
  // The token after a statement that starts at i and is only a call, an assignment or a step (x++),
  // or -1 for anything else
  const statementEnd = i => {
    const p = i - 1;
    const starts = p < 0 || is(p, ';') || is(p, '{') || is(p, '}') || name(p, 'else') ||
      (is(p, ')') && ['if', 'for', 'while'].some(v => name(open.get(p) - 1, v)));
    if (!starts || !name(i) || KEYWORDS.has(t[i].value) || (inside[i] !== undefined && !is(inside[i], '{'))) return -1;
    let j = i + 1;
    for (;;) {
      if ((is(j, '.') || is(j, '?.')) && name(j + 1)) j += 2;
      else if (is(j, '?.')) j++;
      else if (is(j, '(') || is(j, '[')) j = close.get(j) + 1;
      else break;
    }
    if (t[j]?.type === 'punct' && ASSIGN.test(t[j].value)) {
      while (j < t.length && !is(j, ';')) {
        if (is(j, '}')) return -1;
        j = close.has(j) ? close.get(j) + 1 : j + 1;
      }
    } else if (is(j, '++') || is(j, '--')) j++;
    else if (!is(j - 1, ')')) return -1;
    return is(j, ';') ? j : -1;
  };
  // Whether token j ends an operand: what follows is then an operator, a call or an index
  const ends = j => ['num', 'str', 'regex'].includes(t[j]?.type) || [')', ']', '}', '++', '--'].some(v => is(j, v)) ||
    (name(j) && (is(j - 1, '.') || ![KEYWORDS, BOUND_WORDS, LOOSER_WORDS].some(words => words.has(t[j].value))));
  const signs = j => is(j, '+') || is(j, '-');
  // Whether token j is the + or - between two terms, not the sign of one
  const joins = j => signs(j) && ends(j - 1);
  // Whether token j bounds an operand of the operator op: || binds looser than &&, so its operands hold &&s,
  // and both bind looser than + and -
  const bounds = (j, op) => {
    const sum = op === '+' || op === '-';
    if (t[j]?.type === 'name') return sum && LOOSER_WORDS.has(t[j].value) && !is(j - 1, '.');
    return t[j]?.type === 'punct' && (BOUND.has(t[j].value) || ASSIGN.test(t[j].value) || t[j].value === '||' || t[j].value === '??' ||
      (sum ? joins(j) || LOOSER.has(t[j].value) : t[j].value === op));
  };
  // The first token of the operand to the left of the operator at i
  const operandStart = i => {
    let j = i;
    for (;;) {
      const p = j - 1;
      if (p < 0 || p === inside[i] || bounds(p, t[i].value) || (t[p].type === 'name' && BOUND_WORDS.has(t[p].value) && !is(p - 1, '.'))) return j;
      if (!open.has(p)) { j = p; continue; }
      // The end of the statement before, or of the head of an if or a loop, is no part of it
      if (is(p, '}') && j < i && (t[j].type !== 'punct' || is(j, '!'))) return j;
      if (is(p, ')') && ['if', 'for', 'while'].some(v => name(open.get(p) - 1, v))) return j;
      j = open.get(p);
    }
  };
  // The token after the operand to its right
  const operandEnd = i => {
    let j = i + 1;
    while (j < t.length && !open.has(j) && !bounds(j, t[i].value)) j = close.has(j) ? close.get(j) + 1 : j + 1;
    return j;
  };
  // Whether the sum that the + or - at i is in joins strings, as far as its text shows: a string literal is
  // a term (one that is compared, a key or an argument is none), or join() puts its results together, as in
  // cs.map(c => c + c).join('')
  const joinsText = i => {
    const out = close.get(inside[i]);
    if (is(out + 1, '.') && name(out + 2, 'join')) return true;
    let from = operandStart(i), to = operandEnd(i);
    while (joins(from - 1)) from = operandStart(from - 1);
    while (joins(to)) to = operandEnd(to);
    for (let j = from; j < to; j++) {
      if (t[j].type === 'str' && ![j - 1, j + 1].some(n => ['===', '!==', '==', '!='].some(v => is(n, v)))) return true;
      if (close.has(j) && !(is(j, '(') && !ends(j - 1))) j = close.get(j);
    }
    return false;
  };
  const tail = j => t[j].at + t[j].value.length;
  t.forEach((k, i) => {
    const end = k.at + k.value.length;
    if (k.type === 'num' && Number.isFinite(Number(k.value))) add('number', i, end, String(moved(Number(k.value))));
    if (k.type === 'punct' && TURN[k.value]) {
      add('turn', i, end, TURN[k.value]);
      const whole = n => t[n]?.type === 'num' && Number.isInteger(Number(t[n].value));
      if ((k.value === '<=' || k.value === '>=') && (whole(i - 1) || whole(i + 1))) add('strict', i, end, k.value[0]);
    }
    if (is(i, '&&') || is(i, '||')) {
      add('logic', i, end, k.value === '&&' ? '||' : '&&');
      // Each operand of a chain once: the first with the operator after it, the others with the one before.
      // The id names the operator, as in a && b || c both chains have a first operand that starts at a
      const drop = k.value === '&&' ? 'dropand' : 'dropor', first = operandStart(i), next = operandEnd(i);
      // An object after an arrow would become the arrow's block
      if (!is(first - 1, k.value) && !(is(first - 1, '=>') && is(i + 1, '{'))) add(drop, first, t[i + 1].at, '');
      add(drop, i, k.at + text.slice(k.at, t[next]?.at).trimEnd().length, '');
    }
    if (name(i, 'if') && is(i + 1, '(')) {
      const c = close.get(i + 1), inner = t.slice(i + 2, c).filter(x => x.type === 'punct').map(x => x.value);
      // Of one comparison alone, turning it is the same change
      if (inner.some(v => v === '&&' || v === '||') || !inner.some(v => TURN[v])) add('negate', i + 2, t[c].at, '!(' + text.slice(t[i + 2].at, t[c].at) + ')');
    }
    if (signs(i) && !(joins(i) && joinsText(i))) {
      const next = operandEnd(i), to = tail(next - 1);
      if (joins(i)) {
        const first = operandStart(i);
        // 0 in the place of the first term, as in a - b ** 2, where -b ** 2 does not parse
        if (!joins(first - 1) && text.slice(t[first].at, tail(i - 1)) !== '0') add('dropterm', first, tail(i - 1), '0');
        add('dropterm', i, to, '');
      }
      // The sign after a + or - is left: turning the one before it is the same change
      if (joins(i) || (is(i, '-') && !joins(i - 1))) add('sign', i, to, (k.value === '+' ? '-' : '+') + text.slice(end, to));
    }
    const math = is(i - 1, '.') && name(i - 2, 'Math');
    if (is(i + 1, '(') && (math ? name(i, 'min') || name(i, 'max') : name(i, 'clamp') && !is(i - 1, '.'))) {
      const args = [i + 2], last = close.get(i + 1);
      for (let j = i + 2; j < last; j = close.has(j) ? close.get(j) + 1 : j + 1) if (is(j, ',')) args.push(j + 1);
      // Of one argument alone there is no other to take over
      if (args.length > 1) args.forEach((a, n) => {
        const never = NEVER[k.value](n);
        if (never) add('dropbound', a, tail((args[n + 1] ?? last + 1) - 2), never);
      });
    }
    const e = statementEnd(i);
    if (e > 0) add('remove', i, t[e].at, '');
  });
  return out;
}

const flat = s => s.replace(/\s+/g, ' ').trim();
export const change = m => m.op === 'remove' || m.op === 'negate' ? m.op + ' ' + flat(m.old) : m.op === 'sign' ? 'turn ' + flat(m.old) : m.op.startsWith('drop') ? 'drop ' + flat(m.old) : m.old + ' -> ' + m.new;

// The mutants the accepted list does not name; the entries that name none (stale); and those that fit several
// and do not say which (unclear), as { entry, ids }
export function applyAccepted(all, accepted) {
  const taken = new Set(), stale = [], unclear = [];
  for (const e of accepted) {
    if (!e.file || !e.line || !e.change || !e.reason) throw new Error('mutate-accepted.json: an entry needs file, line, change and reason: ' + JSON.stringify(e));
    if (e.nth !== undefined && !(Number.isInteger(e.nth) && e.nth > 0)) throw new Error('mutate-accepted.json: nth is a whole number from 1: ' + JSON.stringify(e));
    const fits = all.filter(m => e.file === m.file && e.line === m.code && e.change === change(m));
    if (fits.length > 1 && !e.nth) { unclear.push({ entry: e, ids: fits.map(m => m.id) }); continue; }
    const m = fits[(e.nth ?? 1) - 1];
    if (m) taken.add(m); else stale.push(e);
  }
  return { left: all.filter(m => !taken.has(m)), stale, unclear };
}

// n of the list, drawn by seed, in the list's order
export function sample(list, n, seed) {
  const rnd = lcg(seed), at = list.map((_, i) => i);
  for (let i = 0; i < 20; i++) rnd();   // The LCG's first numbers of near seeds are alike
  for (let i = at.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [at[i], at[j]] = [at[j], at[i]]; }
  return at.slice(0, n).sort((a, b) => a - b).map(i => list[i]);
}

// The lines a diff with no context (git diff -U0) adds or changes: module name -> set of lines
export function diffLines(diff) {
  const out = new Map();
  let set = null;
  for (const l of diff.split('\n')) {
    const f = /^\+\+\+ (?:b\/wallpaper\/([\w-]+\.js)$)?/.exec(l), h = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (f) { set = f[1] ? new Set() : null; if (set) out.set(f[1], set); }
    if (h && set) for (let i = 0; i < +(h[2] ?? 1); i++) set.add(+h[1] + i);
  }
  return out;
}
const git = (...a) => execFileSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 28 });
function changedLines() {
  const out = diffLines(git('diff', '-U0', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', git('merge-base', 'origin/main', 'HEAD').trim(), '--', 'wallpaper'));
  // A module git does not track yet is new, every line of it
  for (const f of git('ls-files', '--others', '--exclude-standard', 'wallpaper').split('\n')) {
    const m = modules.find(x => 'wallpaper/' + x.name === f);
    if (m) out.set(m.name, new Set(m.text.split('\n').map((_, i) => i + 1)));
  }
  return out;
}

// ---------- Running the tests ----------
const running = new Set();
// Runs one test file in a process of its own: { ok, noticed, seconds }. noticed: a test failed for a
// reason other than its patch no longer fitting, or the file ran past limit seconds
function runFile(file, env, limit = Infinity, args = []) {
  return new Promise(resolve => {
    const t0 = performance.now(), all = { ...process.env, ...env };
    delete all.NODE_TEST_CONTEXT;   // Set when this runs inside a test: the reporter would be left out
    const p = spawn(process.execPath, [...args, '--test-reporter=' + HOOKS, '--test-reporter-destination=stdout', file], { cwd: REPO, env: all });
    running.add(p);
    let out = '', err = '', noticed = false, failed = false;
    const stop = () => { noticed = true; p.kill('SIGKILL'); };
    const timer = limit < Infinity ? setTimeout(stop, limit * 1000) : null;
    p.stdout.setEncoding('utf8').on('data', d => {
      const lines = (out += d).split('\n');
      out = lines.pop();
      for (const l of lines) {
        if (!l.startsWith(FAIL)) continue;
        failed = true;
        if (!ANCHOR.test(l) && !args.length) stop();
      }
    });
    p.stderr.setEncoding('utf8').on('data', d => { err += d; });
    p.on('error', e => { err += e.message; });
    p.on('close', code => {
      clearTimeout(timer);
      running.delete(p);
      // Failed outside any test, as while the file loads
      if (code !== 0 && !failed && !ANCHOR.test(err)) noticed = true;
      resolve({ ok: code === 0, noticed, seconds: (performance.now() - t0) / 1000 });
    });
  });
}
async function pool(jobs, list, work) {
  const queue = [...list];
  await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await work(queue.shift()); }));
}

const read = f => fs.readFileSync(path.join(REPO, f), 'utf8');
const sha = data => createHash('sha256').update(data).digest('hex');
// One hash of every file a test may read, but for the test files: tracked, or new and not ignored. The
// accepted list is left out too: no test reads it, and an entry added after a run would cost a full one.
// One that is deleted, or a folder (a repository inside this one), is left out
function sharedHash(tests) {
  const files = new Set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean));
  for (const f of [...tests, 'scripts/mutate-accepted.json']) files.delete(f);
  const there = [...files].sort().filter(f => fs.statSync(path.join(REPO, f), { throwIfNoEntry: false })?.isFile());
  return sha(JSON.stringify([process.version, ...there.map(f => [f, sha(fs.readFileSync(path.join(REPO, f)))])]));
}
// What each test file executes: file -> { seconds, ran } with ran as mutate-hooks.mjs writes it, or
// { failed: true } for one that fails as it is. A test file comes from the cache while neither it nor the
// files the tests share have changed
async function coverage(jobs) {
  const files = testFiles(REPO);
  const base = sharedHash(files), keyOf = f => sha(base + read(f));
  let old = {};
  try { old = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { /* none yet */ }
  const map = {}, todo = [];
  for (const f of files) { const key = keyOf(f); if (old[f]?.key === key) map[f] = old[f]; else todo.push([f, key]); }
  if (!todo.length) return map;
  console.log('coverage: running ' + todo.length + ' of ' + files.length + ' test files');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mutate-'));
  // As the process ends, however it does: an interrupt calls process.exit(), which skips a finally (#1174). The tests
  // still running are killed first, and Windows may hold a file of theirs for a moment
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  await pool(jobs, todo, async ([f, key]) => {
    const to = path.join(dir, key);
    const r = await runFile(f, { MUTATE_COVER: to }, Infinity, ['--import', HOOKS]);
    map[f] = r.ok && fs.existsSync(to) ? { key, seconds: r.seconds, ran: JSON.parse(fs.readFileSync(to, 'utf8')) } : { failed: true };
  });
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, JSON.stringify(Object.fromEntries(Object.entries(map).filter(([, v]) => !v.failed))));
  return map;
}

// The test files that can notice a change at a place of source, the quickest first; none when no test
// executes it. readers: files that check source as text, which coverage does not show
export function filesFor(at, map, readers = []) {
  const hit = Object.keys(map).filter(f => map[f].ran?.some(([a, b]) => a <= at && at < b));
  if (!hit.length) return [];
  return [...new Set([...hit, ...readers.filter(f => map[f]?.ran)])].sort((a, b) => map[a].seconds - map[b].seconds);
}
// Where a place in a module's file is in source, which has no import and export lines
function sourceAt(m) {
  const { name, text, body } = modules.find(x => x.name === m.file);
  return source.indexOf(body.replace(/\n+$/, '\n')) + stripModule(name, text.slice(0, m.at)).length;
}

// ---------- The command ----------
// What --report adds to its file: the count, the lines main() printed for what the tests let through, and
// the test files left out
function markdown(count, through, failing) {
  const out = ['## Mutation run', '', count, ''];
  if (through.length) {
    out.push('Each of these needs a test, or an entry with its reason in `scripts/mutate-accepted.json`. ' +
      'One again: `node scripts/mutate.mjs --id <id>`', '', '~~~text', ...through, '~~~', '');
  }
  if (failing.length) out.push('Left out, since they fail with no mutant: ' + failing.join(' '), '');
  return out.join('\n');
}
export function parseArgs(argv) {
  const opt = { changed: false, file: '', lines: null, sample: 0, seed: 1, id: '', list: false, jobs: 3, report: '' };
  const whole = (a, v) => { if (!/^[1-9]\d*$/.test(v)) throw new Error(a + ' takes a whole number from 1, not ' + JSON.stringify(v)); return +v; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--list' || a === '--changed') { opt[a.slice(2)] = true; continue; }
    if (!['--file', '--lines', '--sample', '--seed', '--id', '--jobs', '--report'].includes(a)) throw new Error('Unknown argument: ' + a);
    const v = argv[++i];
    if (v === undefined || v.startsWith('--')) throw new Error(a + ' needs a value');
    if (a === '--file') opt.file = v.replace(/^wallpaper[\\/]/, '');
    else if (a === '--id' || a === '--report') opt[a.slice(2)] = v;
    else if (a === '--lines') {
      const m = /^([1-9]\d*)(?:-(\d+))?$/.exec(v);
      if (!m || +(m[2] ?? m[1]) < +m[1]) throw new Error('--lines takes a line or a range such as 20-60, not ' + JSON.stringify(v));
      opt.lines = [+m[1], +(m[2] ?? m[1])];
    } else opt[a.slice(2)] = whole(a, v);
  }
  if (opt.lines && !opt.file) throw new Error('--lines needs --file');
  if (!opt.changed && !opt.file && !opt.sample && !opt.id) throw new Error('say which mutants: --changed, --file, --sample or --id (all of them would take days)');
  return opt;
}

async function main() {
  const opt = parseArgs(process.argv.slice(2)), t0 = performance.now();
  if (opt.file && !modules.some(m => m.name === opt.file)) throw new Error('no module ' + JSON.stringify(opt.file) + ' in wallpaper/');
  const all = modules.flatMap(m => mutants(m.name, m.text));
  const { left, stale, unclear } = applyAccepted(all, JSON.parse(read('scripts/mutate-accepted.json')));
  for (const e of stale) console.log('accepted, but gone: ' + e.file + ': ' + e.line + '  [' + e.change + ']; take the entry out of scripts/mutate-accepted.json');
  for (const { entry: e, ids } of unclear) console.log('accepted, but unclear: ' + e.file + ': ' + e.line + '  [' + e.change + '] fits ' + ids.join(' ') + '; say which with "nth"');
  const lines = opt.changed ? changedLines() : null;
  const wanted = m => (!opt.id || m.id === opt.id) && (!opt.file || m.file === opt.file) &&
    (!opt.lines || (m.line >= opt.lines[0] && m.line <= opt.lines[1])) && (!lines || !!lines.get(m.file)?.has(m.line));
  // --id runs an accepted mutant too
  let list = (opt.id ? all : left).filter(wanted);
  const accepted = all.filter(wanted).length - list.length;
  if (opt.id && !list.length) throw new Error('no mutant ' + JSON.stringify(opt.id) + '; --list prints them');
  if (opt.sample) list = sample(list, opt.sample, opt.seed);
  const show = m => m.id + '  [' + change(m) + ']  ' + m.code;
  if (opt.list) { for (const m of list) console.log(show(m)); return 0; }
  if (!list.length && !opt.report) { console.log('no mutants there' + (accepted ? ' but ' + accepted + ' accepted' : '')); return 0; }

  const map = await coverage(opt.jobs);
  const mapped = performance.now();
  const files = Object.keys(map), failing = files.filter(f => map[f].failed);
  // This runner's own tests say nothing about the wallpaper
  const readers = files.filter(f => f !== 'tests/mutate.test.mjs' && /import \{[^}]*\b(source|modules)\b[^}]*\} from '\.\/load-main\.mjs'/.test(read(f)));
  const blind = files.filter(f => map[f].ran && !map[f].ran.length && !readers.includes(f));
  if (failing.length) console.log('left out, since they fail with no mutant: ' + failing.join(' '));
  let noticed = 0, survived = 0, unrun = 0;
  const through = [], letThrough = line => { through.push(line); console.log(line); };
  const work = list.map(m => ({ m, tests: filesFor(sourceAt(m), map, readers) }));
  for (const { m, tests } of work) if (!tests.length) { unrun++; letThrough('no test runs   ' + show(m)); }
  await pool(opt.jobs, work.filter(w => w.tests.length), async ({ m, tests }) => {
    const env = { STICKMAN_MUTANT: JSON.stringify({ file: m.file, at: m.at, old: m.old, new: m.new }) };
    let unfit = 0;
    for (const f of tests) {
      const r = await runFile(f, env, 20 + 5 * map[f].seconds);
      if (r.noticed) { noticed++; if (opt.id) console.log('noticed by ' + f + '   ' + show(m)); return; }
      if (!r.ok) unfit++;
    }
    survived++;
    letThrough('survived       ' + show(m) + '  (' + tests.length + ' test files' + (unfit ? ', ' + unfit + ' of them could not patch the changed text' : '') + ')');
  });
  const count = list.length + ' mutants' + (opt.sample ? ' (--sample ' + opt.sample + ' --seed ' + opt.seed + ')' : '') + ': ' + noticed + ' noticed, ' + survived + ' survived, ' +
    unrun + ' where no test runs' + (accepted ? '; ' + accepted + ' more accepted' : '') +
    '; coverage ' + ((mapped - t0) / 1000).toFixed(0) + ' s, mutants ' + ((performance.now() - mapped) / 1000).toFixed(0) + ' s';
  console.log(count);
  if (survived + unrun && blind.length) {
    console.log('Not seen here: a check of the files in wallpaper/ as they are on disk, or of a script\'s copy of them. ' + blind.length +
      ' test files run no module through the loader, so no mutant reaches them: ' + blind.map(f => path.basename(f, '.test.mjs')).join(' '));
  }
  if (opt.report) {
    fs.appendFileSync(opt.report, markdown(count, through, failing));
    if (!(noticed + survived)) throw new Error('no mutant could be tested');
    return 0;
  }
  return survived + unrun ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.on('exit', () => { for (const p of running) p.kill('SIGKILL'); });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130));
  let code;
  try {
    code = await main();
  } catch (err) {
    console.error(err.message);
    code = 2;
  }
  process.exit(code);
}
