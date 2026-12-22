// What scripts/mutate.mjs (#779) puts into the process of a test file it runs:
// - as its test reporter (the default export), one line for each failed test, with the message, so
//   the runner can stop at the first one;
// - with --import and MUTATE_COVER=<file>, a record of which characters of the modules' script
//   (source in tests/load-main.mjs) ran, written to that file as [from, to] pairs when it exits.
import fs from 'node:fs';
import inspector from 'node:inspector';

export const FAIL = '#mutate-fail ';
export default async function* reporter(events) {
  for await (const { type, data } of events) {
    const err = data.details?.error;
    // A test that failed only because one inside it did has said so already
    if (type === 'test:fail' && err?.failureType !== 'subtestsFailed') yield '\n' + FAIL + JSON.stringify(String(err?.cause?.message ?? err?.message)) + '\n';
  }
}

// A flag for each character of base, the script as the modules give it: whether it ran in script, the
// same text as a test patched it, given a flag for each of script's characters. Lines are paired in
// order; where the two differ, the nearest place where two lines agree again ends the difference, and
// the lines in it are paired one to one, each counted as run when any of its patched line did.
export function alignRan(base, script, ran, out = new Uint8Array(base.length)) {
  const a = base.split('\n'), b = script.split('\n');
  const same = (i, j) => a[i] === b[j] && a[i + 1] === b[j + 1];
  let i = 0, j = 0, p = 0, q = 0;   // Line and character in each
  while (i < a.length && j < b.length) {
    let x = 0, y = 0;
    if (a[i] !== b[j]) {
      search: for (let d = 1; ; d++) {
        for (x = 0; x <= d; x++) if (same(i + x, j + (y = d - x)) || (i + x >= a.length && j + y >= b.length)) break search;
      }
    }
    for (let k = 0; k < Math.min(x, y); k++) {
      if (ran.subarray(q, q + b[j].length).includes(1)) out.fill(1, p, p + a[i].length);
      p += a[i++].length + 1; q += b[j++].length + 1;
    }
    for (; x > y; x--) p += a[i++].length + 1;
    for (; y > x; y--) q += b[j++].length + 1;
    if (i >= a.length || j >= b.length) break;
    for (let k = 0; k < a[i].length; k++) out[p + k] |= ran[q + k];
    p += a[i++].length + 1; q += b[j++].length + 1;
  }
  return out;
}

if (process.env.MUTATE_COVER) {
  const { source } = await import('../tests/load-main.mjs');
  const session = new inspector.Session();
  session.connect();
  const post = (method, params) => {
    let out;
    session.post(method, params, (err, r) => { if (err) throw err; out = r; });
    return out;
  };
  post('Profiler.enable');
  post('Profiler.startPreciseCoverage', { callCount: false, detailed: true });
  process.on('exit', () => {
    const out = new Uint8Array(source.length), scripts = new Map();   // Each text run -> its characters that ran, in any load
    const { result } = post('Profiler.takePreciseCoverage');
    post('Debugger.enable');
    for (const s of result) {
      if (s.url !== 'wallpaper/main.js') continue;
      const { scriptSource } = post('Debugger.getScriptSource', { scriptId: s.scriptId });
      const ran = new Uint8Array(scriptSource.length);
      if (!scripts.has(scriptSource)) scripts.set(scriptSource, new Uint8Array(scriptSource.length));
      const any = scripts.get(scriptSource);
      // Outer functions and ranges come before the ones inside them
      for (const f of s.functions) for (const r of f.ranges) ran.fill(r.count ? 1 : 0, r.startOffset, r.endOffset);
      for (let k = 0; k < ran.length; k++) any[k] |= ran[k];
    }
    for (const [text, any] of scripts) alignRan(source, text, any, out);
    const pairs = [];
    for (let k = 0; k < out.length;) {
      const from = out.indexOf(1, k);
      if (from < 0) break;
      const to = out.indexOf(0, from);
      pairs.push([from, k = to < 0 ? out.length : to]);
    }
    fs.writeFileSync(process.env.MUTATE_COVER, JSON.stringify(pairs));
  });
}
