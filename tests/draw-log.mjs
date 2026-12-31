// A 2D context for tests that keeps the state a browser's keeps (the transform, the styles, the
// font, and the stack of save() and restore()) and logs every drawing call with the state it was
// made under (issue #764). A fresh one starts from the state of a new canvas, as each canvas in a
// browser has a state of its own.
const START = { fillStyle: '#000000', strokeStyle: '#000000', globalAlpha: 1, lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', globalCompositeOperation: 'source-over', clip: null, shadowBlur: 0, shadowColor: 'transparent' };
const pxOf = font => Number(/([\d.]+)px/.exec(font)[1]);
// A text's width from its font size: 0.86 em per Latin character, 1 em per CJK one
export const textWidth = (t, font) => Array.from(String(t)).reduce((w, c) => w + (c.charCodeAt(0) < 128 ? 0.86 : 1) * pxOf(font), 0);
const DRAWS = new Set(['fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'drawImage', 'clearRect']);
// A canvas whose context logs into canvas.log. An entry is { k, a, m, path, ...state }: the call,
// its arguments, the transform [a, b, c, d, e, f], and, for a fill or a stroke, the current path as
// lists of [x, y], one per moveTo (an arc or a curve adds none), in the units it was given in. e.clip is
// the clip it was made under, as { arc, m }: the arc last in its path, null where none is, and the transform
// then; null for no clip.
// canvas.depth() is how many save() calls wait for their restore(), and canvas.extra() how many
// restore() calls had none to undo.
export function logCanvas() {
  const log = [], stack = [];
  let state = { ...START }, m = [1, 0, 0, 1, 0, 0], path = [], arc = null, extra = 0;
  const mul = (n) => { m = [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]; };
  const canvas = { width: 0, height: 0, style: {}, log, depth: () => stack.length, extra: () => extra, getContext: () => ctx };
  const api = {
    save() { stack.push([{ ...state }, m]); },
    restore() { if (stack.length) [state, m] = stack.pop(); else extra++; },
    setTransform(...a) { m = a; },
    getTransform: () => ({ a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }),
    translate(x, y) { mul([1, 0, 0, 1, x, y]); },
    scale(x, y) { mul([x, 0, 0, y, 0, 0]); },
    rotate(r) { mul([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]); },
    beginPath() { path = []; arc = null; },
    clip() { state.clip = { arc, m }; },
    moveTo(x, y) { path.push([[x, y]]); },
    lineTo(x, y) { if (path.length) path[path.length - 1].push([x, y]); else path.push([[x, y]]); },
    measureText: t => ({ width: textWidth(t, state.font) }),
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
  };
  const ctx = new Proxy(api, {
    get: (_, k) => {
      if (k === 'canvas') return canvas;
      if (k in api) return api[k];
      if (k in state) return state[k];
      return (...a) => {
        const e = { ...state, k, a, m };
        if (k === 'arc') arc = a;
        if (DRAWS.has(k) || k === '__title' || k === 'arc') log.push(k === 'fill' || k === 'stroke' ? { ...e, path: path.map(s => s.slice()) } : e);
      };
    },
    set: (_, k, v) => { state[k] = v; return true; },
  });
  return canvas;
}
