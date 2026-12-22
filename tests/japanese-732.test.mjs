// Japanese is the fourth language of the settings panel and of the README (issue #732): the
// panel's ja-jp table has every token in Japanese, README.ja.md exists, every README links to
// the other three from its language line, and the READMEs and AGENTS.md name Japanese.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const flat = s => s.replace(/\s*\n\s*/g, ' ');
const localization = JSON.parse(read('wallpaper/project.json')).general.localization;
const NAMES = { 'README.md': 'English', 'README.zh-TW.md': '繁體中文', 'README.zh-CN.md': '简体中文', 'README.ja.md': '日本語' };

test('the panel has a ja-jp table with every en-us token, each in Japanese', () => {
  assert.ok(localization['ja-jp'], 'no ja-jp under general.localization');
  assert.deepEqual(Object.keys(localization['ja-jp']).sort(), Object.keys(localization['en-us']).sort());
  for (const [t, s] of Object.entries(localization['ja-jp'])) {
    assert.ok(typeof s === 'string' && s.trim(), 'ja-jp has an empty ' + t);
    assert.match(s, /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u, 'ja-jp ' + t + ' has no Japanese: ' + s);
  }
});

test('README.ja.md exists, and each README names every language, linking all but its own', () => {
  assert.ok(existsSync(new URL('../README.ja.md', import.meta.url)), 'no README.ja.md');
  for (const f of Object.keys(NAMES)) {
    const line = read(f).split('\n').find(l => Object.values(NAMES).every(n => l.includes(n)));
    assert.ok(line, f + ' has no language line naming all four languages');
    for (const [g, name] of Object.entries(NAMES)) {
      if (g === f) assert.ok(!line.includes('](' + g + ')'), f + ' links to itself');
      else assert.ok(line.includes('[' + name + '](' + g + ')'), f + ' does not link to ' + g + ' as ' + name);
    }
  }
});

test('each README says the panel has Japanese, and AGENTS.md names ja-jp and README.ja.md', () => {
  const says = {
    'README.md': /The settings panel is available in English, Traditional Chinese, Simplified Chinese and Japanese\./,
    'README.zh-TW.md': /設定面板有英文、繁體中文、簡體中文和日文。/,
    'README.zh-CN.md': /设置面板有英文、繁体中文、简体中文和日文。/,
    'README.ja.md': /設定パネルは英語、繁体字中国語、簡体字中国語、日本語に対応しています。/,
  };
  for (const [f, re] of Object.entries(says)) assert.match(flat(read(f)), re, f);
  const agents = flat(read('AGENTS.md'));
  assert.match(agents, /`en-us`, `zh-cht`, `zh-chs`, `ja-jp`/);
  assert.match(agents, /`README\.ja\.md`/);
  assert.match(agents, /all four READMEs/);
});
