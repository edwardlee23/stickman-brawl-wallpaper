// The pictures of the settings in README.md, README.zh-TW.md, README.zh-CN.md and
// README.ja.md, recorded
// into docs/images/ by scripts/record-settings.mjs. Each one is a GIF of a few seconds (secs)
// or a still PNG (no secs). Fields:
//   name      file name in docs/images/, without the extension
//   seed      the page's ?seed=, as for demo.gif; scan again after a change to any
//             module of the fight (main.js, fighter.js, ai.js, items.js, rounds.js and others)
//   query     the page's query string (count and mode; sound stays off)
//   props     settings passed to applyUserProperties, as Wallpaper Engine passes them
//   skip      seconds of fight run before the picture, so rounds, items or a knockout come
//   ko        instead of skip: start this many seconds before the first knockout
//   item      instead of skip: start this many seconds before the first item drops, or
//             { kind, lead }: lead seconds before the first item of that kind drops
//   clicks    for Click to blast, [seconds into the clip, x, y] of each click
//   drag      for Drag to throw, the pointer's way as [seconds into the clip, x, y] points: a press at
//             the first, straight on from each to the next, and a release at the last
//   music     feed a bass beat twice a second, as "React to music" hears from the desktop
//   hour      the local time of day, for the Day and night background
//   picture   put a landscape drawn for it where the Picture background's file would be
//   shows     for a GIF, the events its caption in README.md names, which
//             record-settings.mjs --check asserts happen in the clip: moves (move ids that
//             start), fx (effect types drawn), item (a kind that drops and is picked up),
//             launched (at least this many fighters launched by the clicks or the drag), ko (a knockout),
//             replay (a knockout replay that starts to play), hops (at least this many times a
//             fighter goes from one ledge to another), drift (the axes, x and y, that ledges drift on
//             far enough to see with a fighter on them)
//   tiles     several pictures side by side (2 or 4, 4 as a 2 x 2 grid), each with its own
//             fields over the shared ones
// A still is 640 x 360 (each tile of a grid too); a GIF 480 x 270.
const v = x => ({ value: x });
const ALL_STYLES_OFF = { styleboxing: v(false), stylemuaythai: v(false), styletaekwondo: v(false), stylejudo: v(false),
  stylewrestling: v(false), stylesumo: v(false), stylecapoeira: v(false), stylesuper: v(false), stylemagic: v(false), styleninjutsu: v(false) };

