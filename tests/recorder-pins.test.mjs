// Pins the parts of the two recorders that run in the browser or call ffmpeg, which no other
// test reaches (#549): the click watcher's count, the music feed, the settings a picture is
// recorded with, its start frame, the tiles of a grid, the scan's length and GIF looping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './load-main.mjs';
import { FPS, SECS, gifArgs, scanScript } from '../scripts/record-demo.mjs';
import { pointerEvents, watchClip, musicHook, initScript, setUpPage, tilePictures, startFrameAt, parseArgs, runCheck } from '../scripts/record-settings.mjs';
import { SHOTS } from '../scripts/settings-shots.mjs';

const shot = n => SHOTS.find(s => s.name === n);

test('the clip watcher counts a fighter the click launches, not one a later step launches (#549)', () => {
  let real = 0;
  const proto = { launch() { real++; } };
  const hit = Object.assign(Object.create(proto), { alive: true, state: 'idle', move: null, held: null });
  const other = Object.assign(Object.create(proto), { alive: true, state: 'idle', move: null, held: null });
  const clicks = [];
  const win = {
    __stickmanBrawl: { items: [], fx: [] },
    __fighters: () => [hit, other],
    PointerEvent: class { constructor(type, init) { Object.assign(this, init, { type }); } },
    dispatchEvent(e) { clicks.push(e); if (e.clientX === 5 && e.clientY === 7) hit.launch(1, 2); },
    __step() { other.launch(); hit.launch(); },
  };
  const seen = watchClip([3, [[1, [['pointerdown', 5, 7]]]]], win);
  assert.equal(seen.launched, 1);
  assert.equal(clicks.length, 1);
  assert.equal(clicks[0].type, 'pointerdown');
  assert.equal(real, 7, 'every launch still runs: one from the click, two in each of three steps');
  assert.ok(!Object.hasOwn(hit, 'launch') && !Object.hasOwn(other, 'launch'), 'the counting launch is removed after the click');
});

test('the music hook hands main.js\'s audio listener to the recorder (#549)', () => {
  const win = {};
  new Function('window', musicHook)(win);
  assert.equal(typeof win.wallpaperRegisterAudioListener, 'function');
  loadMain({ window: { wallpaperRegisterAudioListener: win.wallpaperRegisterAudioListener } });
  assert.equal(typeof win.__music, 'function', 'main.js registered no audio listener through the hook');
  // The music shot is the one that gets the hook
  assert.ok(initScript(shot('music')).includes(musicHook));
  assert.ok(!initScript(shot('teams')).includes(musicHook));
});

test('a shot with an hour stops the clock at that hour, before main.js (#549)', () => {
  const win = {};
  new Function('window', initScript({ hour: 6 }))(win);
  assert.equal(new win.Date().getHours(), 6);
  assert.equal(initScript({}), '');
});

test('the page is set up with the shot\'s settings, and each step feeds the music first (#549)', () => {
  const got = [], order = [];
  const win = {
    wallpaperPropertyListener: { applyUserProperties: p => got.push(p) },
    __musicFrame: f => 'levels ' + f,
    __music: l => order.push(l),
    __advance: ms => order.push(ms),
  };
  const props = { showscore: { value: true } };
  setUpPage([props, true, 20], win);
  assert.deepEqual(got, [props]);
  win.__step(); win.__step();
  assert.deepEqual(order, ['levels 0', 50, 'levels 1', 50]);
  assert.equal(win.__frame, 2);
  const quiet = { ...win, wallpaperPropertyListener: { applyUserProperties() {} } };
  order.length = 0;
  setUpPage([{}, false, 20], quiet);
  quiet.__step();
  assert.deepEqual(order, [50]);
});

test('each tile of a grid has its own fields over the shot\'s (#549)', () => {
  const day = tilePictures(shot('day-and-night'));
  assert.deepEqual(day.map(p => p.hour), [6, 12, 18, 23]);
  for (const p of day) assert.equal(p.props.backgroundtheme.value, 'daynight');
  const colors = tilePictures(shot('colors'));
  assert.deepEqual(colors.map(p => p.props.linecolor.value), ['0.1 0.1 0.12', '1 0.85 0.3']);
  for (const p of colors) assert.equal(p.props.colorful.value, false);
  assert.deepEqual(tilePictures(shot('figure-size')).map(p => p.props.figurescale.value), [50, 200]);
  assert.deepEqual(tilePictures(shot('backgrounds')).map(p => [p.props.backgroundtheme.value, p.hour]),
    [['dojo', 21], ['rooftop', 21], ['comic', 21], ['daynight', 21]]);
  assert.deepEqual(tilePictures(shot('teams')), [{ ...shot('teams'), props: {} }]);
});

test('a picture starts at its skip, or lead seconds before its event (#549)', () => {
  assert.equal(startFrameAt(shot('show-score'), null), 75 * FPS);
  assert.equal(startFrameAt({ skip: 2.5 }, null), 50);
  assert.equal(startFrameAt({}, null), 0);
  assert.equal(startFrameAt(shot('slow-motion'), 200), 200 - FPS);
  assert.equal(startFrameAt({ item: 0.3 }, 100), 94);
  assert.equal(startFrameAt({ ko: 5 }, 30), 0);
});

test('a scan counts the moves over the whole recording (#549)', () => {
  let n = 0;
  const window = { __advance: ms => { assert.equal(ms, 1000 / FPS); n++; }, __fighters: () => [] };
  new Function('window', 'return ' + scanScript())(window);
  assert.equal(n, FPS * SECS);
});

test('the GIFs loop for ever (#549)', () => {
  const args = gifArgs('dir', '480:270', 'out.gif');
  assert.equal(args[args.indexOf('-loop') + 1], '0');
  assert.equal(args.at(-1), 'out.gif');
  assert.ok(args.includes('-framerate') && args[args.indexOf('-framerate') + 1] === String(FPS));
  assert.match(args[args.indexOf('-vf') + 1], /^scale=480:270:/);
});

test('--check skips a clip with no shows and refuses a still (#549)', async () => {
  const lines = [], checked = [];
  const check = async s => { checked.push(s.name); return { seen: {}, missing: [] }; };
  const failed = await runCheck(parseArgs(['--check', 'ladder', 'items']).shots, check, l => lines.push(l));
  assert.equal(failed, 0);
  assert.deepEqual(checked, ['items']);
  assert.deepEqual(lines, ['skip ladder: no shows', 'ok   items']);
  assert.throws(() => parseArgs(['--check', 'teams']), /teams is a still/);
  assert.equal(parseArgs(['--check']).shots.length, SHOTS.filter(s => s.secs).length);
  assert.equal(parseArgs(['teams']).shots[0].name, 'teams');
  const bad = await runCheck([shot('items')], async () => ({ seen: { x: 1 }, missing: ['no boomerang drops'] }), l => lines.push(l));
  assert.equal(bad, 1);
  assert.match(lines.at(-1), /^FAIL items: no boomerang drops/);
});

test("a drag presses at its first point, moves every frame between, and releases at its last (#1063)", () => {
  assert.deepEqual(pointerEvents({ clicks: [[0.1, 1, 2]], drag: [[0.1, 0, 0], [0.2, 30, 60], [0.25, 30, 0]] }), [
    [2, [['pointerdown', 1, 2], ['pointerdown', 0, 0]]], [3, [['pointermove', 15, 30]]], [4, [['pointermove', 30, 60]]], [5, [['pointermove', 30, 0], ['pointerup', 30, 0]]],
  ]);
  assert.deepEqual(pointerEvents({}), []);
});
