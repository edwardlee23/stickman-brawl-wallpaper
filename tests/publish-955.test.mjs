// scripts/publish.mjs (issues #955 and #994): what it puts in the upload folder, what it refuses, and that the
// editor's copy changes only after an upload Steam took whole, and never loses an edit. Everything runs over temporary
// folders, with a script in SteamCMD's place and a server on this machine in Steam's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs, { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
  // In the editor's copy, but not on origin/main, so the upload would go without it (#994)
  writeFileSync(join(s.editor, 'preview.gif'), 'picture');
  editor({ preview: 'preview.gif' });
  refused({}, /preview\.gif.*preview/);
  editor({ file: 'other.html' });
  refused({}, /other\.html.*file/);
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
  assert.deepEqual(readdirSync(s.out).sort(), ['content', 'editor', 'item.vdf'], 'nothing moved to a backup either');
});

test("an edit made in the editor since --prepare stops the upload before SteamCMD runs (#994)", async (t) => {
  const s = setUp(t);
  const { api } = await steam(t, 1);
  const project = (over) => writeFileSync(join(s.editor, 'project.json'), JSON.stringify({ ...EDITOR_PROJECT, ...over }));
  for (const [change, named] of [
    [() => project({ title: 'Edited', contentrating: 'Everyone' }), /changed project\.json.*--prepare again/],
    [() => writeFileSync(join(s.editor, 'preview.gif'), 'picture'), /added preview\.gif.*--prepare again/],
    [() => rmSync(join(s.editor, 'main.js')), /removed main\.js.*--prepare again/],
  ]) {
    prepare({ ...s, note: NOTE });
    change();
    const edited = files(s.editor);
    await assert.rejects(upload({ ...s, ...quiet, login: 'someone', steamcmd: steamcmd(s.root), api }), named);
    assert.equal(readdirSync(s.root).includes('args.json'), false, 'SteamCMD did not run');
    assert.deepEqual(files(s.editor), edited);
  }
});

test('an edit made during the upload is left in place, and the message says the item is live (#994)', async (t) => {
  const s = setUp(t);
  prepare({ ...s, note: NOTE });
  const { api } = await steam(t, bytes(join(s.out, 'content')));
  const log = () => writeFileSync(join(s.editor, 'main.js'), 'edited\n');   // Called while SteamCMD runs
  await assert.rejects(upload({ ...s, ...quiet, log, login: 'someone', steamcmd: steamcmd(s.root), api }), /item is live.*changed main\.js/);
  assert.equal(read(s.editor, 'main.js'), 'edited\n');
  assert.equal(json(s.editor, 'project.json').version, 13);
});

// The folder the message of a failed update names as the backup
const backupIn = (message) => message.match(/is in (.+)$/)[1];

test("an editor's copy that cannot be updated is put back, and the message says the item is live (#994)", async (t) => {
  const s = setUp(t), before = files(s.editor), locked = join(s.editor, 'main.js');
  prepare({ ...s, note: NOTE });
  const { api } = await steam(t, bytes(join(s.out, 'content')));
  chmodSync(locked, 0o444);
  await assert.rejects(upload({ ...s, ...quiet, login: 'someone', steamcmd: steamcmd(s.root), api }), (err) => {
    assert.match(err.message, /item is live.*main\.js.*put back as it was/);
    assert.deepEqual(files(backupIn(err.message)), before);
    return true;
  });
  assert.deepEqual(files(s.editor), before, 'removed.js is back and added.js is gone');
});

test('an unchanged file that is read-only does not stop the update (#994)', async (t) => {
  const s = setUp(t), locked = join(s.editor, 'index.html');
  prepare({ ...s, note: NOTE });
  const { api } = await steam(t, bytes(join(s.out, 'content')));
  chmodSync(locked, 0o444);
  await upload({ ...s, ...quiet, login: 'someone', steamcmd: steamcmd(s.root), api });
  assert.deepEqual(files(s.editor), files(join(s.out, 'content')));
});

