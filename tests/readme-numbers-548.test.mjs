// The numbers the four READMEs give agree with the panel (project.json) and with the code
// (main.js), so a changed range or tuning value cannot leave a README wrong with every test
// green (issue #548), nor a number given in words (issue #599). Each README states each number
// once in the pattern below; the quoted setting names are checked by
// tests/docs-match-code-547.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMain, source as code } from './load-main.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const flat = s => s.replace(/\s*\n\s*/g, ' ');
const README = { en: flat(read('README.md')), tw: flat(read('README.zh-TW.md')), cn: flat(read('README.zh-CN.md')), ja: flat(read('README.ja.md')) };
const props = JSON.parse(read('wallpaper/project.json')).general.properties;
const main = code;   // Every module, as the tests' loader runs them (#620)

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
    en: /number of fighters \((\d+) to (\d+)\)/, tw: /人數（(\d+) 到 (\d+) 人）/, cn: /人数（(\d+) 到 (\d+) 人）/, ja: /人数（(\d+)〜(\d+)人）/ });
  agree('the figure size', range('figurescale'), {
    en: /figure size \((\d+)% to (\d+)%\)/, tw: /火柴人大小 ?（(\d+)% 到 (\d+)%）/, cn: /火柴人大小 ?（(\d+)% 到 (\d+)%）/,
    ja: /棒人間の大きさ（(\d+)%〜(\d+)%）/ });
  agree('the count query range', range('fightercount'), {
    en: /`count` \((\d+) to (\d+)\)/, tw: /`count`（(\d+) 到 (\d+)）/, cn: /`count`（(\d+) 到 (\d+)）/, ja: /`count`（(\d+)〜(\d+)）/ });
  // The query's speed is a factor, the panel's a percentage: 1 is 100%
  agree('the speed query range', range('gamespeed').map(v => v / 100).concat(100), {
    en: /`speed` \(([\d.]+) to ([\d.]+), where 1 is (\d+)%\)/,
    tw: /`speed`（([\d.]+) 到 ([\d.]+)，1 代表 ?(\d+)%）/, cn: /`speed`（([\d.]+) 到 ([\d.]+)，1 代表 ?(\d+)%）/,
    ja: /`speed`（([\d.]+)〜([\d.]+)、1 が (\d+)%）/ });
  agree('the volume query range', range('soundvolume'), {
    en: /`volume` \((\d+) to (\d+)\)/, tw: /`volume`（(\d+) 到 (\d+)）/, cn: /`volume`（(\d+) 到 (\d+)）/, ja: /`volume`（(\d+)〜(\d+)）/ });
});

test('the READMEs give main.js\'s item timer and heart', () => {
  const timer = source(/itemTimer = rand\((\d+), (\d+)\)/, 'the item timer');
  agree('how often an item drops', timer, {
    en: /every (\d+) to (\d+) seconds/, tw: /每 (\d+) 到 (\d+) 秒/, cn: /每 (\d+) 到 (\d+) 秒/, ja: /(\d+)〜(\d+) 秒ごと/ });
  agree('what a heart restores', source(/HEART_HP = (\d+)/, 'HEART_HP'), {
    en: /heart restores (\d+)% health/, tw: /愛心回復 (\d+)%/, cn: /爱心恢复 (\d+)%/, ja: /ハートは体力を (\d+)% 回復/ });
});

test('the READMEs give main.js\'s survival threshold and name length', () => {
  const [ratio] = source(/o\.alive && r >= ([\d.]+)\)/, 'the survival threshold');
  agree('the survival threshold', [Math.round(ratio * 100)], {
    en: /unless it is below (\d+)%/, tw: /低於 (\d+)%/, cn: /低于 (\d+)%/, ja: /(\d+)% 未満/ });
  agree('how long a name can be', source(/graphemes\(t\.trim\(\)\)\.slice\(0, (\d+)\)/, 'the name length'), {
    en: /cut to (\d+) characters/, tw: /最多 (\d+) 個字元/, cn: /最多 (\d+) 个字符/, ja: /最大 (\d+) 文字/ });
});

test('the READMEs give main.js\'s half a second between two click blasts', () => {
  assert.deepEqual(source(/BLAST_COOL = ([\d.]+)/, 'BLAST_COOL'), [0.5], 'the READMEs say half a second');
  assert.match(README.en, /clicks within half a second of one are ignored/);
  assert.match(README.tw, /點擊後半秒內的點擊會被忽略/);
  assert.match(README.cn, /点击后半秒内的点击会被忽略/);
  assert.match(README.ja, /クリックから 0\.5 秒以内の次のクリックは無視されます/);
});

// A number the READMEs give in words, as the number it stands for (issue #599)
const WORD = { two: 2, three: 3, double: 2, quarter: 0.25, half: 0.5, '兩': 2, '两': 2, '三': 3, '兩倍': 2, '两倍': 2, '四分之一': 0.25, '一半': 0.5,
  '二': 2, '二倍': 2, '四分の一': 0.25, '半分': 0.5 };
