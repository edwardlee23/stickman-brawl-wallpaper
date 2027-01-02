// Rounds: the round's state, the score board, round rules and the tournament (issue #620)
import { cfg, teamCount, SEED } from './config.js';
import { clamp, mulberry, setFightRand, rand, pick } from './util.js';
import { L, GUARD, lerpPose, VICTORY } from './skeleton.js';
import {
  ctx, SW, SH, dpr, S, worldW, DEPTH, TEAM_COLOR, TEAM_NAME, fighters, setFighters, sparks, fx,
  shots, setShake, setFreeze, setFreezeGap, setSlowmoT, setSlowmoOn, setLastKO, startSlowmo, stats
} from './world.js';
import { WALL, pickDrifts, resetDrift } from './platforms.js';
import { sfx } from './sound.js';
import { Fighter } from './fighter.js';
import { burst } from './shots.js';
import { clearItems } from './items.js';
import { layoutProps } from './props.js';
import { pickWeather } from './weather.js';
import { colorOf, ink, labelOf, TEXT_MIN, lineClear, lineText } from './render.js';
import { replay, replayClear, startReplay, replayTagLeft } from './replay.js';
import { pickScene } from './background.js';

let roundNo = 0;   // Rounds started, which seeds each round's fightRand with SEED
let roundOver = false, roundTimer = 0, roundWinner = null;   // null: a draw
let lastTwo = false;   // Two are left of a round that began with more, and press each other (pressing)
let roundTime = 0;   // Real seconds since the round or bout started or a hit last took health (issue #744)
function setRoundTime(v) { roundTime = v; }

// ---------- Score board ----------
// Wins per side across rounds: per team that has a fighter in teams mode, per fighter number in
// free-for-all.
// Draws are not counted. The tally starts over when the fighter count or mode changes, since
// fighter numbers mean something else then; other settings keep it.
const score = { key: '', wins: [] };
function scoreRound(n) {
  const key = cfg.mode + n;
  if (key !== score.key) { score.key = key; score.wins = new Array(Math.min(teamCount() || n, n)).fill(0); }
}
function scoreWin(w) { if (w) score.wins[teamCount() ? w.team : w.id]++; }
// The score and the bracket as they stood before the round that is over was decided. They are drawn
// until its knockout replay has ended, so they do not give the end away (issue #867)
let undecided = null;
const shownBoard = () => (replay.phase ? undecided : { wins: score.wins, tourney });
// Sets ctx.font to the text font at size px, or smaller where the text would be wider than max.
// Returns the size set
function fitFont(weight, px, text, max) {
  const font = n => weight + ' ' + n + 'px "Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif';
  ctx.font = font(px);
  const w = ctx.measureText(text).width;   // A test's stub canvas may give no number
  if (typeof w === 'number' && w > max) ctx.font = font(px *= max / w);
  return px;
}
// fitFont for a text with names in it, never under TEXT_MIN CSS pixels where a unit is k of them
// (issue #959): text(n) is the text with each name at most n characters long, and names are
// shortened until it fits at that size. With two characters a name left, in a tiny window, it is
// shrunk after all, to stay on the screen. Returns the n to draw.
function fitNames(px, k, text, max) {
  const min = TEXT_MIN / k;
  let n = Infinity;
  while (fitFont('700', Math.max(px, min), text(n), max) < min && n > 2) n = Math.min(n, 13) - 1;   // A name has 12
  return n;
}
// The score line's parts, each [text, color], with names at most n characters long; a gap has no color
function scoreParts(n) {
  const parts = [], { wins } = shownBoard();
  if (teamCount() && wins.length > 2) {
    wins.forEach((w, t) => {
      if (t) parts.push(['  ', null]);
      parts.push([TEAM_NAME[t] + ' ' + w, TEAM_COLOR[t]]);
    });
  } else if (teamCount()) {
    parts.push([TEAM_NAME[0] + ' ' + wins[0], TEAM_COLOR[0]], [' : ', lineText()], [wins[1] + ' ' + TEAM_NAME[1], TEAM_COLOR[1]]);
  } else {
    const top = wins.map((w, id) => ({ w, id })).filter(o => o.w > 0).sort((a, b) => b.w - a.w || a.id - b.id).slice(0, 3);
    for (const o of top) {
      if (parts.length) parts.push(['  ', null]);
      const f = fighters[o.id];
      parts.push([(f ? labelOf(f, n) : '#' + (o.id + 1)) + ' ×' + o.w, f ? colorOf(f, true) : lineText()]);
    }
  }
  return parts;
}
// Draws the score line at the top center: "RED 5 : 3 BLUE" with two teams, "RED 5  BLUE 3  YELLOW 1"
// with more (issue #742), the top three fighters by wins ("#3 ×4  #1 ×2") in free-for-all. Text
// stays language-neutral. The top left corner is where Windows puts the desktop icons (issue
// #728). The line keeps left of where the REPLAY tag is drawn in the top right corner, so it does
// not move when a replay starts: one too long to be centered clear of the tag moves left, and one
// too long for that is shrunk, and its names shortened (fitNames). The bracket sits below it, and
// the win banner lower down.
function drawScore() {
  if (!scoreParts().length) return;
  ctx.globalAlpha = 0.85;
  const right = replayTagLeft() - 8;   // May set ctx.font (a tag in the font), so before the line's own font
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  // Shrunk to fit between the left margin and the REPLAY tag on a narrow screen with long names
  // (issue #249)
  const parts = scoreParts(fitNames(14, S, n => scoreParts(n).map(p => p[0]).join(''), right - 14));
  ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = '#000000';
  let w = 0;
  for (const [text] of parts) { const m = ctx.measureText(text).width; w += typeof m === 'number' ? m : 0; }
  let x = Math.max(14, Math.min(worldW / 2 - w / 2, right - w));
  for (const [text, col] of parts) {
    if (col) { ctx.strokeText(text, x, 24); ctx.fillStyle = col; ctx.fillText(text, x, 24); }
    x += ctx.measureText(text).width;
  }
  ctx.globalAlpha = 1;
}

