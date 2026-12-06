// Imports and exports a browser checks and the tests' loader does not (issue #667). The loader
// (load-main.mjs) runs the modules as one script, so a missing import or export passes every
// other test while a browser stops on it: the page stays blank, or throws on every frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findProblems, readModules, orderProblem, analyze, tokenize } from './module-scan.mjs';
import { modules, stripModule } from './load-main.mjs';

const texts = readModules();
// The modules with one text changed, from with to (which must be there once)
const change = (name, from, to) => {
  assert.equal(texts[name].split(from).length, 2, name + ' holds ' + JSON.stringify(from) + ' once');
  return { ...texts, [name]: texts[name].replace(from, () => to) };
};
const graph = new Map(Object.entries(texts).map(([n, src]) => [n, analyze(n, src).imports.map(i => i.from.slice(2))]));

test('every module imports what it uses from another, and each import is exported', () => {
  assert.deepEqual(findProblems(texts), []);
});

test('a name used without its import is found (cfg in ai.js)', () => {
  const problems = findProblems(change('ai.js', "import { cfg } from './config.js';\n", ''));
  assert.ok(problems.some(p => /^ai\.js:\d+: uses cfg from config\.js without importing it$/.test(p)), problems.join('\n'));
});

test('an import of a name the module does not export is found (paused from main.js)', () => {
  const problems = findProblems(change('main.js', 'export { STEP, paused, copyJoints, LERP_JUMP };', 'export { STEP, copyJoints, LERP_JUMP };'));
  assert.ok(problems.some(p => /: imports paused from main\.js, which does not export it$/.test(p)), problems.join('\n'));
});

test('an import of a name dropped from a multi-line export list is found (setShake from world.js)', () => {
  const at = texts['world.js'].lastIndexOf('export {');
  const list = texts['world.js'].slice(at);
  const m = list.match(/\bsetShake,\s*/);
  assert.ok(m, 'world.js exports setShake');
  const problems = findProblems({ ...texts, 'world.js': texts['world.js'].slice(0, at) + list.replace(m[0], '') });
  assert.ok(problems.some(p => /: imports setShake from world\.js, which does not export it$/.test(p)), problems.join('\n'));
});

test('an assignment to an imported binding is found', () => {
  const problems = findProblems(change('ai.js', 'export { pickTarget', 'function poke() { cfg = null; }\nexport { pickTarget'));
  assert.ok(problems.some(p => /^ai\.js:\d+: assigns to cfg, imported from config\.js/.test(p)), problems.join('\n'));
  const bumped = findProblems(change('ai.js', 'export { pickTarget', 'function poke() { fighters++; }\nexport { pickTarget'));
  assert.ok(bumped.some(p => /^ai\.js:\d+: assigns to fighters, imported from world\.js/.test(p)), bumped.join('\n'));
});

test('a top-level name two modules define is found, and a local name of the same name is not', () => {
  const problems = findProblems(change('ai.js', 'export { pickTarget', 'const cfg2 = 1, SEED = 2;\nexport { pickTarget'));
  assert.ok(problems.some(p => /^(ai\.js:\d+: defines SEED, which config\.js|config\.js:\d+: defines SEED, which ai\.js) defines too$/.test(p)), problems.join('\n'));
  // A parameter, a local const and a for's const named as another module's top-level name hide it
  const local = 'function poke(SEED) { const STEP = 1; for (const music of [1]) music + STEP + SEED; return [1].map(L => L); }\nexport { pickTarget';
  assert.deepEqual(findProblems(change('ai.js', 'export { pickTarget', local)), []);
});

test('an export of a name the module does not define is found', () => {
  const problems = findProblems(change('ai.js', 'export { pickTarget', 'export { nothingHere };\nexport { pickTarget'));
  assert.ok(problems.some(p => /^ai\.js:\d+: exports nothingHere, which it does not define$/.test(p)), problems.join('\n'));
});

test('the tokenizer skips strings, comments, templates and regular expressions', () => {
  const names = tokenize("const a = 'cfg' + \"cfg\" + /cfg/g.source; // cfg\n/* cfg */ const b = \x60cfg \x24{ c } cfg\x60;")
    .filter(t => t.type === 'name').map(t => t.value);
  assert.deepEqual(names, ['const', 'a', 'source', 'const', 'b', 'c']);
});

test('the modules run each after the ones it imports, but for an import back to one still loading', () => {
  const order = modules.map(m => m.name);
  assert.equal(order.at(-1), 'main.js');
  assert.equal(orderProblem(order, graph), null);
  // render.js and replay.js import main.js, which is still loading when they run
  assert.ok(graph.get('render.js').includes('main.js') || graph.get('replay.js').includes('main.js'));
  // music.js imports config.js; run first, it would find config.js not yet run
  const musicFirst = ['music.js', ...order.filter(n => n !== 'music.js')];
  assert.match(orderProblem(musicFirst, graph) ?? '', /^music\.js runs before config\.js, which it imports$/);
  assert.match(orderProblem(order.filter(n => n !== 'util.js'), graph) ?? '', /imports util\.js, which is not loaded$/);
});

test('the loader refuses "as" in an import or export list, which it cannot rename', () => {
  assert.throws(() => stripModule('x.js', "import { clamp as clip } from './util.js';\nclip(1, 0, 2);\n"), /"as"/);
  assert.throws(() => stripModule('x.js', 'const clamp = 1;\nexport { clamp as clip };\n'), /"as"/);
  assert.throws(() => stripModule('x.js', 'const a = 1, clamp = 2;\nexport {\n  a,\n  clamp as clip,\n};\n'), /"as"/);
  assert.equal(stripModule('x.js', "import { clamp } from './util.js';\nconst a = clamp;\nexport { a };\n"), 'const a = clamp;\n');
  assert.throws(() => analyze('x.js', "import { clamp as clip } from './util.js';\n"), /"as"/);
});