function agreeWords(fact, want, patterns) {
  for (const [lang, re] of Object.entries(patterns)) {
    const m = README[lang].match(re);
    assert.ok(m, lang + ' README does not state ' + fact + ' as ' + re);
    assert.ok(m[1] in WORD, lang + ' README: ' + fact + ' is given as "' + m[1] + '", a word this test does not know');
    assert.equal(WORD[m[1]], want, lang + ' README: ' + fact);
  }
}

test('the READMEs give main.js\'s staff strikes and item limit in words', () => {
  agreeWords('how many strikes a staff lasts', source(/STAFF_USES = (\d+)/, 'STAFF_USES')[0], {
    en: /holder's next (\S+) strikes/, tw: /接下來(\S)次/, cn: /接下来(\S)次/, ja: /次の(\S)回の攻撃/ });
  agreeWords('how many items can be down at once', source(/\.length < (\d+)\) spawnItem/, 'the item limit')[0], {
    en: /at most (\S+) at a time/, tw: /同時最多(\S)個/, cn: /同时最多(\S)个/, ja: /同時に最大(\S)個/ });
});

test('the READMEs give the king\'s health with two fighters and with many, in words (#967)', () => {
  const king = count => {
    const { game } = loadMain({ search: '?mode=ffa&count=' + count, look: false, properties: { roundrules: { value: 'king' } } });
    return game.fighters.find(f => f.king).maxHp / game.fighters.find(f => !f.king).maxHp;
  };
  assert.equal(king(2), 0.75, 'the READMEs say three quarters');
  for (const count of [4, 6, 8, 16]) assert.equal(Math.round(king(count)), 3, 'the READMEs say about three times: ' + king(count));
  assert.match(README.en, /three quarters of the usual with two, about three times it with many/);
  assert.match(README.tw, /兩人時是平常的四分之三，人多時約為三倍/);
  assert.match(README.cn, /两人时是平常的四分之三，人多时约为三倍/);
  assert.match(README.ja, /二人なら通常の四分の三、大人数なら約三倍/);
});

test('the READMEs give main.js\'s slow-motion speed and the score\'s length in words', () => {
  const [cut] = source(/return 1 - ([\d.]+) \* k;/, 'the slow-motion rate');
  agreeWords('the slow-motion speed', 1 - cut, {
    en: /slows the fight to a (\S+) speed/, tw: /慢到(\S+?)速度/, cn: /慢到(\S+?)速度/, ja: /試合を([^\s、。]+?)の速度まで遅く/ });
  agreeWords('how many fighters the score shows', source(/\.slice\(0, (\d+)\);\s*for \(const o of top\)/, 'the score length')[0], {
    en: /or the top (\S+) fighters/, tw: /大亂鬥時顯示前(\S)名/, cn: /大乱斗时显示前(\S)名/, ja: /バトルロイヤルでは上位(\S)人/ });
});

test('the READMEs give the number of ledges a 16:9 screen at 100% figure size has', () => {
  const { game } = loadMain({ width: 1920, height: 1080, properties: { platforms: { value: true }, figurescale: { value: 100 } } });
  agreeWords('the ledges on a 16:9 screen', game.platforms.length, {
    en: /16:9 screen at 100% figure size has (\S+?),/, tw: /大小 100% 時有(\S)塊/, cn: /大小 100% 时有(\S)块/, ja: /16:9 の画面で大きさ 100% なら(\S)枚/ });
});

// The replay plays game time at a fixed rate, whatever the Speed setting, so at 25% Speed it is
// faster than the fight it replays: the READMEs say so in those words (issue #680)
test('the READMEs give replay.js\'s replay length and rate, at any Speed', () => {
  const [steps] = source(/REPLAY_STEPS = (\d+)/, 'REPLAY_STEPS');
  const [rate] = source(/REPLAY_RATE = ([\d.]+)/, 'REPLAY_RATE');
  const [step] = source(/const STEP = 1 \/ (\d+);/, 'STEP').map(n => 1 / n);
  assert.equal(steps * step, 2.5, 'the READMEs say two and a half seconds');
  agreeWords('the replay rate', rate, {
    en: /at (\S+) the normal game speed/, tw: /以正常遊戲速度的(\S+?)重播/, cn: /以正常游戏速度的(\S+?)回放/, ja: /通常のゲーム速度の([^\s、。]+?)で/ });
  agree('how long the replay takes', [Math.round(steps * step / rate)], {
    en: /taking about (\d+) seconds whatever the "Speed \(%\)" setting/,
    tw: /約 (\d+) 秒，不論「速度 \(%\)」設多少/, cn: /约 (\d+) 秒，不论“速度 \(%\)”设多少/,
    ja: /「速度 \(%\)」の設定にかかわらず約 (\d+) 秒/ });
  assert.match(README.en, /the last two and a half seconds of game time/);
  assert.match(README.tw, /最後兩秒半的遊戲時間/);
  assert.match(README.cn, /最后两秒半的游戏时间/);
  assert.match(README.ja, /ゲーム時間で最後の 2\.5 秒/);
});
