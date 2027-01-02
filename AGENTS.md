# AGENTS.md

## What this is

Stickman Brawl is a web wallpaper for Wallpaper Engine. A single canvas shows
comic-style stick figures fighting: keyframed poses for martial-arts moves that chain into combos,
comic specials (energy blasts, wall running, wall slams), elemental
magic (fireballs, lightning, ice, whirlwinds, stone spikes, shields), ninjutsu (shuriken, shadow clones,
a chain, a dash through the enemy, smoke escapes, substitution), capoeira (sweeps, cartwheel and handstand kicks), sumo (slap barrages, shoves, belt throws and
ring-outs toward a wall or off a ledge), and a verlet ragdoll
on knockout. It is plain browser JavaScript with no dependencies and no build
step; Wallpaper Engine loads `wallpaper/index.html`, which loads
`wallpaper/main.js` with `<script type="module">`, and `main.js` imports the
other modules in `wallpaper/` (#620).

## Commands

```bash
npm ci            # installs nothing today, but keeps CI and local runs alike
npm run check     # syntax check of every module in wallpaper/, then the tests in tests/
node scripts/soak.mjs   # the soak test's full matrix (about 44 minutes on a quiet machine, 70 on a busy one)
node scripts/mutate.mjs --changed   # which lines of this branch no test would notice breaking
node scripts/balance.mjs   # who wins: a fair chance for every number, team and main style (about 50 minutes with 4 threads)
```

The soak test (`tests/soak.mjs`, #629) runs seeded fights over a matrix of
settings (fighter count, Floating platforms, Moving platforms, Items, Props,
Weather, each style, figure size, window shape, round rules, teams,
Signature styles, Drag to throw with a pointer that grabs, drags and throws at random, a resize and a settings change mid-fight), with a stressor
that adds the fight's own hits, grabs and launches, and checks physical rules
after every step: no body lying on air or past a ledge's end, no move walking
off a ledge, no joint sunk into a surface, no crack on air or past its ledge (#989), no chip, log, flame or dust left where a ledge was (#961), no body off screen, no jump or flinch moving a body
farther than its speed explains, no fighter stuck (on a moving ledge, measured
along the ledge), no body inside a prop (#625), no lying body turned head for feet in one step
(#790), nor one landing from a tumble (#817), no change of state moving a body's hip, head or shoulders at once (#846), nor those of the body as it is drawn, knocked out (#962) or making its entrance (#1147) too, no knocked-out body held with a bone through a ledge (#802), no shot coming down through a ledge's top (#820), no fighter dragged by the pointer faster or longer than a hold allows (#1063), no body left hanging in the air by a thrower or a whirlwind that let go (#1131), the round's weather the Weather setting's, every position, speed and joint
of a fighter and every number of an item, prop, shot and effect finite (#757, #791).
`npm run check` runs a fast subset (`tests/soak.test.mjs`, one seed, a minute
each); the nightly workflow
`.github/workflows/soak.yml` runs the full matrix, seeds 1 to 3, two minutes
each. A failure prints its case, seed, length and step; replay it with
`node scripts/soak.mjs --case "<case>" --seed <n> --seconds <s>` (a mid-fight
change comes at a third and two thirds of the length, #830; `--stress 0`
for a plain fight, `--list` for the cases).

The mutation runner (`scripts/mutate.mjs`, #779) changes one thing at a time in
`wallpaper/` (a number moved, a comparison turned, `&&` and `||` swapped, one operand
of an `&&` or `||` dropped, a condition negated, a call or an assignment removed, an argument of
`Math.min` or `Math.max` or a bound of `clamp` dropped, a term of a sum of numbers turned or dropped, #1124), runs the tests that execute
that place, and prints each change every one of them lets through, and each place
no test executes. The change is made in memory by `tests/load-main.mjs`: nothing
writes to `wallpaper/`. Run `--changed` before opening a pull request that changes
the modules. It is no required check, since a survivor needs judgment: add a test, or, for
a change that makes no difference or is not worth a test, an entry with its
reason in `scripts/mutate-accepted.json` (with `nth` where its line and change fit more than one, #1173). The first run executes every
test file once to learn what each executes, and keeps that in `node_modules/.cache/`.
A changed test file costs only its own run; a change to any other file git does not ignore
(`wallpaper/`, a script, a README, but not the accepted list) empties the cache, since a
test may read it (#1019). A change nothing notices runs every test file that
executes its place, so untested lines take long: 17 of them took 39 minutes on a busy
machine, and 6 once they had a test. The weekly workflow
`.github/workflows/mutate.yml` runs a sample of 20, a new one each week, in about 40 minutes
(more when many survive, 90 at most), and lists the survivors with their ids in the
job's summary (`--report <file>`, #970). A survivor leaves it green; red means the run itself
broke: an error, no time left, or no change that could be tested.

```bash
node scripts/mutate.mjs --changed                       # this branch's lines against origin/main
node scripts/mutate.mjs --file reach.js --lines 20-60   # one place
node scripts/mutate.mjs --sample 20 --seed 7            # the weekly run's sample of that seed
node scripts/mutate.mjs --id reach.js:31:14:turn        # one mutant again (--list prints them)
```

The balance run (`scripts/balance.mjs`, #1013) plays thousands of rounds without drawing and counts
who wins: by main style (ten fighters, one of each), by fighter number (duels with every style and with
each special style alone, free-for-all with 3 and 6), by team (2, 3 and 4 teams of even and uneven
size) and by the one in the middle under Boss (8 fighters) and King (6), against the half and the third of
its rounds that its health is tuned for (#1088). It prints a table for each case and exits 1 when a share of the wins is further from even than
chance explains; the script's header has the statistics. Run the cases it concerns before a pull request
that changes who hits first, where fighters start, the teams, a move's numbers, the waits between moves,
the boss's or the king's health (`wallpaper/rounds.js`) or the main styles' weights (`SIGNATURE` in
`wallpaper/ai.js`). The seeds are fixed, so a failure is no bad luck to run
again: a change to the fight since the last pass gave the side marked `NOT FAIR` a better or worse
chance. Check it with other seeds (`--seed 5001`), then find the change or, for a main style, tune its
weight (for the boss or the king, its health), with seeds other than those that confirm it. A pass says only that no lead is larger than the
share each table says it can see. The weekly workflow `.github/workflows/balance.yml` runs every case;
it is no required check.

```bash
node scripts/balance.mjs --case "main styles"            # one case (--list prints them)
node scripts/balance.mjs --case duel --rounds 6000       # more rounds, to see a smaller lead
```

To see the wallpaper in a browser, run `node scripts/serve.mjs` and open the
address it prints (`?count=8&mode=teams` works there): Chrome runs no module
script from a page opened from `file://`, so `wallpaper/index.html` opened
directly stays blank. Or load `wallpaper/project.json` in Wallpaper Engine for
the settings panel; Wallpaper Engine needs no server.

The modules (#620) share their state through imports. An imported binding
cannot be assigned, so a module that changes another's `let` calls its setter
(`setShake(v)`, `setFighters(list)`). Wallpaper Engine may hand over settings
before the modules have run: a stand-in `wallpaperPropertyListener` in
`index.html` keeps them, and `main.js` puts its methods on that same object and
applies what it kept just before its first frame. The tests' loader
(`tests/load-main.mjs`) runs the modules as one script, in the order a browser
runs them, without their `import` and `export` lines, so a test can patch or
reach any module's names; a top-level name is therefore defined in one module only.
The recorders and the benchmark serve `wallpaper/` from a server of their own.

Re-record `demo.gif` after a change people can see in the fight, such as a
new move style. Playwright is a tool for the recorders and the benchmark
(`scripts/record-demo.mjs`, `record-settings.mjs` and `bench.mjs`), not a
dependency, so it is installed without saving it; they also need Google Chrome
(or `CHROME=<path to a Chromium>`), and the recorders ffmpeg:

```bash
npm install --no-save playwright-core
node scripts/record-demo.mjs --scan 1-40   # move styles each seed shows
node scripts/record-demo.mjs --seed <n>    # record that seed to demo.gif
```

Scan first, every time: a change to any module of the fight (`main.js`,
`fighter.js`, `ai.js`, `items.js`, `rounds.js` and others) can shift the random
sequence, so a seed that showed every style before may miss some now. Pick a
seed whose scan shows all ten styles, and name it in the commit message. The
recorder draws the canvas in software, so with the same Chrome and ffmpeg a seed gives
the same GIF byte for byte.

The pictures of the settings in the READMEs (`docs/images/`) are listed in
`scripts/settings-shots.mjs` and recorded the same way. Record them again
after a change people can see in a setting, or a change to any module of the
fight that can shift the random sequence, and look at each one: a picture whose
knockout, item drop or move no longer shows needs another seed or start in the list.
Then run the check: it replays each GIF in the browser, as the recorder does,
and fails when an event its `shows` field names (the caption's moves, a
knockout, a knockout replay, a flash or other effect, the item that drops, a
fighter launched by the click or thrown by the drag, a jump from ledge to ledge,
ledges that drift on the axes named with a fighter on them) does not happen in the clip. The check covers
only the GIFs. For the stills, `tests/stills-1018.test.mjs` checks what a fight decides (Red ahead in Show
score, the crown in King, the horns in Boss); look at each one against its caption yourself for the rest.

```bash
node scripts/record-settings.mjs                  # every picture
node scripts/record-settings.mjs items platforms  # only these
node scripts/record-settings.mjs --check          # each GIF shows its caption
```

A new setting people can see gets a picture: an entry in the list (a GIF for
motion, a still PNG otherwise), and the image in all four READMEs, in the
same order. The tests check that the list, `docs/images/` and the READMEs agree.

The benchmark (`scripts/bench.mjs`, #621) measures what a frame costs: fixed
seeds at 1080p and 4K with 2, 8 and 16 fighters and every heavy setting on
(Floating platforms, Moving platforms, Items, Props, React to music fed a beat,
Day and night, health bars, names, headgear, the score, the slow-motion finish,
Knockout replay, flashes and shake). It runs on the
recorders' clock, 1/60 s a frame, so a seed gives the same fight every run,
and prints each case's frame time (median and p95) and the share spent in
`update()`, in `render()` and in painting the canvas. The canvas is drawn in
software by default (the CPU cost of a frame); `--gpu` accelerates it. It
needs Playwright and Chrome as the recorders do. Run it before and after a
change that could cost or save time, on the same machine, and put both tables
in the pull request:

```bash
node scripts/bench.mjs                          # the whole matrix, seed 1, 10 s a case
node scripts/bench.mjs --res 4k --count 16 --profile   # one case, and what costs most
node scripts/bench.mjs --main <old main.js>     # time a single-file main.js from before #620
node scripts/bench.mjs --main <old wallpaper/>  # time another copy of the modules
node scripts/bench.mjs --weather rain           # with Weather on as well (rain, snow or random)
node scripts/bench.mjs --theme arena            # over another Background than Day and night
```

A change made only for speed must leave the picture as it was: `demo.gif`
and `docs/images/` recorded again must come out byte for byte the same.

## Never

- Never add a runtime dependency or a build step: Wallpaper Engine must be
  able to load the files as they are in the repository.
- Never load anything from the network at runtime. Wallpapers run offline.
- Never use a name, character or art from an existing game. The English
  title was changed from "Stick Fight" for that reason.
- Never put a file in `wallpaper/` that the wallpaper does not load at
  runtime. A Workshop upload takes the whole folder; the tests list what may
  be there.
- Never commit secrets, `.env` or `.dev.vars`.

## Rules

- Docs, comments and commit messages are in English. The settings panel keeps
  its Traditional Chinese, Simplified Chinese and Japanese translations, and
  `README.zh-TW.md`, `README.zh-CN.md` and `README.ja.md` are the README in
  Traditional Chinese, Simplified Chinese and Japanese: a change to `README.md`
  is made to all four, using the panel's `zh-cht`, `zh-chs` and `ja-jp` labels
  for the settings.
- Every settings label in `project.json` is a `ui_` token with a translation in
  every language under `general.localization` (`en-us`, `zh-cht`, `zh-chs`,
  `ja-jp`).
  The tests fail otherwise.
- Every setting in `project.json` must be read in
  `wallpaperPropertyListener.applyUserProperties` in `main.js`.
- Text drawn on the canvas stays language-neutral (`RED WINS!`, `#3 WINS!`),
  so the wallpaper itself needs no translation.
- Commits follow Conventional Commits.

## Merging, releases and dependency updates

- `main` is protected and needs the `check` job of `.github/workflows/ci.yml`
  (a gate that passes only when both shards of the `test` job, each running
  `npm run check` on half the test files, passed; #637; `scripts/shard.mjs` splits the
  files by the times in `scripts/shard-times.json`, so the two take about as long, #687:
  run `node scripts/shard.mjs --measure` again when a test file that takes long is added;
  a test fails once more than 10 files have no time, #789),
  run on a branch that is up to date with `main` (`strict`, #553): a pull
  request behind `main` is rebased and checked again before it merges, so two
  pull requests that pass alone cannot break `main` together. Merge by squash
  only. A Dependabot pull request left behind waits for a
  `@dependabot rebase` comment.
- Dependabot checks GitHub Actions (and npm, once a dependency exists) weekly,
  after a 7-day cooldown. Minor and patch updates merge themselves once
  `check` passes; majors wait for a person.
- An update goes to the Workshop by hand, with `scripts/publish.mjs` (#955) or
  from Wallpaper Engine's editor. The Workshop item is
  https://steamcommunity.com/sharedfiles/filedetails/?id=3845187060, and
  `workshopid` in `project.json` points the editor at it, so an upload
  updates that item instead of making a new one. The editor uploads from its
  own copy under `wallpaper_engine\projects\myprojects\`, not from the
  repository, and rewrites that copy's `project.json` in its own key order.
  To publish with the script, from a clean checkout:
  1. Once on a machine: `winget install --id Valve.SteamCMD --exact`, then
     `steamcmd +login <name>` in a terminal, which asks for the password and
     keeps the login. The script never asks for it. Never write the login name
     in the repository.
  2. Write the change note to a file outside the repository, without a double
     quote or a backslash.
  3. `node scripts/publish.mjs --prepare --note <file>` builds the upload folder
     (`~/workshop-upload/stickman-brawl`) from `wallpaper/` on `origin/main`:
     this repository's settings and translations, the editor copy's other
     fields, its `version` one higher. Look at the files it lists as changed
     since the last upload, and copy a field it says the editor has another
     value for back into `wallpaper/project.json`. It refuses when `file` or
     `preview` names a file that `wallpaper/` on `origin/main` lacks: commit
     and merge a new preview picture first.
  4. `node scripts/publish.mjs --upload --login <name>` sends it, checks that
     Steam reports the folder's size, and then updates the editor's copy, whose
     old files it keeps in the upload folder. It sends nothing when a file in
     that copy changed since `--prepare` (#994): prepare again. When the upload
     fails, the editor's copy is as it was. When the item is live but the copy
     could not be updated, the script fails and says so, with what stopped it
     and where the backup is; it puts the copy back as it was, or says that it
     could not. The title, description, tags, visibility and preview image on
     the item's page stay as they are: change those from the editor.

  Folders elsewhere are given with `--out`, `--editor` and `--steamcmd`, or
  `WORKSHOP_UPLOAD`, `WALLPAPER_COPY` and `STEAMCMD` in the environment.

  To publish from the editor instead:
  1. Copy the changed files from `wallpaper/` into that copy, keeping the
     copy's `workshopid`.
  2. Upload from the editor.
  3. Copy any field the editor set (tags, rating) back into
     `wallpaper/project.json` by hand, keeping this file's layout.

## Repository layout

| Path | Content |
|---|---|
| `wallpaper/` | Everything Wallpaper Engine loads, and nothing else. |
| `wallpaper/index.html` | Page that holds the canvas, the stand-in settings listener, and loads `main.js` as a module. |
| `wallpaper/main.js` | Entry module: the fight's step, the main loop, Wallpaper Engine's settings, the click blast, the debug hook, the start. |
| `wallpaper/config.js`, `util.js` | Settings and the query string; helpers and the random generators. |
| `wallpaper/skeleton.js`, `moves.js` | Joints, poses and forward kinematics; every move's keyframes and numbers. |
| `wallpaper/world.js` | Canvas, world size, resize, and the shared fight state (fighters, shake, hit stops, slow motion, stats) with its setters. |
| `wallpaper/platforms.js` | Floor, walls, floating and moving platforms. |
| `wallpaper/fighter.js`, `ai.js`, `reach.js` | The Fighter class; target and move choice, with the weight of a main style (#741); hit detection and each move's reach. |
| `wallpaper/hits.js` | A fighter's hits and holds, which the Fighter class extends (#1084): what its strikes and throws meet, combos, clashes and parries, and what a hit does to the one it lands on. |
| `wallpaper/walls.js` | What keeps a fighter's body inside the side walls and on its ledge, which `hits.js` extends (#1084). |
| `wallpaper/ease.js` | The one ease of the game's joints: from how the last step left a body into any state, turn, landing or ledge that would move it at once (#846). |
| `wallpaper/motion.js` | The drawn body: the spring, lag, breath, taunts and the stance of a main style (#1167) over the game pose, and the drawn turn from one facing to the other (#815). |
| `wallpaper/entrance.js` | The entrance each fighter makes as a round starts (#1147): where it is drawn until it is over, never where the game has it. |
| `wallpaper/contact.js` | The pose a strike is drawn in from the step it lands on, through its hit stop, and its way back (#1164); the shake of whoever is hit, which lasts as long as the stop (#1165). |
| `wallpaper/specials.js` | The specials (beams, blasts, dives, teleports, ninjutsu, spells): one function per type, in the table `updAttack` runs them from; the throw of a held item (boomerang, bomb) is in `items.js`. |
| `wallpaper/rounds.js` | Round state, score board, round rules, tournament, the deal of the signature styles. |
| `wallpaper/shots.js`, `items.js`, `props.js`, `weather.js` | Projectiles; the items (staff, boomerang, heart, bomb, hammer), one entry of `ITEMS` each; crates and barrels; rain and snow. |
| `wallpaper/drag.js` | Drag to throw (#1063): the pointer's hold on a fighter, how the body hangs from it, the ends of a hold, and whom a thrown body knocks over. |
| `wallpaper/fx.js`, `ragdoll.js`, `sound.js`, `music.js` | Effects; the knockout ragdoll; sound effects; React to music. |
| `wallpaper/render.js`, `background.js`, `replay.js` | Drawing the scene and fighters; background themes, the arena's crowd (#954), your own picture under its veil (#988) and the scene Random shows (#1031); knockout replay. |
| `wallpaper/letters.js` | The win banner's and REPLAY's lettering, drawn as strokes in code (#731). |
| `wallpaper/project.json` | Wallpaper Engine manifest: title, settings panel, translations. |
| `wallpaper/preview.jpg` | Workshop preview image. Keep it square: the editor crops it to a square on upload. |
| `README.md`, `README.zh-TW.md`, `README.zh-CN.md`, `README.ja.md` | The README in English, Traditional Chinese, Simplified Chinese and Japanese, kept in step. |
| `demo.gif` | Animated demo shown in the README; not used by Wallpaper Engine. |
| `docs/images/` | Pictures of the settings shown in the READMEs; not used by Wallpaper Engine. |
| `scripts/record-demo.mjs` | Records `demo.gif` (seeded, fixed time step); needs Playwright and ffmpeg. |
| `scripts/record-settings.mjs`, `scripts/settings-shots.mjs` | Record `docs/images/` from the list of pictures, the same way. |
| `scripts/bench.mjs` | Times frames (update, render, paint) at 1080p and 4K with every heavy setting on; needs Playwright. |
| `scripts/serve.mjs` | Serves `wallpaper/` on 127.0.0.1 for a browser; the recorders and the benchmark use it too. |
| `scripts/publish.mjs` | Builds the Workshop upload from `origin/main`, and sends it with SteamCMD. |
| `scripts/check-syntax.mjs` | Syntax check of every module, the first step of `npm run check`. |
| `scripts/soak.mjs` | Runs the soak test's matrix (`tests/soak.mjs`), whole or one case. |
| `scripts/balance.mjs` | Counts who wins by main style, fighter number and team, and how often the boss and the king do, and fails when it is not fair. |
| `scripts/mutate.mjs`, `scripts/mutate-hooks.mjs`, `scripts/mutate-accepted.json` | The mutation runner; its test reporter and coverage; the survivors that need no test, with the reason for each. |
| `scripts/shard.mjs`, `scripts/shard-times.json` | Split the test files into CI's two shards by how long each takes; `--measure` times them again. |
| `tests/` | `node:test` tests: behavior simulations of fights, frames and sound, plus checks that the files agree with each other. |

## Phase status

Published on the Steam Workshop; an update goes up by hand as described under
"Merging, releases and dependency updates". No open phases.
