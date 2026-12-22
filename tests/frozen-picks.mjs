// Counts pickMove's choices on a frozen state, for tests that pick hundreds of times from one state
// to see whether a move can be picked at all (issue #789). Nothing moves between the picks, so
// whether each move reaches the target is worked out once and kept for the rest: since #766
// reachable remembers nothing itself, and worked out anew for every pick it made two test files
// take over two minutes on CI. The picks and the random numbers they draw stay the same.

// Code to pass to loadMain as expose, so picksOf can put its own reachable in place for the picks
export const REACHABLE = 'window.__reach = { get fn() { return reachable; }, set fn(f) { reachable = f; } };';

// How often me picks the move id against t in n picks
export function picksOf({ game, window }, me, t, id, n = 400) {
  const reach = window.__reach, real = reach.fn, kept = new Map();
  reach.fn = (a, m, b) => {
    if (a !== me || b !== t) return real(a, m, b);
    if (!kept.has(m)) kept.set(m, real(a, m, b));
    return kept.get(m);
  };
  let picks = 0;
  try {
    for (let i = 0; i < n; i++) if (game.pickMove(me, t).id === id) picks++;
  } finally { reach.fn = real; }
  return picks;
}
