// scripts/publish.mjs (issue #955): what it puts in the upload folder, what it refuses, and that the
// editor's copy changes only after an upload Steam took whole. Everything runs over temporary
// folders, with a script in SteamCMD's place and a server on this machine in Steam's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepare, upload } from '../scripts/publish.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/publish.mjs', import.meta.url));
const NOTE = 'New\n- A rule.\n';
const setting = (order, value) => ({ order, text: 'ui_a', type: 'slider', value });
const REPO_PROJECT = {
  file: 'index.html', title: 'Ours', tags: ['Cartoon'], workshopid: '42', added: 'by the repository',
  general: { supportsaudioprocessing: true, properties: { a: setting(1, 5), b: setting(2, 6) }, localization: { 'en-us': { ui_a: 'New' } } },
};
const SCHEME = { order: 0, text: 'ui_browse_properties_scheme_color', type: 'color', value: '0 0 0' };
const EDITOR_PROJECT = {
  file: 'index.html',
  general: { localization: { 'en-us': { ui_a: 'Old', ui_gone: 'Gone' } }, properties: { a: setting(1, 4), gone: setting(3, 1), schemecolor: SCHEME } },
  tags: ['Cartoon', 'Abstract'], title: 'Ours', version: 13, workshopid: '42',
};
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });
const read = (...at) => { const full = join(...at); return readFileSync(full, 'utf8'); };
const files = (dir) => Object.fromEntries(readdirSync(dir).sort().map((f) => [f, read(dir, f)]));
const json = (...at) => JSON.parse(read(...at));

