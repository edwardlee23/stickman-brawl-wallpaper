// Publishes wallpaper/ to the Steam Workshop with SteamCMD (issue #955), in two steps so that a
// person can look at the folder in between:
//
//   node scripts/publish.mjs --prepare --note <file>    # build the upload folder, change nothing else
//   node scripts/publish.mjs --upload --login <name>    # send it, then update the editor's copy
//
// What goes up is wallpaper/ as committed on origin/main, read from git and not from the checkout.
// Wallpaper Engine's editor has a copy of the wallpaper of its own, and fields in that copy's
// project.json that this repository does not hold; the copy also stands for the last upload, so it
// is changed only once Steam has the new one whole.
//
// --prepare keeps that copy as it found it in the upload folder's editor/. --upload sends nothing
// when the copy is no longer the same, since the folder would lack what was edited there, and
// editor/ becomes the backup when the copy is updated.
//
// SteamCMD signs in with the login it has cached: run `steamcmd +login <name>` by hand once.
// Nothing here asks for a password or writes the name down.
//
// Where things are, as an option, an environment variable or the usual place:
//   --out       WORKSHOP_UPLOAD   the upload folder; its content/ is replaced by --prepare
//   --editor    WALLPAPER_COPY    the editor's copy of the wallpaper
//   --steamcmd  STEAMCMD          steamcmd.exe, by default where winget installs it

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_ID = '431960';   // Wallpaper Engine
const API = 'https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/';   // Needs no key
const OUT = path.join(os.homedir(), 'workshop-upload', 'stickman-brawl');
const EDITOR = 'C:/Program Files (x86)/Steam/steamapps/common/wallpaper_engine/projects/myprojects/stickman_brawl_火';
const STEAMCMD = path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Packages',
  'Valve.SteamCMD_Microsoft.Winget.Source_8wekyb3d8bbwe', 'steamcmd.exe');
const UPLOAD_LIMIT = 10 * 60e3;   // ms; the upload of 2026-12-28 took 12 s. SteamCMD is stopped after it
const ASKS = 10, ASK_WAIT = 3000, ASK_LIMIT = 10e3;   // Steam may give the old size for a moment

const USAGE = `usage: node scripts/publish.mjs --prepare --note <file> [--out <folder>] [--editor <folder>]
       node scripts/publish.mjs --upload --login <name> [--out <folder>] [--editor <folder>] [--steamcmd <file>]`;

const readProject = dir => JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8'));
const keptCopy = out => path.join(out, 'editor');

// A folder's files: a map of each one's path under it, with forward slashes, to its bytes
function readFiles(dir) {
  return new Map(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => {
    const full = path.join(e.parentPath, e.name);
    return [path.relative(dir, full).split(path.sep).join('/'), fs.readFileSync(full)];
  }));
}

// What to do to the files in old to have those in now, a line each; none when they are the same
function differences(old, now) {
  return [...new Set([...old.keys(), ...now.keys()])].sort().flatMap(n =>
    !old.has(n) ? 'added ' + n : !now.has(n) ? 'removed ' + n : now.get(n).equals(old.get(n)) ? [] : 'changed ' + n);
}

// Makes dir hold those files and no other. project.json comes last: its version is what says that
// a copy is up to date, so one that stopped halfway still counts as the old one. A file that is
// right already is not written, so a locked one stops nothing that need not change it.
function writeFiles(dir, files) {
  fs.mkdirSync(dir, { recursive: true });
  const there = readFiles(dir);
  for (const name of there.keys()) if (!files.has(name)) fs.rmSync(path.join(dir, name));
  const last = name => name === 'project.json';
  for (const name of [...files.keys()].sort((a, b) => last(a) - last(b))) {
    if (there.get(name)?.equals(files.get(name))) continue;
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, files.get(name));
  }
}

// Turns dir from the files in old into those in now, or back when that fails, and says which in the error
function replaceFiles(dir, old, now) {
  try { writeFiles(dir, now); } catch (err) {
    try { writeFiles(dir, old); } catch (again) {
      throw new Error(`${err.message}. It could not be put back (${again.message}): copy the backup over it`);
    }
    throw new Error(err.message + '. It was put back as it was');
  }
}

