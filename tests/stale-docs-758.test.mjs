// Docs left behind by #620 and #732 (issue #758): the feature request form names every language
// the settings panel has, and the sound spec names the file that holds the sound code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const flat = s => s.replace(/\s*\n\s*/g, ' ');

test('the feature request form names every language of the settings panel (#758)', () => {
  const NAMES = { 'en-us': 'English', 'zh-cht': 'Traditional Chinese', 'zh-chs': 'Simplified Chinese', 'ja-jp': 'Japanese' };
  const form = flat(read('.github/ISSUE_TEMPLATE/feature_request.yml'));
  for (const lang of Object.keys(JSON.parse(read('wallpaper/project.json')).general.localization)) {
    assert.ok(NAMES[lang], 'the panel has ' + lang + ': add its name here and to the form');
    assert.ok(form.includes(NAMES[lang]), 'the form does not name ' + NAMES[lang]);
  }
});

test('the file the sound spec and its plan name holds SFX (#758)', () => {
  const spec = flat(read('docs/superpowers/specs/2026-11-24-sound-effects-design.md'));
  const plan = flat(read('docs/superpowers/plans/2026-11-24-sound-effects.md').replace(/^> ?/gm, ''));
  const named = {
    'the spec, on the Sound section': /Sound -+` section in `([\w-]+\.js)`/.exec(spec),
    'the spec, on SFX': /`SFX` in `([\w-]+\.js)`/.exec(spec),
    "the plan's header": /`wallpaper\/([\w-]+\.js)` is what holds/.exec(plan),
  };
  for (const [where, m] of Object.entries(named)) {
    assert.ok(m, where + ' names no file');
    assert.ok(/^const SFX = \{/m.test(read('wallpaper/' + m[1])), where + ' names ' + m[1]);
  }
});
