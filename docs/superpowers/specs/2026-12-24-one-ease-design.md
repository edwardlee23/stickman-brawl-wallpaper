# One ease for every change of state

Issue: #846. Module: `wallpaper/ease.js`.

## Why

A change of state often holds a fighter's body another way: by its feet instead of its hip, lying
instead of tumbling, facing the other side. Placed by the new state alone, the body jumps in one
step. Four mechanisms had grown to hide that, each with its own fields and its own idea of how the
body was drawn last: the landing's (`settle`), the turn's (`turn`), the rise onto a ledge
(`liftOff`) and the flinch's (`rise`). Where two met, or where no one had asked for any, the body
still jumped, and each new report was fixed at one more call site.

## Goals

- One mechanism, with one record of how the last step left the body and one ease from it.
- No call site: a change is found by what the joints did, not by code that remembers to ask.
- One place that keeps eased joints inside the walls, over the floor and over the ledge.
- One soak rule for the whole family.

Not goals: a change to what a move does or hits, to the verlet ragdoll, or to the drawn body's own
spring, lag and breath (`motion.js`).

## Approaches

1. **Keep the four and make them hand over to each other.** Smallest change, but every pair needs
   its own rule, and a change of state nobody thought of still jumps.
2. **Ease the drawn body only (`f.V`).** The game's joints would keep jumping, so hits, sparks and
   the ragdoll would start away from where the body is seen.
3. **Detect the jump in the step's joints and ease from the last ones.** Taken. It costs one
   comparison a fighter a step, and a threshold that has to tell a jump from a fast pose.

## Design

`f.drawn` is how the last step left the body: its hip, turn, facing and pose as eased, its own raw
hip, head and shoulders, and what a change is told by (the count of states started, a special's
phase, the facing, the side it falls to, a spin, the surface under it). `f.ease` is the ease under way: its time and length,
and how far the hip, turn, facing and pose are from the body's own.

`takeJoints(f)` runs once a step, after the body is where the step leaves it, and again when a hit or
a throw moves the body after that (`retake()`):

1. When something changed and the hip, head or shoulders moved farther than the body's speed
   explains, an ease starts from `f.drawn`. A change in the middle of an ease starts a new one from
   how the body is drawn at that moment. A lying body needs no change: it is slid along its ledge.
2. A hip moved a body length is a body put elsewhere and is not eased, unless it lies.
3. The eased hip keeps its distance from the body's own, less as the ease goes on, so the body goes
   on at its own speed. The turn goes the short way round. A tilted body that now faces the other way,
   or one that comes to lie, is read as the same body turned the other way; an upright one turns round
   through edge on.
4. The eased joints are kept over the floor or ledge and inside the walls. What a body was outside
   its ledge as the ease started is let be and fades with it, so coming inside is eased too.

Lengths: 0.15 s into a landing or a fall, 0.1 s into a flinch or to the other facing, 0.08 s otherwise.

What is meant to be seen at once calls `snapJoints(f)`: a teleport, a body out of sight, a resize.
The start of a strike's spin is not eased either; it is the strike's own wind-up.

Strikes and hits read the eased joints (`f.W`). The walls, the ledges, a getup and a wall run's leap
work from the body's own (`joints()`).

## Checks

- The soak rule `snap`: no hip, head or shoulder moves more than 45 past the body's speed in one
  step. Half a turn eased over 5 steps swings a head 36, and with the ease taken out the rule fails
  within seconds, which a test checks.
- The soak rules `sunk` and `lying-past-ledge` allow what is left of an ease's lift and slide.
- `tests/turn-ease-803.test.mjs` tests the easing itself.