// The repository owns the settings and their translations, so one it dropped goes. The editor owns
// the scheme color it adds to every project, and its value stands in every field outside general.
function mergeProject(ours, editor) {
  const { schemecolor } = editor.general.properties;
  return {
    // Three spreads: the editor's order and values, with the fields only the repository has at the end
    ...editor, ...ours, ...editor,
    general: { ...editor.general, ...ours.general, properties: { ...ours.general.properties, ...(schemecolor && { schemecolor }) } },
    version: editor.version + 1,
  };
}

// Only the item, the folder and the note: Steam leaves what is not named as it is on the page
function itemVdf(id, content, note) {
  const text = note.replace(/\r\n/g, '\n').trim();   // trim() takes a byte order mark too
  if (!text) throw new Error('the change note is empty');
  // SteamCMD's format has no sure way to write either one inside a value
  if (/["\\]/.test(text)) throw new Error('the change note has a double quote or a backslash, which item.vdf cannot hold');
  const pairs = { appid: APP_ID, publishedfileid: id, contentfolder: content, changenote: text };
  return '"workshopitem"\n{\n' + Object.entries(pairs).map(([k, v]) => `\t"${k}"\t\t"${v}"\n`).join('') + '}\n';
}

// Builds out/content, out/editor and out/item.vdf. Returns the commit they come from, the version,
// what differs from the last upload, and the fields where the editor's value stands against another here.
export function prepare({ repo, editor, out, note }) {
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe', maxBuffer: 64 << 20 });
  // They would be left out of the upload without a word
  if (git('status', '--porcelain').length) throw new Error('the checkout has changes; commit and merge them, or remove them');
  git('fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main');
  const commit = git('rev-parse', 'origin/main').toString().trim();
  const names = git('ls-tree', '-r', '-z', '--name-only', commit, 'wallpaper/').toString().split('\0').filter(Boolean);
  const files = new Map(names.map(n => [n.slice('wallpaper/'.length), git('show', commit + ':' + n)]));

  // Read before its project.json is: an edit in between then stops --upload instead of being missed
  const old = readFiles(editor);
  const ours = JSON.parse(files.get('project.json')), theirs = readProject(editor);
  if (theirs.workshopid !== ours.workshopid) throw new Error(editor + ' is the copy of another Workshop item, ' + theirs.workshopid);
  if (!Number.isInteger(theirs.version)) throw new Error(editor + ' has no version in its project.json');
  const project = mergeProject(ours, theirs);
  // The editor's value stands in these, but the files are the repository's
  for (const field of ['file', 'preview']) {
    if (project[field] && !files.has(project[field])) {
      throw new Error(`wallpaper/ on origin/main has no ${project[field]}, which project.json names as its ${field}; ` +
        'commit and merge that file, or name another in the editor');
    }
  }
  files.set('project.json', Buffer.from(JSON.stringify(project, null, '\t') + '\n'));

  const content = path.join(out, 'content'), vdf = itemVdf(project.workshopid, content, note);
  // item.vdf goes first and comes last: --upload finds none beside a folder that was left half built
  fs.rmSync(path.join(out, 'item.vdf'), { force: true });
  writeFiles(content, files);
  writeFiles(keptCopy(out), old);
  fs.writeFileSync(path.join(out, 'item.vdf'), vdf);

  const kept = Object.keys(ours).filter(k => k !== 'general' && JSON.stringify(ours[k]) !== JSON.stringify(project[k]));
  return { commit, version: project.version, changes: differences(old, files), kept };
}

// Runs SteamCMD, passing on what it prints, and throws unless it says that the item went up. Its
// exit code alone is not trusted.
async function runSteamcmd([command, ...first], args, log) {
  const child = spawn(command, [...first, ...args], { stdio: ['ignore', 'pipe', 'pipe'], signal: AbortSignal.timeout(UPLOAD_LIMIT) });
  let said = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { said += text; log(text); });
  const code = await new Promise((resolve, reject) => {
    child.on('error', err => reject(new Error('SteamCMD: ' + err.message))).on('close', (c, signal) => resolve(c ?? signal));
  });
  if (code !== 0 || !said.includes('Success.')) throw new Error('SteamCMD did not upload the item (it ended with code ' + code + ')');
}

// The size Steam gives for the item's files, in bytes, or why there is none
async function reportedSize(id, api) {
  try {
    const body = new URLSearchParams({ itemcount: '1', 'publishedfileids[0]': id });
    const res = await fetch(api, { method: 'POST', body, signal: AbortSignal.timeout(ASK_LIMIT) });
    return Number((await res.json()).response.publishedfiledetails[0].file_size);
  } catch (err) { return 'no size (' + err.message + ')'; }
}

// Sends what prepare built, then updates the editor's copy. steamcmd is the command as a list, the
// program first; api and wait are where to ask Steam for the size and the ms between two askings.
// Returns the folder that holds the editor's copy as it was. An error after Steam has the item whole
// says that it is live, and where that folder is.
export async function upload({ out, editor, login, steamcmd, api = API, wait = ASK_WAIT, log = text => process.stdout.write(text) }) {
  const vdf = path.join(out, 'item.vdf'), content = path.join(out, 'content'), kept = keptCopy(out);
  // An upload that went through has moved the kept copy, so the same folder does not go up twice
  if (!fs.existsSync(vdf) || !fs.existsSync(kept)) throw new Error('nothing to upload in ' + out + '; run --prepare first');
  const id = readProject(content).workshopid, old = readFiles(kept);
  const edits = () => differences(old, readFiles(editor)).join(', ');
  const early = edits();
  if (early) throw new Error(`the editor's copy is not as --prepare found it (${early}); run --prepare again`);
  // On a failed command SteamCMD would otherwise wait at its own prompt
  await runSteamcmd(steamcmd, ['+@ShutdownOnFailedCommand', '1', '+@NoPromptForPassword', '1',
    '+login', login, '+workshop_build_item', vdf, '+quit'], log);

  const files = readFiles(content), size = [...files.values()].reduce((n, f) => n + f.length, 0);
  let reported;
  for (let i = 0; i < ASKS && reported !== size; i++) {
    if (i) await sleep(wait);
    reported = await reportedSize(id, api);
  }
  if (reported !== size) {
    throw new Error(`SteamCMD uploaded the item, but Steam reports ${reported} bytes and the folder has ${size}; ` +
      "look at the item's page. The editor's copy is as it was, so --upload can run again.");
  }
  // One folder an upload, half a megabyte each and never written over; they are the owner's to delete
  const stamped = path.join(out, 'editor-' + new Date().toISOString().replace(/[:.]/g, '-'));
  let backup = kept;
  try {
    const late = edits();
    if (late) throw new Error(`it changed during the upload (${late}) and was left alone`);
    fs.renameSync(kept, stamped);
    backup = stamped;
    replaceFiles(editor, old, files);
  } catch (err) {
    throw new Error(`The item is live on Steam, but the editor's copy was not updated: ${err.message}. ` +
      `Once that is settled, run --prepare and --upload again. The copy as --prepare found it is in ${backup}`);
  }
  return { backup };
}

async function main() {
  const text = { type: 'string' }, flag = { type: 'boolean', default: false };
  const { values: o } = parseArgs({ options: { prepare: flag, upload: flag, note: text, login: text, out: text, editor: text, steamcmd: text } });
  if (o.prepare === o.upload) throw new Error(USAGE);
  const place = (option, variable, usual) => path.resolve(option || process.env[variable] || usual);
  const out = place(o.out, 'WORKSHOP_UPLOAD', OUT), editor = place(o.editor, 'WALLPAPER_COPY', EDITOR);
  if (o.prepare) {
    if (!o.note) throw new Error('--prepare needs --note <file>, the change note\n' + USAGE);
    const r = prepare({ repo: REPO, editor, out, note: fs.readFileSync(o.note, 'utf8') });
    console.log(`Version ${r.version}, from origin/main at ${r.commit.slice(0, 7)}, is in ${out}`);
    console.log('Against the last upload:\n  ' + r.changes.join('\n  '));
    if (r.kept.length) console.log("The editor's value stands, and wallpaper/project.json has another: " + r.kept.join(', '));
  } else {
    if (!o.login) throw new Error('--upload needs --login <name>, a login SteamCMD has cached\n' + USAGE);
    const { backup } = await upload({ out, editor, login: o.login, steamcmd: [place(o.steamcmd, 'STEAMCMD', STEAMCMD)] });
    console.log("Uploaded. The editor's copy is updated; as it was, it is in " + backup);
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exit(1); });
}
