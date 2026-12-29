// The settings panel lists related settings together, and a setting another one's condition
// names comes directly before the settings it controls (issue #729): Background color came
// before the Background that shows it, and Moving platforms three rows below Floating
// platforms. Only the order changed; the keys stay, so saved settings survive an update.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const props = JSON.parse(readFileSync(new URL('../wallpaper/project.json', import.meta.url), 'utf8')).general.properties;
const byOrder = Object.keys(props).sort((a, b) => props[a].order - props[b].order);

// The panel's groups, top to bottom (#729): Fight, Arena, Look, On screen, Sound and input, Moves.
// Unique color sits under Mode, whose free-for-all it needs.
const PANEL = [
  'fightercount', 'gamemode', 'colorful', 'roundrules', 'gamespeed', 'figurescale', 'signaturestyles',
  'platforms', 'movingplatforms', 'props', 'items', 'weather',
  'backgroundtheme', 'backgroundcolor', 'picturefile', 'picturebrightness', 'linecolor', 'fighternames', 'headgear',
  'showhealth', 'showscore', 'slowmofinish', 'knockoutreplay', 'reducemotion',
  'soundeffects', 'soundvolume', 'audioreactive', 'audiostrength', 'clickblast', 'dragthrow',
  'styleboxing', 'stylemuaythai', 'styletaekwondo', 'stylejudo', 'stylewrestling',
  'stylesumo', 'stylecapoeira', 'stylesuper', 'stylemagic', 'styleninjutsu',
];

test('the panel lists the settings in their groups, numbered 1 to the last with none twice (#729)', () => {
  assert.deepEqual(byOrder, PANEL);
  assert.deepEqual(byOrder.map(k => props[k].order), PANEL.map((_, i) => i + 1));
});

test('a setting a condition names comes directly before the settings it controls (#729)', () => {
  const controls = new Map();
  for (const [k, p] of Object.entries(props)) {
    if (!p.condition) continue;
    const named = [...p.condition.matchAll(/(\w+)\.value/g)].map(m => m[1]);
    assert.equal(named.length, 1, k + ': a condition names one setting');
    assert.ok(props[named[0]], k + ' names ' + named[0] + ', which is no setting');
    controls.set(k, named[0]);
  }
  assert.ok(controls.size >= 5);
  for (const [k, by] of controls) {
    const at = byOrder.indexOf(k), from = byOrder.indexOf(by);
    assert.ok(from < at, k + ' comes before ' + by + ', which shows it');
    for (const between of byOrder.slice(from + 1, at)) {
      assert.equal(controls.get(between), by, between + ' sits between ' + by + ' and ' + k + ', which it shows');
    }
  }
});