// A repository with an origin, the editor's copy as the last upload left it, and no upload folder yet
function setUp(t) {
  const root = mkdtempSync(join(tmpdir(), 'publish-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, 'origin'), repo = join(root, 'repo'), editor = join(root, 'editor'), out = join(root, 'out');
  mkdirSync(join(origin, 'wallpaper'), { recursive: true });
  const write = (dir, all) => Object.entries(all).forEach(([f, text]) => writeFileSync(join(dir, f), text));
  write(join(origin, 'wallpaper'), { 'index.html': '<p>\n', 'main.js': 'new\n', 'added.js': 'added\n', 'project.json': JSON.stringify(REPO_PROJECT) });
  writeFileSync(join(origin, 'README.md'), 'not for the Workshop\n');
  git(origin, 'init', '-q', '-b', 'main');
  git(origin, 'add', '.');
  git(origin, 'commit', '-q', '-m', 'first');
  git(root, 'clone', '-q', origin, repo);
  mkdirSync(editor);
  write(editor, { 'index.html': '<p>\n', 'main.js': 'old\n', 'removed.js': 'removed\n', 'project.json': JSON.stringify(EDITOR_PROJECT) });
  return { root, origin, repo, editor, out };
}

// SteamCMD's stand-in: writes down its arguments, prints text and ends with code
function steamcmd(root, text = 'Committing update...\nSuccess.\n', code = 0) {
  const script = join(root, 'steamcmd-' + code + text.length + '.mjs');
  writeFileSync(script, `import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(join(root, 'args.json'))}, JSON.stringify(process.argv.slice(2)));
process.stdout.write(${JSON.stringify(text)});
process.exitCode = ${code};\n`);
  return [process.execPath, script];
}

// Steam's stand-in: answers each question about the item with the next size, the last one again and again
async function steam(t, ...sizes) {
  const asked = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    asked.push(new URLSearchParams(body).get('publishedfileids[0]'));
    const size = sizes.length > 1 ? sizes.shift() : sizes[0];
    res.end(JSON.stringify({ response: { publishedfiledetails: [{ result: 1, file_size: String(size) }] } }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { api: 'http://127.0.0.1:' + server.address().port + '/', asked };
}

const bytes = (dir) => Object.values(files(dir)).reduce((n, text) => n + Buffer.byteLength(text), 0);
const quiet = { log() {}, wait: 0 };

test('the folder holds wallpaper/ of origin/main, and the files that differ are named (#955)', (t) => {
  const s = setUp(t);
  // Pushed by someone else since this checkout last fetched
  writeFileSync(join(s.origin, 'wallpaper', 'main.js'), 'newer\n');
  git(s.origin, 'commit', '-qam', 'second');
  // A commit that is not on origin/main is not published
  writeFileSync(join(s.repo, 'wallpaper', 'main.js'), 'local\n');
  git(s.repo, 'commit', '-qam', 'local');
  // What an earlier prepare left
  mkdirSync(join(s.out, 'content'), { recursive: true });
  writeFileSync(join(s.out, 'content', 'stale.js'), 'stale');
  const r = prepare({ ...s, note: NOTE });
  const { 'project.json': _, ...rest } = files(join(s.out, 'content'));
  assert.deepEqual(rest, { 'added.js': 'added\n', 'index.html': '<p>\n', 'main.js': 'newer\n' });
  assert.equal(r.commit, git(s.origin, 'rev-parse', 'HEAD').trim());
  assert.deepEqual(r.changes, ['added added.js', 'changed main.js', 'changed project.json', 'removed removed.js']);
});

test("project.json takes the repository's settings and keeps the editor's own fields (#955)", (t) => {
  const s = setUp(t);
  const r = prepare({ ...s, note: NOTE });
  const p = json(s.out, 'content', 'project.json');
  assert.deepEqual(p, {
    ...REPO_PROJECT, tags: ['Cartoon', 'Abstract'], version: 14,
    general: { ...REPO_PROJECT.general, properties: { ...REPO_PROJECT.general.properties, schemecolor: SCHEME } },
  });
  // The editor's order, so its next save moves nothing about
  assert.deepEqual(Object.keys(p), ['file', 'general', 'tags', 'title', 'version', 'workshopid', 'added']);
  assert.deepEqual(r.kept, ['tags'], "a field where the editor's value won over another is named");
  // Not uploaded yet, so preparing again is still version 14
  prepare({ ...s, note: NOTE });
  assert.equal(json(s.out, 'content', 'project.json').version, 14);
});

test('item.vdf names the item, the folder and the change note, and nothing else (#955)', (t) => {
  const s = setUp(t);
  // As Notepad may save it: with a byte order mark and Windows line ends
  prepare({ ...s, note: String.fromCharCode(0xfeff) + 'New\r\n- A rule.\r\n' });
  const vdf = read(s.out, 'item.vdf');
  assert.equal(vdf, `"workshopitem"
{
\t"appid"\t\t"431960"
\t"publishedfileid"\t\t"42"
\t"contentfolder"\t\t"${join(s.out, 'content')}"
\t"changenote"\t\t"New
- A rule."
}
`);
  // Steam sets whatever is named, so a key named here would write over the page
  assert.doesNotMatch(vdf, /"(title|description|tags|visibility|previewfile)"/);
});

test('prepare refuses before it writes anything (#955)', (t) => {
  const s = setUp(t);
  const refused = (over, why) => {
    assert.throws(() => prepare({ ...s, note: NOTE, ...over }), why);
    assert.equal(existsSync(s.out), false, 'nothing written');
  };
  refused({ note: 'The "best" one' }, /double quote/);
  refused({ note: 'C:\\new' }, /backslash/);
  refused({ note: ' \n' }, /empty/);
  const editor = (over) => writeFileSync(join(s.editor, 'project.json'), JSON.stringify({ ...EDITOR_PROJECT, ...over }));
  editor({ workshopid: '43' });
  refused({}, /another Workshop item/);
  editor({ version: undefined });
  refused({}, /version/);
  editor({});
  writeFileSync(join(s.repo, 'wallpaper', 'main.js'), 'edited\n');
  refused({}, /changes/);
  git(s.repo, 'checkout', '-q', '--', '.');
  writeFileSync(join(s.repo, 'wallpaper', 'untracked.js'), '');
  refused({}, /changes/);
});

test("an upload signs in from the cache alone, then backs up and updates the editor's copy (#955)", async (t) => {
  const s = setUp(t), before = files(s.editor);
  prepare({ ...s, note: NOTE });
  const content = join(s.out, 'content');
  // Steam still gives the old size at first
  const { api, asked } = await steam(t, 1, bytes(content));
  const { backup } = await upload({ ...s, ...quiet, login: 'someone', steamcmd: steamcmd(s.root), api });
  assert.deepEqual(json(s.root, 'args.json'), ['+@ShutdownOnFailedCommand', '1', '+@NoPromptForPassword', '1',
    '+login', 'someone', '+workshop_build_item', join(s.out, 'item.vdf'), '+quit']);
  assert.deepEqual(asked, ['42', '42']);
  assert.deepEqual(files(s.editor), files(content), 'removed.js is gone too');
  assert.deepEqual(files(backup), before);
  // The same folder again would be the same version twice
  await assert.rejects(upload({ ...s, ...quiet, login: 'someone', steamcmd: steamcmd(s.root), api }), /--prepare/);
});

test("a failed upload leaves the editor's copy alone (#955)", async (t) => {
  const s = setUp(t), before = files(s.editor);
  const nowhere = 'http://127.0.0.1:1/';
  await assert.rejects(upload({ ...s, ...quiet, login: 'someone', steamcmd: steamcmd(s.root), api: nowhere }), /--prepare/);
  prepare({ ...s, note: NOTE });
  const right = await steam(t, bytes(join(s.out, 'content'))), wrong = await steam(t, 1);
  for (const [cmd, api, why] of [
    [steamcmd(s.root, 'ERROR! Failed to update workshop item (Access Denied).\n'), right.api, /SteamCMD did not/],
    [steamcmd(s.root, 'Success.\n', 5), right.api, /code 5/],
    [[join(s.root, 'missing.exe')], right.api, /missing\.exe/],
    [steamcmd(s.root), wrong.api, /reports 1 bytes/],
    [steamcmd(s.root), nowhere, /reports no size/],
  ]) {
    await assert.rejects(upload({ ...s, ...quiet, login: 'someone', steamcmd: cmd, api }), why);
    assert.deepEqual(files(s.editor), before, String(why));
  }
  assert.deepEqual(readdirSync(s.out).sort(), ['content', 'item.vdf'], 'no backup either');
});

test('the command line wants one mode and what that mode needs (#955)', (t) => {
  const s = setUp(t);
  // Folders of this test's own, so that a check that lets one through still reaches nothing real
  const env = { ...process.env, WORKSHOP_UPLOAD: s.out, WALLPAPER_COPY: s.editor, STEAMCMD: join(s.root, 'missing.exe') };
  // The last one reads its folder from the environment, and stops since nobody prepared it
  for (const [args, why] of [[[], /usage/], [['--prepare', '--upload'], /usage/], [['--prepare'], /--note/], [['--upload'], /--login/],
    [['--fast'], /--fast/], [['--upload', '--login', 'someone'], /run --prepare first/]]) {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env });
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, why, args.join(' '));
  }
});
