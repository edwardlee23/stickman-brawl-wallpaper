// The READMEs, the sound spec and AGENTS.md say what the code does (issue #547): music
// favors every special move, the names reach the win text only in free-for-all, the sound
// cap lets knockout and win sounds through, and AGENTS.md's check list and phase status hold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const flat = s => s.replace(/\s*\n\s*/g, ' ');
const READMES = { 'README.md': 'en', 'README.zh-TW.md': 'tw', 'README.zh-CN.md': 'cn', 'README.ja.md': 'ja' };
const section = (text, heading) => {
  assert.ok(text.includes(heading), 'no heading ' + heading);
  return text.slice(text.indexOf(heading)).split('\n### ')[0];
};
const MUSIC = { en: '### React to music', tw: '### 隨音樂律動', cn: '### 随音乐律动', ja: '### 音楽に反応' };
const NAMES = { en: '### Fighter names', tw: '### 角色名稱', cn: '### 角色名称', ja: '### キャラ名' };
const FAVORS = { en: /specials, magic and ninjutsu/, tw: /必殺技、魔法和忍術/, cn: /必杀技、魔法和忍术/, ja: /必殺技、魔法、忍術/ };
const FFA = { en: /free-for-all/, tw: /大亂鬥/, cn: /大乱斗/, ja: /バトルロイヤル/ };

// A setting name a README quotes ("…" in English, 「…」 and “…” in Chinese, 「…」 in
// Japanese) is the panel's label in that language, in full, and the four READMEs quote the
// same settings in the same order.
const LANG = { 'README.md': 'en-us', 'README.zh-TW.md': 'zh-cht', 'README.zh-CN.md': 'zh-chs', 'README.ja.md': 'ja-jp' };
const QUOTE = { 'en-us': /"([^"]+)"/g, 'zh-cht': /「([^」]+)」/g, 'zh-chs': /“([^”]+)”/g, 'ja-jp': /「([^」]+)」/g };
const localization = JSON.parse(read('wallpaper/project.json')).general.localization;
function quotedLabels(f) {
  const lang = LANG[f];
  const byLabel = new Map(Object.entries(localization[lang]).map(([k, v]) => [v, k]));
  const text = read(f).split('\n## ').find(s => s.startsWith('Settings') || s.startsWith('設定') || s.startsWith('设置'));
  assert.ok(text, f + ' has no settings section');
  return [...text.matchAll(QUOTE[lang])].map(m => {
    const label = flat(m[1]);
    assert.ok(byLabel.has(label), f + ' quotes ' + JSON.stringify(label) + ', which is no ' + lang + ' panel label');
    return byLabel.get(label);
  });
}

test('each README quotes settings by their full panel label, the same ones in the same order', () => {
  const [en, tw, cn, ja] = Object.keys(LANG).map(quotedLabels);
  assert.ok(en.length > 20);
  assert.deepEqual(tw, en, 'README.zh-TW.md quotes other settings than README.md');
  assert.deepEqual(cn, en, 'README.zh-CN.md quotes other settings than README.md');
  assert.deepEqual(ja, en, 'README.ja.md quotes other settings than README.md');
});

test('each README says music favors specials, magic and ninjutsu, not specials alone', () => {
  for (const [f, l] of Object.entries(READMES)) {
    const s = flat(section(read(f), MUSIC[l]));
    assert.match(s, FAVORS[l], f);
  }
});

test('each README says the names reach the win text in free-for-all only', () => {
  for (const [f, l] of Object.entries(READMES)) {
    const s = flat(section(read(f), NAMES[l]));
    const at = s.indexOf('ANN WINS!');
    assert.ok(at > 0, f);
    assert.match(s.slice(Math.max(0, at - 80), at), FFA[l], f + ' does not tie the win text to free-for-all');
  }
});

test('the sound spec says knockout and win sounds skip the gap and the cap', () => {
  const spec = flat(read('docs/superpowers/specs/2026-11-24-sound-effects-design.md'));
  const cap = spec.slice(spec.indexOf('At most 6 sounds')).split(' - ')[0];
  assert.match(cap, /knockout/i);
  assert.match(cap, /\bwin\b/i);
});

test('AGENTS.md names every kind of event the GIF check looks for, and the phase status holds', () => {
  const agents = flat(read('AGENTS.md'));
  const list = agents.slice(agents.indexOf('an event its `shows` field names'), agents.indexOf('does not happen'));
  for (const word of ['moves', 'knockout', 'flash', 'effect', 'item', 'launched']) assert.match(list, new RegExp(word), word);
  assert.doesNotMatch(agents, /for a first Workshop release/);
});