// ---------- Signature styles (issue #741) ----------
// The order the styles are dealt in, from the seed but not from fightRand: a deal never shifts the fight's numbers
const deck = Object.keys(cfg.styles), deckRand = mulberry((SEED ^ 0x27d4eb2f) >>> 0);
for (let i = deck.length - 1; i > 0; i--) {
  const j = Math.floor(deckRand(0, i + 1));
  [deck[i], deck[j]] = [deck[j], deck[i]];
}
let dealt = [];   // The main style of each fighter number, kept from round to round
// Deals each fighter without a main style that is on the one the fewest have. With fewer than two
// styles on there is nothing to prefer, and nobody has one
function dealStyles() {
  const on = deck.filter(s => cfg.styles[s]);
  if (!cfg.signature || on.length < 2) dealt = [];
  else {
    dealt = fighters.map((_, i) => (on.includes(dealt[i]) ? dealt[i] : null));
    const n = s => dealt.filter(d => d === s).length;
    const fewest = () => on.reduce((a, b) => (n(b) < n(a) ? b : a)), most = () => on.reduce((a, b) => (n(b) > n(a) ? b : a));
    for (let i = 0; i < dealt.length; i++) dealt[i] ??= fewest();
    // A style turned back on takes over from the styles most fighters share
    while (n(most()) - n(fewest()) > 1) dealt[dealt.lastIndexOf(most())] = fewest();
  }
  for (const f of fighters) f.main = dealt[f.id] ?? null;
}

