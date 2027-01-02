# Stickman Brawl 火柴人格鬥

[![CI](https://github.com/edwardlee23/stickman-brawl-wallpaper/actions/workflows/ci.yml/badge.svg)](https://github.com/edwardlee23/stickman-brawl-wallpaper/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

English | [繁體中文](README.zh-TW.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

A comic-style stickman brawl for [Wallpaper Engine](https://www.wallpaperengine.io/).
Fighters mix boxing, Muay Thai, taekwondo, judo, wrestling, sumo and capoeira
with comic specials (energy blasts, wall running, and hits that slam them into walls),
magic (fireballs, lightning strikes, ice shards that freeze the target,
whirlwinds, stone spikes, and shields that stop a hit) and ninjutsu: shuriken,
shadow clones, a weighted chain, a dash straight through the enemy, smoke escapes,
and a log left behind to take a hit. A punch or kick that lands can run
straight on into the next, in combos of two or three strikes. Two strikes that
meet in mid-air knock both fighters back, and a block made in time turns a
strike aside and hits straight back. Fighters also circle and hold each other
at arm's length before rushing in, and in a big crowd those with no room at their
target hold off until there is some. A knockout turns
the loser into a ragdoll, and a new round starts when one side is left. The last
two of a bigger round go at each other harder until it is decided. Each
fighter makes an entrance as a round starts (a drop from above, a run, a
cartwheel, a column of light, a puff of smoke), and only fades in with "Reduce
flashing and screen shake" on, as it is by default.

![Six fighters brawling in free-for-all mode](demo.gif)

## Install

Subscribe to it on the
[Steam Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3845187060),
and Wallpaper Engine downloads it.

To run it from this repository instead:

1. Download or clone this repository.
2. In Wallpaper Engine, choose **Open Wallpaper → Open from File** and pick
   `wallpaper/project.json`. The `wallpaper/` folder holds only the files the
   wallpaper needs, so a Workshop upload from it leaves out the rest of the
   repository.

## Settings

The settings panel is available in English, Traditional Chinese, Simplified
Chinese and Japanese. The pictures below come from the wallpaper itself; see
[AGENTS.md](AGENTS.md) for how they are recorded.

### Fighters, mode, speed and size

The panel sets the number of fighters (2 to 16), "Free-for-all", "Red vs
Blue", "3 teams" or "4 teams" (red, blue, yellow and green), the game speed,
and the figure size (50% to 200%). With fewer fighters than teams, only the
teams that have a fighter play. When the teams cannot be even, others are the
larger ones each round.

![Sixteen fighters in free-for-all](docs/images/fighters-16.png)
![Eight fighters in red vs blue teams](docs/images/teams.png)
![Twelve fighters in four teams](docs/images/teams-4.png)

![Figure size 50% on the left, 200% on the right](docs/images/figure-size.png)

### Fighting styles

Each of the ten styles can be turned off: boxing, Muay Thai, taekwondo,
judo, wrestling, sumo, capoeira, specials, magic and ninjutsu. With every style
turned off, fighters use all seven martial-arts styles, without the specials,
magic or ninjutsu. They also do so with magic alone when the screen is too narrow
for a spell, as a slim upright window can be at 200% figure size. Boxing
dips for a hook into the ribs that doubles a body over, its head down for the next punch,
and loops an overhand over the guard. Muay Thai takes hold behind the neck, drives two knees
into the body and shoves it away, leaps in knee first, and spins round behind an
elbow. Taekwondo kicks
from the air: twice in one jump, one leg after the other, at the head out of a full
turn, or after a run, flying in behind one straight leg. Judo takes hold
and throws: over the shoulder, over the hip with a leg swept up behind, or over a
thrower who drops onto its back, and sweeps a foot away from under a body.
Wrestling runs in with a stretched arm, kicks with both feet and lands on its
back, and lifts a body overhead to slam it down. Sumo fights
low and heavy: slap barrages, a charge, a stomp that shakes the floor, a belt throw, and shoves that drive a body out toward the
wall or off its ledge. Capoeira turns the body over: a sweep of the legs from a
crouch, a headbutt, spinning kicks, one with a hand on the floor, and kicks out
of a cartwheel and a handstand. Magic sends a whirlwind along the floor, which takes a
body up, turns it round and throws it out at the top, and drives stone spikes up
under an enemy, who is safe in a jump. Ninjutsu catches an enemy on a chain and pulls it
into a kick, and dashes right through it, the cut landing once the dasher stands behind. Below, boxing only, Muay Thai only, taekwondo only, judo only, wrestling only, sumo only,
capoeira only, specials only, magic only and ninjutsu only.

![Boxing only: hooks to the body and overhands](docs/images/styles-boxing.gif)
![Muay Thai only: clinches with knees, flying knees and spinning elbows](docs/images/styles-muaythai.gif)
![Taekwondo only: double kicks, tornado kicks and flying side kicks](docs/images/styles-taekwondo.gif)
![Judo only: hip throws, throws from the back and foot sweeps](docs/images/styles-judo.gif)
![Wrestling only: running arms, dropkicks and body slams](docs/images/styles-wrestling.gif)
![Sumo only: slap barrages, shoves and belt throws](docs/images/styles-sumo.gif)
![Capoeira only: sweeps, spinning kicks and kicks from the hands](docs/images/styles-capoeira.gif)
![Specials only: energy blasts, wall runs and slams](docs/images/styles-super.gif)
![Magic only: fireballs, ice, whirlwinds and stone spikes](docs/images/styles-magic.gif)
![Ninjutsu only: shuriken, shadow clones, the chain and the dash through](docs/images/styles-ninjutsu.gif)

### Signature styles

"Signature styles" (off by default) gives each fighter a main style of its own,
one of those turned on, and has it pick that style's moves much more often. It
still uses the other styles, so it is not helpless at a distance. Specials are
the exception, as they are the strongest moves: a fighter with them as its main
style uses them about as often as without the setting, and the others use them
less, so that every main style wins about as often. The styles are dealt out so
that as few fighters as possible share one, and a fighter keeps its style from
round to round. When a style is turned off, the fighters who had it get another.
In teams, each team gets as even a share of the styles as the numbers allow, and
who plays with whom is drawn anew each round. With only one style on, or none,
it changes nothing. Each main style also has a stance of its own, so you can
tell a fighter's style before it strikes: Sumo squats wide with its arms spread,
Boxing keeps both fists at the chin, Taekwondo bounces side on, Muay Thai stands
tall with high hands, Judo and Wrestling reach forward, one upright and one bent
low, Capoeira sways over a leg stretched far back, Ninjutsu crouches with one
hand behind, Specials holds an open hand out in front, and Magic raises one.
Below, each fighter is named after its main style.

![Four fighters named after their main styles, each fighting in its own](docs/images/signature-styles.gif)

### Health bars and colors

"Show health bars" draws a bar over each fighter, and "Unique color per
fighter in free-for-all" gives each fighter its own color. Below, both on, then both
off.

![Health bars and fighter colors on the left, both off on the right](docs/images/health-and-colors.png)

### Reduce flashing and screen shake

"Reduce flashing and screen shake" is on by default: it hides the
full-screen white flash of energy beams and lightning, the speed lines of big
hits and dashes, stops the screen shaking, and makes the shake of a fighter
that is hit smaller. Turn it off for the full comic look, as below.

![The full comic look with flashes, speed lines and screen shake](docs/images/reduce-motion-off.gif)

### Show score

"Show score" (off by default) keeps a running tally of round wins at the top
center of the screen, clear of the desktop icons: `RED 5 : 3 BLUE` in "Red vs
Blue", `RED 5  BLUE 3  YELLOW 1  GREEN 0` with four teams, or the top three
fighters as `#3 ×4  #1 ×2` in free-for-all. Draws are not counted, and the tally
starts over when the number of fighters or the mode changes, and when the
wallpaper is loaded again, for example after a restart of the computer.

![The score at the top center after a red win](docs/images/show-score.png)

### Fighter names and head gear

"Fighter names (comma-separated)" gives the names to fighters in order
(`Ann, Bo, Cy`): a named fighter shows its name above its health bar and, in
free-for-all, in the win text (`ANN WINS!`). Names are cut to 12 characters,
and an empty entry keeps `#n`. "Head gear (headbands, masks, caps, topknots)"
gives each fighter a headband, ninja mask, cap or topknot, the same one every
round. With "Signature styles" on, it goes with the main style: a topknot for
Sumo and Judo, a mask for Ninjutsu and Wrestling, a cap for Capoeira and Magic,
and a headband for the others. Both are off by default.

![Fighters named Ann, Bo, Cy and Dee, wearing head gear](docs/images/names-headgear.png)

### Background

"Background" draws a dark scene behind the fight in place of the flat
background color: a dojo, a rooftop at night, comic halftone dots, a sky
that follows the local clock from dawn to night, or an open-air arena. All of these are drawn in
code. "Picture" shows a picture of your own instead. The default, "Plain
(background color)", keeps the flat color.

![Dojo, rooftop, comic and day and night backgrounds](docs/images/backgrounds.png)

The day and night sky at 6:00, 12:00, 18:00 and 23:00:

![The day and night background at dawn, noon, dusk and night](docs/images/day-and-night.png)

In the "Arena" a crowd watches from three tiers: it jumps up at a knockout,
stirs at a launch or a wall slam, and goes on cheering under the win text.
With "Reduce flashing and screen shake" on, as it is by default, it jumps lower and slower.

![The arena's crowd jumping up at a knockout](docs/images/arena.gif)

"Picture" shows a picture of your own: choose it with "Picture file". It fills the screen,
cut at the edges where its shape differs, and is darkened so that the fighters stand out over any
picture. "Picture brightness (%)" darkens it further. With no picture chosen, or one that cannot be
read, the flat background color is shown.

![A picture as the background, at full brightness on the left and at 40% on the right](docs/images/picture.png)

"Random every 3 rounds" shows one of the five drawn scenes, and every third round fades to another.
The five take turns, in an order that changes.

### Background and line colors

With "Plain (background color)", "Background color" sets the flat background.
"Line color" sets the color of the lines with every background; with "Unique
color per fighter in free-for-all" off, the fighters are drawn in the line
color too. A line color too close to the background to be seen is drawn darker
or lighter.

![A light background with dark lines, and a navy background with yellow lines](docs/images/colors.png)

### Slow-motion finish

"Slow-motion finish" (off by default) slows the fight to a quarter speed for
about a second when the knockout that ends a round lands, and zooms in on the
fighter knocked out. With "Reduce flashing and screen shake" on, the fight
still slows but the view does not move.

![A knockout in slow motion, zoomed in](docs/images/slow-motion.gif)

### Knockout replay

"Knockout replay" (off by default) plays the last two and a half seconds of game
time of a round that ends on a knockout again, at half the normal game speed,
taking about 5 seconds whatever the "Speed (%)" setting, before the win banner:
the knockout and a moment after it, zoomed in toward the fighter knocked out and
marked REPLAY. The fight then goes on from where it stood. It works with or
without "Slow-motion finish". With "Reduce flashing and screen shake" on, the
replay has no zoom and no shake.

![A knockout played again at half speed, marked REPLAY](docs/images/knockout-replay.gif)

### Round rules

"Round rules" varies the rounds; "Normal", the default, plays them as before.
"King" gives one fighter a round a crown, and everyone else goes after it first;
its health goes by the number of fighters: three quarters of the usual with two,
about three times it with many. "Boss" sets one fighter against all the others, who fight
on one side and never hurt each other. The boss has horns and heavier lines, and
the more it faces, the more health it has and the harder it hits; it shrugs most
hits off, and the others go in a few at a time. A boss that wins stays the boss,
but each round it wins in a row leaves it weaker; whoever knocks it out wins the
round and is the next one, at full strength.
"Ladder" turns a free-for-all into one-on-one fights: the
rest wait at the sides cheering, the winner stays and the next steps in. After
a double knockout the next two step in; if only one is left waiting, it has
nobody to fight and the round is a draw.
"Survival" lets a round's winners keep their health into the next round, unless
it is below 15%; in teams the lost health stays with the color that won. A round
that times out, or that a settings change starts over, restores everyone.
"Tournament" draws the fighters into a single-elimination bracket at random.
Each match is one-on-one while the rest wait at the sides, and its winner moves
on; when the count is not a power of two, some fighters get a bye through the
first round. The last winner is the champion (`#3 CHAMPION!`), and a new
tournament is drawn. A match that ends in a double knockout or times out is
fought again, and a new "Fighters" count starts a new tournament. With "Show
score" on, a small bracket in the top right corner shows who has won and who
fights next.
"King", "Boss", "Ladder" and "Tournament" apply to free-for-all only; in "Red vs Blue",
"3 teams" and "4 teams" they play as "Normal". A tournament of two teams would
be a single match, and Wallpaper Engine cannot hide one choice of a list, so
"Tournament" stays in the list there.
"Random" plays one of these rules for a while, then draws another: two rounds of
"Normal", "King", "Boss" or "Ladder", three of "Survival", or a "Tournament" up to
its champion. A round that times out is played again and does not count, and the
score goes on. In teams it switches between "Normal" and "Survival".

![King: the crowned fighter everyone goes after first](docs/images/king.png)
![Boss: one fighter with horns against all the others](docs/images/boss.png)
![Ladder: two fight while the rest cheer at the sides](docs/images/ladder.gif)
![Tournament: a match won, and the bracket in the corner moving its winner on](docs/images/tournament.gif)

### Items

"Items (staff, boomerang, heart, bomb, hammer)" (off by default) drops one of
the five from the top of the screen every 8 to 15 seconds, at most two at a
time, and fighters with no enemy close walk over to pick them up. A staff
makes its holder's next three strikes reach farther and hit harder, a
boomerang is thrown once and flies out and back (a block or shield stops it),
and a heart restores 30% health. A bomb is lobbed at an enemy, burns down its
fuse where it lands, and throws everyone near it outward, its thrower and
teammates too; it breaks crates and barrels, and those who see it land may
jump back in time. A hammer makes its holder's next two strikes slow swings
that knock whoever they hit flying; an enemy too close for one still gets a
bare punch or kick. Nobody picks items up once a
round is decided, and they vanish as the next one starts. A staff or a hammer
follows the style switches: with boxing, Muay Thai and taekwondo all off,
unless every style is off, fighters leave it on the floor and one they hold
disappears, and its strikes keep the style of the kicks and punches they replace.

![A bomb drops, and a fighter picks it up and throws it](docs/images/items.gif)

### Floating platforms

"Floating platforms" adds two or three thin ledges above the floor. The middle
one needs a wide world: a 16:9 screen at 100% figure size has three, while a
narrow world, from a 5:4 or portrait screen or a large figure size, has only
the two side ledges, set lower at large figure sizes. In a very narrow one,
such as an ultrawide screen turned upright at 200%, those would be too short to
fight on, so it has none. Fighters land on them, walk off their edges, and jump
up or drop down to reach an opponent on another level. Slams, dives and wall-run leaps land on a ledge too, and a
slam's shockwave hits the fighters on the ledge it lands on, not those on the
floor below, and one landing on the floor does not reach those on a ledge. A ledge stops a
bomb's blast the same way.
Shots and energy beams coming down stop at a ledge, as lightning does, while
those fired from below pass up through it. With Items on too, an item can
land on a ledge, and fighters standing on that ledge pick it up; one lying
there does not count toward the two at a time, but each ledge holds one at
most. It is off by default.

![Fighters jumping between three floating ledges](docs/images/platforms.gif)

### Moving platforms

"Moving platforms" (off by default, offered with "Floating platforms" on)
makes some of the ledges drift slowly up and down or side to side, a new set
each round. A ledge carries whoever stands or lies on it, and the items,
props and cracks on it. It drifts only as far as keeps it clear of the side
walls, the top of the screen and the other ledges, so it never pushes anyone
into a wall or off screen. Fighters jump at a moving ledge where it will be
when they get there. A world with no room for a ledge to drift (a portrait
screen at a large figure size) keeps its ledges still.

![Fighters on ledges that drift up and down and side to side](docs/images/moving-platforms.gif)

### Props

"Props (breakable crates and barrels)" (off by default) stands two or three
wooden crates and barrels on the floor and, with "Floating platforms" on, one
on most wide ledges. Fighters step round them, to the front or the back, but a
fighter thrown, knocked flying or knocked out into one smashes it to planks.
A fireball or an energy blast stops at a prop and breaks it, as an energy beam
breaks every prop it passes; a shuriken, an ice shard or a boomerang stops at
one and cracks it, and the next one breaks it. An item that drops over a prop
lands beside it. Broken props come back at the start of each round.

![Crates and barrels on the floor and on the ledges, one smashed in the fight](docs/images/props.gif)

### Weather

"Weather" (off by default) brings rain or snow down over the backdrop, behind
the fight; "Random each round" picks rain or snow at the start of each round.
Each changes the fight a little: in rain a fireball burns paler and does less
damage, and in snow a fighter knocked back slides a shorter way. Rain and snow
never flash, with "Reduce flashing and screen shake" on they do not shake
either, and they read on a light Background color and on every background.
The Dojo is a room, so there they fall only behind its windows; they change
the fight there just the same.

![Rain falling over a fight of fireballs](docs/images/weather.gif)

### Sound effects

"Sound effects" plays short comic sounds for hits, blocks, specials,
knockouts and the end of a round, with its own volume. It is off by default.
The sounds are made in code when they play, so the wallpaper loads no audio
files and works offline.

### React to music

"React to music", off by default, listens to the audio playing on the desktop
through Wallpaper Engine: bass beats and loud passages make fighters attack
sooner and pick specials, magic and ninjutsu more often, and with "Reduce
flashing and screen shake" off a beat also makes the lines glow. "Music
reaction strength (%)" sets how much; game speed never changes, and a few
seconds of silence bring the fight back to normal. A plain browser has no such
audio, so nothing changes there. Below, a beat twice a second at full strength.

![Lines glowing on each bass beat](docs/images/music.gif)

### Click to blast

"Click to blast", off by default, makes a click on the wallpaper burst with
an impact and a crack and throw the fighters near it away from it; knocked-out
bodies are pushed too. It deals no damage, and clicks within half a second of
one are ignored.

![A click bursts and throws nearby fighters away](docs/images/click-blast.gif)

### Drag to throw

"Drag to throw", off by default, lets you pick a fighter up: press on it, drag
it about, and let go to throw it as fast as you were moving it, or to set it
down gently. A thrown fighter breaks props, splats against a wall and knocks
over whoever it flies into, but nobody loses health, so it does not decide a
round. While you hold a fighter nobody can hit it, and after five seconds it
slips out of your grip. Knocked-out bodies cannot be picked up. With "Click to
blast" on as well, a press on a fighter picks it up and any other press blasts.

![A fighter is picked up, dragged about and thrown](docs/images/drag-throw.gif)

### In a browser

To open it in a plain browser, serve the folder first with `node scripts/serve.mjs`
and open the address it prints: the wallpaper is made of JavaScript modules,
which a browser does not run from a page opened as a file. Opened that way,
`index.html` also reads `count`, `mode`,
`speed`, `reducemotion`, `sound`, `volume` and `seed` from the query string, for
example `index.html?count=8&mode=teams` or `index.html?sound=1&volume=50`.
`count` (2 to 16), `speed` (0.25 to 3, where 1 is 100%) and `volume` (0 to
100) are clamped to the panel's ranges and must be plain decimal numbers
(`0x10` or `1e1` keeps the default), `mode` is `ffa`, `teams`, `teams3` or `teams4` in any case,
`reducemotion` and `sound` are turned on by `1`, `true`, `on` or `yes` and off
by `0`, `false`, `off` or `no` (in any case), and any other value keeps the
default. `seed`, a whole number from 0 to 4294967295, plays the same fights every
time the page is opened with it, at any refresh rate and Speed; without it, each
load plays new ones. A browser plays sound only after the page has
been clicked once.

## Development

There is no build step: `wallpaper/index.html` loads `wallpaper/main.js` as a
JavaScript module, which imports the other modules in `wallpaper/` directly.
Opening `index.html` as a file in a browser now shows a blank page: run
`node scripts/serve.mjs` and open the address it prints instead. See [AGENTS.md](AGENTS.md) for the commands and rules, and
[CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. `npm run check`
runs the tests, with a fast part of the soak test; `node scripts/soak.mjs` runs
the soak test's full matrix, as the nightly workflow does.

## License

[MIT](LICENSE)