export const SHOTS = [
  { name: 'fighters-16', seed: 1, query: '?count=16&mode=ffa', skip: 3 },
  { name: 'teams', seed: 1, query: '?count=8&mode=teams', skip: 3 },
  { name: 'teams-4', seed: 181, query: '?count=12&mode=teams4', skip: 3 },
  { name: 'figure-size', seed: 3, query: '?count=4&mode=ffa', skip: 3,
    tiles: [{ props: { figurescale: v(50) } }, { props: { figurescale: v(200) } }] },
  { name: 'styles-boxing', seed: 119, query: '?count=4&mode=ffa', skip: 4, secs: 5, props: { ...ALL_STYLES_OFF, styleboxing: v(true) },
    shows: { moves: ['bodyhook', 'overhand'] } },
  { name: 'styles-muaythai', seed: 118, query: '?count=4&mode=ffa', skip: 4, secs: 5, props: { ...ALL_STYLES_OFF, stylemuaythai: v(true) },
    shows: { moves: ['clinch', 'flyingknee', 'spinelbow'] } },
  { name: 'styles-taekwondo', seed: 34, query: '?count=4&mode=ffa', skip: 4, secs: 5, props: { ...ALL_STYLES_OFF, styletaekwondo: v(true) },
    shows: { moves: ['narae', 'dolgae', 'flyingside'] } },
  { name: 'styles-judo', seed: 119, query: '?count=4&mode=ffa', skip: 4, secs: 5, props: { ...ALL_STYLES_OFF, stylejudo: v(true) },
    shows: { moves: ['deashibarai', 'haraigoshi', 'tomoenage'] } },
  { name: 'styles-wrestling', seed: 48, query: '?count=4&mode=ffa', skip: 4, secs: 5, props: { ...ALL_STYLES_OFF, stylewrestling: v(true) },
    shows: { moves: ['lariat', 'dropkick', 'bodyslam'] } },
  { name: 'styles-sumo', seed: 10, query: '?count=4&mode=ffa', skip: 4, secs: 5, props: { ...ALL_STYLES_OFF, stylesumo: v(true) },
    shows: { moves: ['tsuppari', 'oshidashi', 'uwatenage'] } },
  { name: 'styles-capoeira', seed: 17, query: '?count=4&mode=ffa', skip: 4, secs: 5, props: { ...ALL_STYLES_OFF, stylecapoeira: v(true) },
    shows: { moves: ['rasteira', 'armada', 'meialua', 'aubatido', 'bananeira'] } },
  { name: 'styles-super', seed: 98, query: '?count=4&mode=ffa', skip: 8, secs: 5, props: { ...ALL_STYLES_OFF, stylesuper: v(true) },
    shows: { moves: ['blast', 'wallrun', 'slam'] } },
  { name: 'styles-magic', seed: 29, query: '?count=4&mode=ffa', skip: 4, secs: 5, props: { ...ALL_STYLES_OFF, stylemagic: v(true) },
    shows: { moves: ['fireball', 'ice', 'whirlwind', 'spikes'], fx: ['wind', 'spike'] } },
  { name: 'styles-ninjutsu', seed: 9, query: '?count=4&mode=ffa', skip: 4, secs: 5, props: { ...ALL_STYLES_OFF, styleninjutsu: v(true) },
    shows: { moves: ['shuriken', 'clones', 'chain', 'flash'], fx: ['chain', 'slash'] } },
  // Each fighter is named after the main style this seed deals it (tests/signature-styles-741.test.mjs)
  { name: 'signature-styles', seed: 1490, query: '?count=4&mode=ffa', skip: 12, secs: 5,
    props: { signaturestyles: v(true), fighternames: v('Specials, Magic, Ninjutsu, Boxing'), figurescale: v(150) },
    shows: { moves: ['slam', 'ice', 'chain', 'hook'] } },
  { name: 'health-and-colors', seed: 1, query: '?count=6&mode=ffa', skip: 3,
    tiles: [{ props: { showhealth: v(true), colorful: v(true) } }, { props: { showhealth: v(false), colorful: v(false) } }] },
  { name: 'reduce-motion-off', seed: 10, query: '?count=6&mode=ffa', skip: 2, secs: 5, props: { reducemotion: v(false) },
    shows: { fx: ['flash'] } },
  { name: 'show-score', seed: 12, query: '?count=4&mode=teams', skip: 75, props: { showscore: v(true) } },
  { name: 'names-headgear', seed: 254, query: '?count=4&mode=ffa', skip: 3,
    props: { fighternames: v('Ann, Bo, Cy, Dee'), headgear: v(true), figurescale: v(160) } },
  { name: 'backgrounds', seed: 8, query: '?count=4&mode=ffa', skip: 3, hour: 21,
    tiles: [{ props: { backgroundtheme: v('dojo') } }, { props: { backgroundtheme: v('rooftop') } },
      { props: { backgroundtheme: v('comic') } }, { props: { backgroundtheme: v('daynight') } }] },
  { name: 'day-and-night', seed: 8, query: '?count=4&mode=ffa', skip: 3, props: { backgroundtheme: v('daynight') },
    tiles: [{ hour: 6 }, { hour: 12 }, { hour: 18 }, { hour: 23 }] },
  { name: 'arena', seed: 6, query: '?count=4&mode=ffa', ko: 1, secs: 4, props: { backgroundtheme: v('arena'), reducemotion: v(false) },
    shows: { ko: true } },
  { name: 'picture', seed: 8, query: '?count=4&mode=ffa', skip: 3, picture: true, props: { backgroundtheme: v('picture'), picturefile: v('landscape.png') },
    tiles: [{ props: { picturebrightness: v(100) } }, { props: { picturebrightness: v(40) } }] },
  { name: 'colors', seed: 8, query: '?count=4&mode=ffa', skip: 3,
    props: { colorful: v(false) },
    tiles: [{ props: { backgroundcolor: v('0.94 0.92 0.86'), linecolor: v('0.1 0.1 0.12') } },
      { props: { backgroundcolor: v('0.05 0.08 0.2'), linecolor: v('1 0.85 0.3') } }] },
  { name: 'slow-motion', seed: 1, query: '?count=2&mode=ffa', ko: 1, secs: 3,
    props: { slowmofinish: v(true), reducemotion: v(false) }, shows: { ko: true } },
  { name: 'knockout-replay', seed: 1, query: '?count=2&mode=ffa', ko: 0.5, secs: 6.5,
    props: { knockoutreplay: v(true), reducemotion: v(false) }, shows: { ko: true, replay: true } },
  { name: 'king', seed: 161, query: '?count=5&mode=ffa', skip: 3, props: { roundrules: v('king') } },
  { name: 'boss', seed: 217, query: '?count=6&mode=ffa', skip: 8, props: { roundrules: v('boss') } },
  { name: 'ladder', seed: 1, query: '?count=5&mode=ffa', skip: 2, secs: 5, props: { roundrules: v('ladder') } },
  { name: 'tournament', seed: 1, query: '?count=6&mode=ffa', ko: 1, secs: 6, props: { roundrules: v('tournament'), showscore: v(true) },
    shows: { ko: true } },
  { name: 'items', seed: 162, query: '?count=4&mode=ffa', item: { kind: 'bomb', lead: 0.3 }, secs: 5, props: { items: v(true) },
    shows: { item: 'bomb', moves: ['bomb'] } },
  { name: 'platforms', seed: 28, query: '?count=6&mode=ffa', skip: 14, secs: 5, props: { platforms: v(true) }, shows: { hops: 3 } },
  { name: 'moving-platforms', seed: 155, query: '?count=6&mode=ffa', skip: 4, secs: 5, props: { platforms: v(true), movingplatforms: v(true) },
    shows: { drift: ['x', 'y'] } },
  { name: 'props', seed: 4, query: '?count=6&mode=ffa', skip: 6, secs: 5, props: { props: v(true), platforms: v(true) },
    shows: { fx: ['planks'] } },
  { name: 'weather', seed: 8, query: '?count=4&mode=ffa', skip: 2, secs: 5, props: { ...ALL_STYLES_OFF, stylemagic: v(true), weather: v('rain') },
    shows: { moves: ['fireball'] } },
  { name: 'music', seed: 1, query: '?count=6&mode=ffa', skip: 2, secs: 4, music: true,
    props: { audioreactive: v(true), audiostrength: v(100), reducemotion: v(false) } },
  { name: 'click-blast', seed: 2, query: '?count=6&mode=ffa', skip: 2, secs: 3, clicks: [[0.5, 920, 410]],
    props: { clickblast: v(true), reducemotion: v(false) }, shows: { launched: 1 } },
  { name: 'drag-throw', seed: 9, query: '?count=6&mode=ffa', skip: 2, secs: 4, drag: [[0.6, 827, 440], [1.2, 400, 200], [2, 380, 200], [2.3, 640, 420]],
    props: { dragthrow: v(true), props: v(true) }, shows: { launched: 1 } },
];