// ---------- Rounds ----------
// Shuffles list in place and returns it, from the round's own random sequence, so a seed gives the same
// order. Fisher-Yates: a sort with a random comparator is biased toward the starting order (issue #311)
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand(0, i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
// Place i of n, from left to right, evenly spread
const placeX = (i, n) => 40 + (worldW - 80) * (i + 0.5) / n;
// Puts the fighters in their teams and places for the round. They go to the teams in turn, those of
// one main style one after another, so each team gets as even a share of every style as the numbers
// allow (issue #997). Where nobody has a main style, they go in the order of their numbers. Styles dealt
// again in mid-round, by a settings change, move nobody: the teams are even again from the next round
function dealTeams(teams) {
  // The teams that play: with fewer fighters than teams, the first ones have one fighter each. Where
  // the fighters do not divide, the first in turn are the larger ones: each round starts with the next
  // team, so that no team is larger more often (issue #996)
  const n = fighters.length, sides = Math.min(teams, n), first = n % sides ? (roundNo - 1) % sides : 0;
  // Of three or four teams the larger ones have the ends of the row below, the best places, so who is
  // in them is drawn anew each round (issue #998). So is who plays with whom where the fighters have main
  // styles, which are not equally strong: the same teams every round let one win all session (issue #1015)
  const row = fighters.slice();
  if (dealt.length || (teams > 2 && n % sides)) shuffle(row);
  const styleAt = f => row.findIndex(o => o.main === f.main);
  const order = row.slice().sort((a, b) => styleAt(a) - styleAt(b));
  for (const [i, f] of order.entries()) f.team = (i + first) % sides;
  if (teams === 2) {
    // Red and blue pair off one-on-one across the whole screen instead of crowding the middle. With
    // Blue first the round is the mirror image, so the one left over stands on its team's side
    const per = Math.ceil(n / 2);
    for (const [i, f] of order.entries()) {
      const pair = Math.floor(i / 2);
      f.x = placeX(first ? per - 1 - pair : pair, per) + (f.team ? 30 : -30);
      f.facing = f.team ? -1 : 1;
    }
    return;
  }
  // Three or four teams take turns, evenly spread, so the neighbors on both sides are enemies (issue
  // #742). Even teams start the row with any of them, uneven ones with a larger one, which has a
  // fighter more to place; each place goes to anyone of its team (issue #998)
  const start = n % sides ? first : Math.floor(rand(0, sides)), waiting = shuffle(fighters.slice());
  for (let i = 0; i < n; i++) {
    const [f] = waiting.splice(waiting.findIndex(o => o.team === (i + start) % sides), 1);
    f.x = placeX(i, n);
    f.facing = i % 2 ? -1 : 1;
  }
}
// ---------- The rule of the round (issue #1030) ----------
// What the fight reads, never cfg.rules: with Random the two differ. Random holds each rule for a stretch
// of rounds, long enough to show what it is: Survival needs a round before it, and a Tournament its
// champion. Only decided rounds count, so a time-out plays its round again.
const STRETCH = { normal: 2, king: 2, boss: 2, ladder: 2, survival: 3, tournament: Infinity };
let rule, roundsLeft;   // roundsLeft: of the stretch, this one included; 0 with any choice but Random
// Sets the rule of the round about to start, while roundOver, fighters and tourney still tell of the one
// before. Returns whether Random begins a stretch. Any other choice draws no random number, so the fight
// a seed gives with it is the same as without Random
function pickRule() {
  if (cfg.rules !== 'random') { rule = cfg.rules; roundsLeft = 0; return false; }
  if (roundOver) roundsLeft--;
  // The others are free-for-all rules, and play as Normal in teams
  const fits = teamCount() ? ['normal', 'survival'] : Object.keys(STRETCH);
  if (roundsLeft > 0 && fits.includes(rule) && (tourney?.champion ?? null) === null) return false;
  // Never the rule just played. The round that stood behind the settings of a start was not: no step gave
  // its fighters joints. roundTime does not tell, as each blow sets it to 0, the last one too (#1064)
  const played = roundOver || fighters.some(f => f.W);
  rule = pick(fits.filter(r => r !== rule || !played));
  roundsLeft = STRETCH[rule];
  return true;
}
// Whether the fighters are on sides (f.team) rather than everyone for itself: in teams, and in a
// Boss round of a free-for-all, one against all the others (issue #936)
const onSides = () => teamCount() > 0 || rule === 'boss';
// decided: the round before ended with a winner or a draw and its banner ran out. Any other
// new round (a time-out, a reset from the settings panel, the first) restores everyone.
function newRound(decided = false) {
  // Each round starts its own sequence, so a round plays the same from its seed however long
  // the banner before it ran, in steps, at this refresh rate and Speed (#619)
  setFightRand(mulberry((SEED ^ Math.imul(++roundNo, 0x9E3779B1)) >>> 0));
  const fresh = pickRule();
  const prev = fighters;
  setFighters([]); sparks.length = 0; fx.length = 0; shots.length = 0;
  clearItems();
  resetDrift();
  roundOver = false; lastTwo = false; roundTime = 0; setShake(0); setFreeze(0); setFreezeGap(0);
  setSlowmoT(-1); setSlowmoOn(null); setLastKO(null);
  replayClear();
  const n = clamp(Math.round(cfg.count), 2, 16);
  scoreRound(n);
  // In free-for-all the places are drawn anew each round: one at the edge has an enemy on one side
  // only, and wins more (issue #998). dealTeams places the teams, and not moved a little at random as
  // here: in a narrow world that could put two teammates side by side
  const teams = teamCount(), places = [...Array(n).keys()];
  if (!teams) shuffle(places);
  for (let i = 0; i < n; i++) {
    const x = placeX(places[i], n) + (teams ? 0 : rand(-10, 10));
    // Hues evenly spread, starting where the three lightness levels (tint in render.js) keep
    // every pair of 2 to 16 fighters apart (issue #727)
    const z = rand(0, DEPTH), hue = (i * 360 / n + 30) % 360;
    const f = new Fighter(i, x, z, 0, hue);   // In no team yet: dealTeams puts it in one
    f.facing = x < worldW / 2 ? 1 : -1;
    fighters.push(f);
  }
  dealStyles();
  if (teams) dealTeams(teams);
  applyRoundRules(prev, decided, fresh);
  pickDrifts();    // Which ledges drift this round (#625)
  layoutProps();   // Broken props come back (#625)
  pickWeather();
  pickScene(roundNo);   // From the round's number, not its random numbers (#1031)
}
// The win banner is built from the winner each frame, so a name, Unique colors or Line color
// changed while it shows is seen at once, as on the name tags and the score (issue #391)
const winnerText = () => !roundWinner ? 'DRAW' : teamCount() ? TEAM_NAME[roundWinner.team] + ' WINS!'
  : labelOf(roundWinner) + (tourney && tourney.champion === roundWinner.id ? ' CHAMPION!' : ' WINS!');
const winnerColor = () => (roundWinner ? colorOf(roundWinner, true) : lineText());
// The fighters in the bout. A throw takes the health at once and the knockout waits for the
// landing: one falling without health is still in while somebody with health is left to fight,
// and out with the last of them, so it cannot win after its thrower goes down (issue #784)
function inBout() {
  const on = fighters.filter(f => f.alive && !ladderQueue.includes(f));   // Those waiting at the sides are not in it
  return on.some(f => f.hp > 0) ? on : [];
}
// The last two of a round that began with more press each other until it is over (issue #1168): with fewer to
// fight, a round was at its quietest where it is decided. Every wait of theirs runs PRESS_PACE times as fast
// (fighter.js), and both alike, so it favors neither. First both hold their next move back for FACE_OFF of
// such a wait, half a second, as they turn to each other. Not under King and Boss, whose health is tuned for
// the fight as it is (#1088), nor under Ladder and Tournament, where every bout is a duel. In teams those
// rules play as Normal does
const FACE_OFF = 2;
const pressing = (bout, sides) => bout.length === 2 && sides.size === 2 && fighters.length > 2 && (teamCount() > 0 || rule === 'normal' || rule === 'survival');
function winSound() { sfx('win', worldW / 2); }
// real: the real time that has passed, which the win banner counts down, like the slow-motion
// finish, so it shows for 4.5 s at any Speed (issue #472), and the round time-out counts up, so
// a stalled round ends after 150 real seconds at any Speed (issue #533). Every hit that takes
// health restarts it (loseHp in hits.js), so a round fought to its end is never cut short,
// however long it takes at a low Speed (issue #744). frame() counts the
// time-out itself and passes real for the banner after the steps; a test or a call without
// it counts game time as real.
function checkRound(dt, real = dt) {
  roundTime += real;
  if (roundOver) { roundTimer -= real; if (roundTimer <= 0) newRound(true); return; }
  // Ladder: after a knockout the next waiting fighters step in before the round is judged, so
  // after a double knockout the next pair fights on. One fighter left waiting then has nobody
  // to fight, and wins nothing for it: the round is a draw.
  ladderStepIn();
  // Tournament: only the two in the match count; the fighters waiting at the sides are not in it
  const bout = inBout();
  const sides = new Set(bout.map(f => (onSides() ? f.team : f.id)));
  if (!lastTwo && pressing(bout, sides)) {
    lastTwo = true;
    for (const f of bout) f.cool = Math.max(f.cool, FACE_OFF);
  }
  if (sides.size <= 1) {
    roundOver = true; roundTimer = 4.5; stats.rounds++;
    let w = bout.find(f => f.hp > 0) ?? null;
    const boss = fighters.find(f => f.boss);
    // Whoever took the boss down wins a Boss round, standing or not, and is the next boss (#936)
    if (boss && w) {
      if (w !== boss) w = boss.hurtBy ?? w;
      bossWins = w === boss ? bossWins + 1 : 0; bossId = w.id;
    }
    roundWinner = w;
    undecided = { wins: score.wins.slice(), tourney: tourney && { ...tourney, rounds: tourney.rounds.map(ms => ms.map(m => ({ ...m }))) } };
    scoreWin(w);
    if (tourney && w) tourneyWin(w.id);
    // Nothing may hurt the winners now: shots still in flight, some from fighters already
    // knocked out, burst where they are
    for (const s of shots) burst(s);
    shots.length = 0;
    startSlowmo();
    startReplay();
    if (!replay.phase) winSound();   // Else replayClear() plays it, with the banner, so it does not give the end away (#957)
  } else if (roundTime > 150) {
    newRound();
  }
}

// Round rules (issue #89). Normal changes nothing. King: one fighter a round has a crown
// and health by the number it faces (issue #967), and everyone else targets it first. Ladder: two fighters fight at a time
// while the rest wait at the sides cheering; the winner stays and the next steps in. Survival:
// a round's winners keep their health into the next round, unless below 15% (carryHealth). Tournament: a
// single-elimination bracket, one match a round (see tourneyNew). Boss: one fighter against all the
// others (issue #936). King, Boss, Ladder and Tournament are free-for-all rules: in teams mode they
// behave like Normal.
let ladderQueue = [], lastKing = -1, bossId = -1, bossWins = 0, tourney = null;
// A king's health in a crowd, and how much less it has in a small one, by the square of the number of
// fighters. Found by simulation, so that it wins about a third of its rounds with 2 to 16 of them. It
// levels off, as the others crowding round the king hurt each other too; against one, who has nobody
// else to hurt it, the king has 75, less than the other's 100, since an even fight is half the rounds (issue #967).
const KING_HP = 315, KING_HP_LESS = 960;
// A boss's health against one other fighter, and what each one more adds to its health and to how
// hard it hits, less for each as the crowd grows (crowd ** BOSS_CROWD). Found by simulation, so that it
// wins about half of its rounds against 1 to 15 others: against one, 70 health is made up for by its
// pace and by the hits it shrugs off (BOSS_PACE in fighter.js, BOSS_POISE in hits.js). That holds with every style
// on; with only martial arts, say, it would win nearly every round, so each round it wins in a row
// (bossWins) leaves it BOSS_WEAR of its strength, until the others can take it down (issue #949).
const BOSS_HP = 70, BOSS_HP_MORE = 150, BOSS_MIGHT_MORE = 1, BOSS_CROWD = 0.86, BOSS_WEAR = 0.8;
// Survival's health from the round before (prev). In teams the fighters may have changed color, and
// the wounds stay with the color that won, which is the winner a viewer sees (issue #1016): a fighter
// still in it keeps its own, and those new to it take over the others' (or, for want of anyone new, a
// mate back at full health does). A team smaller than before may have no room for the last of them. In
// free-for-all everyone is in team 0, so each keeps its own
function carryHealth(prev) {
  const wounded = prev.filter(o => o.alive && o.hp / o.maxHp >= 0.15);
  const moved = ({ id }) => prev[id].team !== fighters[id].team;
  const heirs = fighters.filter(f => f.team === wounded[0]?.team).sort((a, b) => moved(b) - moved(a));
  for (const o of wounded.sort((a, b) => moved(a) - moved(b))) {
    const own = heirs.indexOf(fighters[o.id]), [f] = heirs.splice(Math.max(own, 0), 1);
    if (f) f.hp = o.hp / o.maxHp * f.maxHp;
  }
}
// fresh: Random begins a stretch of the rule, which takes over nothing from the rounds before
function applyRoundRules(prev, decided, fresh) {
  ladderQueue = [];
  if (rule !== 'tournament' || teamCount()) tourney = null;
  if (rule !== 'boss' || teamCount()) bossWins = 0;   // A round of any other kind ends its wins in a row (#1118)
  if (rule === 'survival' && decided && !fresh && prev.length === fighters.length) carryHealth(prev);
  if (teamCount()) return;
  if (rule === 'king') {
    // A new king each round where there is a choice
    const k = pick(fighters.filter(f => f.id !== lastKing));
    k.king = true; k.maxHp = k.hp = KING_HP - KING_HP_LESS / fighters.length ** 2; lastKing = k.id;
  } else if (rule === 'boss') {
    // The one who won the last Boss round (checkRound), so a boss that wins stays; a round cut short keeps its boss.
    // A stretch of Random's begins with anyone but the winner of the one before
    const stays = fresh ? undefined : fighters[bossId];
    if (!stays) bossWins = 0;
    const b = stays ?? pick(fighters.filter(f => f.id !== bossId)), crowd = (fighters.length - 2) ** BOSS_CROWD, wear = BOSS_WEAR ** bossWins;
    b.boss = true; bossId = b.id;
    b.maxHp = b.hp = (BOSS_HP + BOSS_HP_MORE * crowd) * wear; b.might = 1 + BOSS_MIGHT_MORE * crowd * wear;
    for (const f of fighters) f.team = f === b ? 0 : 1;
  } else if (rule === 'ladder') {
    const order = shuffle(fighters.slice()), [a, b] = order;
    a.x = worldW * 0.4; b.x = worldW * 0.6; a.facing = 1; b.facing = -1;
    // The rest wait at the sides, alternating left and right, facing the middle
    const rest = order.slice(2);
    for (const f of rest) { f.setState('wait'); ladderQueue.push(f); }
    layoutWaiting(rest.filter((f, j) => j % 2 === 0), rest.filter((f, j) => j % 2));
  } else if (rule === 'tournament') {
    // A new tournament for a new Fighters count (the numbers in the bracket mean other fighters
    // then) and after a champion; any other new round plays the next match, or the one a draw,
    // a time-out or a settings change cut short again
    if (!tourney || tourney.n !== fighters.length || tourney.champion !== null) tourney = tourneyNew(fighters.length);
    const m = tourneyNext(tourney);
    const a = fighters[m.a], b = fighters[m.b];
    a.x = worldW * 0.4; b.x = worldW * 0.6; a.facing = 1; b.facing = -1;
    // The rest wait at the sides as under Ladder, those still in the bracket nearest the bout in
    // the order they fight, then those knocked out of it. Nobody steps in: the match is the round
    const out = tourneyOut();
    const order = tourney.rounds.flat().flatMap(o => [o.a, o.b]).filter(id => id !== null && id !== m.a && id !== m.b);
    const rest = [...new Set([...order.filter(id => !out.has(id)), ...order.filter(id => out.has(id))])].map(id => fighters[id]);
    for (const f of rest) { f.setState('wait'); ladderQueue.push(f); }
    layoutWaiting(rest.filter((f, j) => j % 2 === 0), rest.filter((f, j) => j % 2));
  }
}

// ---------- Tournament (issue #623) ----------
// tourney: { n, size, rounds, champion }. rounds[r] lists round r's matches { a, b, w }: the ids
// of its two fighters (null for a slot not yet decided, or a bye's empty slot) and of its winner
// (null until played). size is the bracket's width, n rounded up to a power of two; its first
// round has size - n byes, spread over the bracket so two byes meet as late as they can. The
// winner of match k moves on to match k >> 1 of the next round.
function tourneyNew(n) {
  const size = 2 ** Math.ceil(Math.log2(n)), half = size / 2;
  const order = shuffle([...Array(n).keys()]);   // From the round's own numbers, so a seed draws the same bracket
  // The byes go to the first-round matches in bit-reversed order (0, half / 2, half / 4, ...)
  const bits = Math.log2(half), rev = k => { let r = 0; for (let b = 0; b < bits; b++) r |= ((k >> b) & 1) << (bits - 1 - b); return r; };
  const bye = new Set([...Array(half).keys()].map(rev).slice(0, size - n));
  const rounds = [];
  for (let m = half; m >= 1; m /= 2) rounds.push(Array.from({ length: m }, () => ({ a: null, b: null, w: null })));
  const t = { n, size, rounds, champion: null };
  let i = 0;
  rounds[0].forEach((m, k) => { m.a = order[i++]; if (!bye.has(k)) m.b = order[i++]; });
  rounds[0].forEach((m, k) => { if (m.b === null) tourneyAdvance(t, 0, k, m.a); });
  return t;
}
// Match k of round r won by id: the winner moves on, or is the champion after the final
function tourneyAdvance(t, r, k, id) {
  t.rounds[r][k].w = id;
  if (r + 1 < t.rounds.length) t.rounds[r + 1][k >> 1][k & 1 ? 'b' : 'a'] = id;
  else t.champion = id;
}
// The match to play now: the first with both fighters and no winner, round by round
function tourneyNext(t) {
  for (const ms of t.rounds) for (const m of ms) if (m.w === null && m.a !== null && m.b !== null) return m;
  return null;
}
function tourneyWin(id) {
  const m = tourneyNext(tourney);
  if (!m || (m.a !== id && m.b !== id)) return;
  const r = tourney.rounds.findIndex(ms => ms.includes(m));
  tourneyAdvance(tourney, r, tourney.rounds[r].indexOf(m), id);
}
// The fighters a match has knocked out of the bracket
function tourneyOut() {
  const out = new Set();
  for (const m of tourney.rounds.flat()) if (m.w !== null && m.b !== null) out.add(m.w === m.a ? m.b : m.a);
  return out;
}
// The bracket drawn with Show score, in its own units: a row of BR_ROW a first-round slot, a
// column of BR_COL a round, and one more for the champion. It is sized by the screen's height,
// as a figure at 100% is, so a Figure size does not crowd the corner with it, and shrunk to at
// most 40% of the screen's width and 45% of its height. It sits in the top right corner, below
// the score line and the REPLAY tag. Returns its scale k and its box, in CSS pixels.
const BR_ROW = 12, BR_COL = 42, BR_PAD = 4;
function bracketBox() {
  if (!tourney) return null;
  const uw = BR_COL * (tourney.rounds.length + 1) + 2 * BR_PAD, uh = BR_ROW * tourney.size + 2 * BR_PAD;
  const k = Math.min(SH / 540, SW * 0.4 / uw, SH * 0.45 / uh);
  const w = uw * k, h = uh * k;
  return { k, x: SW - w - 8 * k, y: Math.min(34 * S, SH - h), w, h };
}
// Who has won and who fights next: each round's slots in a column, joined to the match they
// move on to; the two in the match being fought on bright lines, those knocked out faded.
// Lines in the Line color, darkened or lightened until the faint ones stand 3:1 on the backdrop
// (issue #748), and names in the fighters' colors outlined in black, as the score, read on a light
// background and a dark one.
function drawBracket(ox, oy) {
  const g = bracketBox();
  if (!g) return;
  const t = shownBoard().tourney, R = t.rounds.length, now = roundOver && !replay.phase ? null : tourneyNext(t);
  ctx.setTransform(dpr * g.k, 0, 0, dpr * g.k, (g.x + ox + BR_PAD * g.k) * dpr, (g.y + oy + BR_PAD * g.k) * dpr);
  // The line under slot j of column r (column R: the champion), and who is in it
  const lineY = (r, j) => (j * 2 ** r + (2 ** r - 1) / 2) * BR_ROW + BR_ROW - 0.5;
  const slot = (r, j) => (r === R ? t.champion : t.rounds[r][j >> 1][j & 1 ? 'b' : 'a']);
  const inNow = (r, j) => r < R && now === t.rounds[r][j >> 1];
  ctx.lineCap = 'round'; ctx.strokeStyle = lineClear(0.45);
  for (let r = 0; r < R; r++) {
    const n = t.size / 2 ** r, x = r * BR_COL, xe = x + BR_COL - 4;
    for (let j = 0; j < n; j += 2) {
      const bye = r === 0 && t.rounds[0][j >> 1].b === null;
      const y1 = lineY(r, j), y2 = lineY(r, j + 1), ym = lineY(r + 1, j >> 1);
      ctx.globalAlpha = inNow(r, j) ? 1 : 0.45; ctx.lineWidth = inNow(r, j) ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(x, y1); ctx.lineTo(xe, y1);
      if (bye) ctx.lineTo(xe, ym);
      else { ctx.moveTo(x, y2); ctx.lineTo(xe, y2); ctx.moveTo(xe, y1); ctx.lineTo(xe, y2); }
      ctx.moveTo(xe, ym); ctx.lineTo(x + BR_COL, ym);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 0.45; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(R * BR_COL, lineY(R, 0)); ctx.lineTo(R * BR_COL + BR_COL - 4, lineY(R, 0)); ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  for (let r = 0; r <= R; r++) {
    const n = r === R ? 1 : t.size / 2 ** r;
    for (let j = 0; j < n; j++) {
      const id = slot(r, j);
      if (id === null) continue;
      const f = fighters.find(o => o.id === id), label = n => (f ? labelOf(f, n) : '#' + (id + 1));
      const text = label(fitNames(r === R ? 11 : 9.5, g.k, label, BR_COL - 6));
      // Faded where this slot's match knocked its fighter out
      const lost = r < R && t.rounds[r][j >> 1].w !== null && t.rounds[r][j >> 1].w !== id;
      ctx.globalAlpha = lost ? 0.35 : inNow(r, j) || r === R ? 1 : 0.85;
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#000000'; ctx.strokeText(text, r * BR_COL + 1, lineY(r, j) - 2);
      ctx.fillStyle = f ? colorOf(f, true) : lineText(); ctx.fillText(text, r * BR_COL + 1, lineY(r, j) - 2);
    }
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(dpr * S, 0, 0, dpr * S, ox * dpr, oy * dpr);
}
// Ladder's waiting rows, left and right, each listed from the bout outward: in queue order, so the
// next in line stands nearest the bout and does not walk through the others to step in (issue #592).
// A side's row runs from the edge to 30 short of the bout, packed tighter when it would not fit
// (issue #171).
function layoutWaiting(left, right) {
  const per = Math.max(left.length, right.length), near = Math.max(WALL, worldW * 0.4 - 30);
  const from = clamp(near - 24 * (per - 1), WALL, 30), step = per > 1 ? Math.min(24, (near - from) / (per - 1)) : 0;
  left.forEach((f, k) => { f.x = from + (left.length - 1 - k) * step; f.facing = 1; });
  right.forEach((f, k) => { f.x = worldW - from - (right.length - 1 - k) * step; f.facing = -1; });
}
// Who a fighter must target under the round rules, or undefined to pick as usual
function ruleTarget(me) {
  if (teamCount()) return undefined;
  if (rule === 'king') {
    const k = fighters.find(f => f.king && f.alive && f.state !== 'grabbed');   // Held by the pointer, it is out of reach (#1063)
    return k && k !== me ? k : undefined;
  }
  if (rule === 'ladder' || rule === 'tournament') return fighters.find(f => f !== me && f.alive && f.state !== 'wait' && f.state !== 'grabbed') ?? null;
  return undefined;
}
// Ladder: waiting fighters cheer, and the next steps in whenever fewer than two are fighting
function roundRulesStep() {
  if (!ladderQueue.length) return;
  // In Ladder only a draw ends a round with fighters still waiting (see checkRound); in Tournament
  // most matches do (#623). They stand in guard until the next round, neither cheering nor
  // stepping in (issue #313)
  if (roundOver) { for (const f of ladderQueue) Object.assign(f.pose, GUARD); return; }
  for (const f of ladderQueue) lerpPose(GUARD, VICTORY, 0.5 + 0.5 * Math.sin(f.time * 5 + f.id), f.pose);
  ladderStepIn();
}
function ladderStepIn() {
  if (tourney) return;   // A tournament's match is the round: nobody steps in after it
  let active = inBout().length;
  // One left waiting after a double knockout stays waiting: stepped in, it would strike the
  // victory pose under the DRAW banner (#313)
  if (!active && ladderQueue.length < 2) return;
  while (active < 2 && ladderQueue.length) {
    const f = ladderQueue.shift();
    if (!f.alive || f.state !== 'wait') continue;
    f.setState('idle'); f.cool = rand(0.3, 0.8); f.target = null; f.retarget = 0;
    active++;
    roundTime = 0;   // Each bout gets the full time before the round times out
  }
}
// Drawn at the king's alpha, so it fades with the body in a teleport or smoke escape. It sits
// on top of the head as the head is turned, along the neck, so an upside-down king (launched
// or thrown) wears it below the head rather than over the neck (issue #250)
function drawCrown(J, alpha, g) {
  const h = J.head, dx = h.x - J.sh.x, dy = h.y - J.sh.y, d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d;   // From the neck up through the head
  const x = h.x + ux * (L.head + 1), y = h.y + uy * (L.head + 1);
  g.globalAlpha = alpha; g.fillStyle = '#ffd43b'; g.lineWidth = 1;
  g.strokeStyle = ink('#b8860b');   // The outline shows the gold on any plain background (#852)
  g.beginPath();
  // a across the head, b up it: on an upright head, along x and against y as before
  for (const [a, b] of [[-7, 0], [-7, -7], [-3.5, -3], [0, -8], [3.5, -3], [7, -7], [7, 0]]) g.lineTo(x - uy * a - ux * b, y + ux * a - uy * b);
  g.closePath(); g.fill(); g.stroke();
  g.globalAlpha = 1;
}
// A boss's horns (issue #936), one curving up from each side of the head; placed and faded as the
// crown is, and no higher, so the health bar stays clear of them
function drawHorns(J, alpha, g) {
  const h = J.head, dx = h.x - J.sh.x, dy = h.y - J.sh.y, d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d;
  const x = h.x + ux * (L.head + 1), y = h.y + uy * (L.head + 1);
  const at = (a, b) => [x - uy * a - ux * b, y + ux * a - uy * b];
  g.globalAlpha = alpha; g.fillStyle = '#ff5a4d'; g.lineWidth = 1;
  g.strokeStyle = ink('#8f1d14');
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(...at(s * 2.5, 0.5));
    g.quadraticCurveTo(...at(s * 8, -1), ...at(s * 9, -7));
    g.quadraticCurveTo(...at(s * 13, 1), ...at(s * 7, 4.5));
    g.closePath(); g.fill(); g.stroke();
  }
  g.globalAlpha = 1;
}

export {
  roundOver, lastTwo, roundTimer, roundTime, setRoundTime, score, fitFont, drawScore, newRound, winnerText,
  winnerColor, winSound, checkRound, dealStyles, ladderQueue, tourney, bracketBox, drawBracket, layoutWaiting,
  ruleTarget, roundRulesStep, drawCrown, drawHorns, onSides
};
