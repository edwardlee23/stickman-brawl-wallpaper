import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const project = JSON.parse(readFileSync(new URL('../wallpaper/project.json', import.meta.url), 'utf8'));

test('the Workshop description links to the source on GitHub', () => {
  assert.match(project.description, /https:\/\/github\.com\/edwardlee23\/stickman-brawl-wallpaper(\s|$)/);
});