test("an editor's copy that cannot be put back either still counts as the old version (#994)", async (t) => {
  const s = setUp(t), before = files(s.editor);
  prepare({ ...s, note: NOTE });
  const { api } = await steam(t, bytes(join(s.out, 'content'))), cmd = steamcmd(s.root);
  // The disk takes one more file in the editor's copy and then none
  const write = fs.writeFileSync;
  let room = 1;
  t.mock.method(fs, 'writeFileSync', (full, ...rest) => {
    if (full.startsWith(s.editor) && room-- <= 0) throw new Error('disk full');
    return write(full, ...rest);
  });
  await assert.rejects(upload({ ...s, ...quiet, login: 'someone', steamcmd: cmd, api }), (err) => {
    assert.match(err.message, /item is live.*disk full.*could not be put back/);
    assert.deepEqual(files(backupIn(err.message)), before);
    return true;
  });
  // project.json is written last, so its version never says that a half new copy is up to date
  assert.equal(json(s.editor, 'project.json').version, 13);
});

test('a prepare that stops halfway leaves nothing to upload (#994)', async (t) => {
  const s = setUp(t);
  prepare({ ...s, note: NOTE });
  // A folder in the place of a file cannot be written over
  rmSync(join(s.out, 'content', 'main.js'));
  mkdirSync(join(s.out, 'content', 'main.js'));
  assert.throws(() => prepare({ ...s, note: NOTE }));
  assert.equal(readdirSync(s.out).includes('item.vdf'), false);
  const { api } = await steam(t, 1);
  await assert.rejects(upload({ ...s, ...quiet, login: 'someone', steamcmd: steamcmd(s.root), api }), /--prepare first/);
});

test('the command line says what was prepared, what the editor keeps, and where the backup is (#994)', (t) => {
  const s = setUp(t), before = files(s.editor);
  // The script publishes the repository it is in, so it runs from the one made here
  mkdirSync(join(s.origin, 'scripts'));
  copyFileSync(SCRIPT, join(s.origin, 'scripts', 'publish.mjs'));
  git(s.origin, 'add', '.');
  git(s.origin, 'commit', '-qm', 'script');
  git(s.repo, 'pull', '-q');
  writeFileSync(join(s.root, 'note.txt'), NOTE);
  // Loaded first by every node started here: it is Steam for the script, and SteamCMD where node is run in its place
  const content = join(s.out, 'content'), stand = join(s.root, 'stand-in.mjs');
  writeFileSync(stand, `import fs from 'node:fs';
if (process.argv.includes('+quit')) { fs.writeSync(1, 'Success.\\n'); process.exit(0); }
globalThis.fetch = async () => {
  const dir = process.env.STAND_IN_CONTENT;
  const size = fs.readdirSync(dir).reduce((n, f) => n + fs.statSync(dir + '/' + f).size, 0);
  return Response.json({ response: { publishedfiledetails: [{ file_size: String(size) }] } });
};\n`);
  const run = (...args) => spawnSync(process.execPath, [join(s.repo, 'scripts', 'publish.mjs'), ...args,
    '--out', s.out, '--editor', s.editor, '--steamcmd', process.execPath],
  { encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '--import=' + pathToFileURL(stand).href, STAND_IN_CONTENT: content } });
  const prepared = run('--prepare', '--note', join(s.root, 'note.txt'));
  assert.equal(prepared.stderr, '');
  assert.equal(prepared.stdout, `Version 14, from origin/main at ${git(s.origin, 'rev-parse', 'HEAD').slice(0, 7)}, is in ${s.out}
Against the last upload:
  added added.js
  changed main.js
  changed project.json
  removed removed.js
The editor's value stands, and wallpaper/project.json has another: tags
`);
  const sent = run('--upload', '--login', 'someone');
  assert.equal(sent.stderr, '');
  assert.match(sent.stdout, /^Success\.\nUploaded\. /);
  assert.deepEqual(files(backupIn(sent.stdout.trim())), before);
  assert.deepEqual(files(s.editor), files(content));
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
