// The numbers the three READMEs give agree with the panel (project.json) and with the code
// (main.js), so a changed range or tuning value cannot leave a README wrong with every test
// green (issue #548). Each README states each number once in the pattern below; the quoted
// setting names are checked by tests/docs-match-code-547.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const flat = s => s.replace(/\s*\n\s*/g, ' ');
const README = { en: flat(read('README.md')), tw: flat(read('README.zh-TW.md')), cn: flat(read('README.zh-CN.md')) };
const props = JSON.parse(read('wallpaper/project.json')).general.properties;
const main = read('wallpaper/main.js');

// One number from main.js, found by a pattern that names it
function source(re, what) {
  const m = main.match(re);
  assert.ok(m, 'main.js no longer has ' + what);
  return m.slice(1).map(Number);
}

// The numbers each README gives for one fact, one capture group per number
function stated(fact, patterns) {
  return Object.entries(patterns).map(([lang, re]) => {
    const m = README[lang].match(re);
    assert.ok(m, lang + ' README does not state ' + fact + ' as ' + re);
    return [lang, m.slice(1).map(Number)];
  });
}

function agree(fact, want, patterns) {
  for (const [lang, got] of stated(fact, patterns)) assert.deepEqual(got, want, lang + ' README: ' + fact);
}

const range = k => [props[k].min, props[k].max];

test('the READMEs give the panel\'s ranges for fighters, figure size, speed and volume', () => {
  agree('the number of fighters', range('fightercount'), {
    en: /number of fighters \((\d+) to (\d+)\)/, tw: /人數（(\d+) 到 (\d+) 人）/, cn: /人数（(\d+) 到 (\d+) 人）/ });
  agree('the figure size', range('figurescale'), {
    en: /figure size \((\d+)% to (\d+)%\)/, tw: /火柴人大小 ?（(\d+)% 到 (\d+)%）/, cn: /火柴人大小 ?（(\d+)% 到 (\d+)%）/ });
  agree('the count query range', range('fightercount'), {
    en: /`count` \((\d+) to (\d+)\)/, tw: /`count`（(\d+) 到 (\d+)）/, cn: /`count`（(\d+) 到 (\d+)）/ });
  // The query's speed is a factor, the panel's a percentage: 1 is 100%
  agree('the speed query range', range('gamespeed').map(v => v / 100).concat(100), {
    en: /`speed` \(([\d.]+) to ([\d.]+), where 1 is (\d+)%\)/,
    tw: /`speed`（([\d.]+) 到 ([\d.]+)，1 代表 ?(\d+)%）/, cn: /`speed`（([\d.]+) 到 ([\d.]+)，1 代表 ?(\d+)%）/ });
  agree('the volume query range', range('soundvolume'), {
    en: /`volume` \((\d+) to (\d+)\)/, tw: /`volume`（(\d+) 到 (\d+)）/, cn: /`volume`（(\d+) 到 (\d+)）/ });
});

test('the READMEs give main.js\'s item timer and heart', () => {
  const timer = source(/itemTimer = rand\((\d+), (\d+)\)/, 'the item timer');
  agree('how often an item drops', timer, {
    en: /every (\d+) to (\d+) seconds/, tw: /每 (\d+) 到 (\d+) 秒/, cn: /每 (\d+) 到 (\d+) 秒/ });
  agree('what a heart restores', source(/HEART_HP = (\d+)/, 'HEART_HP'), {
    en: /heart restores (\d+)% health/, tw: /愛心回復 (\d+)%/, cn: /爱心恢复 (\d+)%/ });
});

test('the READMEs give main.js\'s survival threshold and name length', () => {
  const [ratio] = source(/o\.alive && r >= ([\d.]+)\)/, 'the survival threshold');
  agree('the survival threshold', [Math.round(ratio * 100)], {
    en: /unless it is below (\d+)%/, tw: /低於 (\d+)%/, cn: /低于 (\d+)%/ });
  agree('how long a name can be', source(/graphemes\(t\.trim\(\)\)\.slice\(0, (\d+)\)/, 'the name length'), {
    en: /cut to (\d+) characters/, tw: /最多 (\d+) 個字元/, cn: /最多 (\d+) 个字符/ });
});

test('the READMEs give main.js\'s half a second between two click blasts', () => {
  assert.deepEqual(source(/BLAST_COOL = ([\d.]+)/, 'BLAST_COOL'), [0.5], 'the READMEs say half a second');
  assert.match(README.en, /clicks within half a second of one are ignored/);
  assert.match(README.tw, /點擊後半秒內的點擊會被忽略/);
  assert.match(README.cn, /点击后半秒内的点击会被忽略/);
});
