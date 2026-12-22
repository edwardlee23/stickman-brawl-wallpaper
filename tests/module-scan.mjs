// A static look at the wallpaper's modules (issue #667), with no parser to install: a small
// tokenizer and a rough scope pass over each module in wallpaper/. The tests run the modules as
// one script (load-main.mjs), where every top-level name reaches every module, and node --check
// resolves no import; a browser does, and a wrong import or export there leaves the page blank or
// throws on every frame. findProblems lists what a browser would trip on:
//   - a module that uses a top-level name of another module without importing it
//   - an import of a name the other module does not export, or from a module that is not there
//   - an export of a name the module does not define
//   - an assignment to an imported binding (a module changes another's let through its setter)
//   - a top-level name defined in two modules, or one a module both defines and imports
// The scope pass is rough on purpose and errs toward finding nothing: a local name (a parameter,
// or a const, let, var, function or class inside a block) hides a top-level name of the same
// name in the whole block it is declared in, before its declaration too.
import { readFileSync, readdirSync } from 'node:fs';

const DIR = new URL('../wallpaper/', import.meta.url);
const BACKTICK = '\x60';

const KEYWORDS = new Set(('break case catch class const continue debugger default delete do else export extends ' +
  'finally for function if import in instanceof let new of return static super switch this throw try typeof var ' +
  'void while with yield async await get set true false null undefined from as').split(' '));
// After these a slash starts a regular expression, not a division
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);
const PUNCT = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=',
  '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>'];
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=', '??=']);

// The tokens of a script: names, numbers, strings (one token each, a template's text too),
// regular expressions and punctuators, with their line and where they start (at). Comments go; the expressions in a
// template's placeholders stay, each between a ( and a ).
export function tokenize(src) {
  const out = [];
  const braces = [];   // per open brace: whether it opened a template's placeholder
  let i = 0, line = 1, at = 0;
  const push = (type, value) => out.push({ type, value, line, at });
  const regexOk = () => {
    const t = out.at(-1);
    if (!t) return true;
    if (t.type === 'name') return BEFORE_REGEX.has(t.value);
    if (t.type === 'punct') return !(t.value === ')' || t.value === ']' || t.value === '}');
    return false;
  };
  // A template's text from i (just past its backtick or a placeholder's closing brace) to its end
  // or its next placeholder
  const template = () => {
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '\n') line++;
      if (c === '$' && src[i + 1] === '{') { i += 2; braces.push(true); push('str', BACKTICK); push('punct', '('); return; }
      i++;
      if (c === BACKTICK) { push('str', BACKTICK); return; }
    }
    throw new Error('unterminated template');
  };
  while (i < src.length) {
    const c = src[i];
    at = i;
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) throw new Error('unterminated comment at line ' + line);
      for (let k = i; k < end; k++) if (src[k] === '\n') line++;
      i = end + 2; continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[\w$]/.test(src[j])) j++;
      push('name', src.slice(i, j)); i = j; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1]))) {
      let j = i + 1;
      while (j < src.length && (/[\w.]/.test(src[j]) || (/[eE]/.test(src[j - 1]) && /[+-]/.test(src[j])))) j++;
      push('num', src.slice(i, j)); i = j; continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\') j++;
        else if (src[j] === '\n') throw new Error('unterminated string at line ' + line);
        j++;
      }
      push('str', src.slice(i, j + 1)); i = j + 1; continue;
    }
    if (c === BACKTICK) { i++; template(); continue; }
    if (c === '/' && regexOk()) {
      let j = i + 1, cls = false;
      while (j < src.length) {
        const d = src[j];
        if (d === '\\') { j += 2; continue; }
        if (d === '\n') throw new Error('unterminated regular expression at line ' + line);
        if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break;
        j++;
      }
      j++;
      while (j < src.length && /\w/.test(src[j])) j++;
      push('regex', src.slice(i, j)); i = j; continue;
    }
    if (c === '{') { braces.push(false); push('punct', '{'); i++; continue; }
    if (c === '}') {
      i++;
      if (braces.pop()) { push('punct', ')'); template(); } else push('punct', '}');
      continue;
    }
    const p = PUNCT.find(s => src.startsWith(s, i)) ?? c;
    push('punct', p); i += p.length;
  }
  return out;
}

const isP = (t, v) => t !== undefined && t.type === 'punct' && t.value === v;
const OPEN = { '(': ')', '[': ']', '{': '}' };

// The index of the bracket that closes the one at i
function closing(tokens, i) {
  let depth = 0;
  for (let j = i; j < tokens.length; j++) {
    const t = tokens[j];
    if (t.type !== 'punct') continue;
    if (t.value in OPEN) depth++;
    else if (t.value === ')' || t.value === ']' || t.value === '}') {
      if (--depth === 0) {
        if (t.value !== OPEN[tokens[i].value]) throw new Error('mismatched ' + tokens[i].value + ' at line ' + tokens[i].line);
        return j;
      }
    }
  }
  throw new Error('unclosed ' + tokens[i].value + ' at line ' + tokens[i].line);
}

// From j, the index of the first comma or ; at this depth, or of the bracket that closes the one
// round j: the end of an expression
function expressionEnd(tokens, j) {
  let d = 0;
  for (; j < tokens.length; j++) {
    const t = tokens[j];
    if (t.type !== 'punct') continue;
    if (t.value in OPEN) d++;
    else if (t.value === ')' || t.value === ']' || t.value === '}') { if (d === 0) break; d--; }
    else if ((t.value === ',' || t.value === ';') && d === 0) break;
  }
  return j;
}

// The names a binding pattern from..to (exclusive) declares: the names in it, less an object
// pattern's keys and every default value
function bindingNames(tokens, from, to) {
  const names = [];
  const walk = (a, b) => {
    let k = a;
    while (k < b) {
      const t = tokens[k];
      if (isP(t, '{') || isP(t, '[')) { const end = closing(tokens, k); walk(k + 1, end); k = end + 1; continue; }
      if (isP(t, '=')) { k = Math.min(expressionEnd(tokens, k + 1), b); continue; }
      if (t.type === 'name' && !KEYWORDS.has(t.value) && !isP(tokens[k + 1], ':')) names.push(t.value);
      k++;
    }
  };
  walk(from, to);
  return names;
}

// One module's top-level names, imports, exports, and the names it uses that no local scope
// declares
export function analyze(name, src) {
  const tokens = tokenize(src);
  const where = t => name + ':' + t.line + ': ';
  const imports = [], exports = [];
  const skip = new Set();   // the tokens of import and export statements
  const list = (k, what) => {
    if (!isP(tokens[k], '{')) throw new Error(where(tokens[k - 1]) + what + ' without a brace list');
    const end = closing(tokens, k), names = [];
    for (let j = k + 1; j < end; j++) {
      const t = tokens[j];
      if (t.type === 'name' && t.value === 'as') throw new Error(where(t) + '"as" in an ' + what + ' list, which the tests\' loader cannot rename');
      if (t.type === 'name') names.push({ name: t.value, line: t.line });
      else if (!isP(t, ',')) throw new Error(where(t) + what + ' list holds ' + t.value);
    }
    return { names, end };
  };
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.type !== 'name' || (t.value !== 'import' && t.value !== 'export') || isP(tokens[k - 1], '.')) continue;
    const start = k;
    if (t.value === 'import' && tokens[k + 1]?.type === 'str') {
      imports.push({ from: tokens[k + 1].value.slice(1, -1), names: [], line: t.line });
      k++;
    } else if (t.value === 'import') {
      const { names, end } = list(k + 1, 'import');
      if (tokens[end + 1]?.value !== 'from' || tokens[end + 2]?.type !== 'str') throw new Error(where(t) + 'import with no from');
      imports.push({ from: tokens[end + 2].value.slice(1, -1), names, line: t.line });
      k = end + 2;
    } else {
      const { names, end } = list(k + 1, 'export');
      exports.push(...names);
      k = end;
    }
    if (isP(tokens[k + 1], ';')) k++;
    for (let j = start; j <= k; j++) skip.add(j);
  }

  // Local scopes as ranges of tokens, each with the names declared in it; a function's or a for's
  // block takes in its parameters or its head
  const scopes = [], blockAt = new Map();
  const top = new Map();   // top-level name -> line
  const block = k => {
    if (!blockAt.has(k)) { const s = { from: k, to: closing(tokens, k), names: new Set() }; blockAt.set(k, s); scopes.push(s); }
    return blockAt.get(k);
  };
  const open = [];   // the blocks round the token being read
  const declare = (names, t) => {
    for (const n of names) {
      if (open.length) open.at(-1).names.add(n);
      else if (top.has(n)) throw new Error(where(t) + n + ' declared twice at the top level');
      else top.set(n, t.line);
    }
  };
  // An arrow's parameters from..to, its body at body: a block, or an expression to its end
  const arrow = (from, to, body) => {
    const names = bindingNames(tokens, from, to);
    if (isP(tokens[body], '{')) { const s = block(body); s.from = Math.min(s.from, from); for (const n of names) s.names.add(n); }
    else scopes.push({ from, to: expressionEnd(tokens, body), names: new Set(names) });
  };
  for (let k = 0; k < tokens.length; k++) {
    if (skip.has(k)) continue;
    const t = tokens[k], prev = tokens[k - 1];
    if (isP(t, '{')) { open.push(block(k)); continue; }
    if (isP(t, '}')) { open.pop(); continue; }
    if (t.type !== 'name' && t.type !== 'punct') continue;
    if (t.type === 'name' && isP(prev, '.')) continue;
    if (t.type === 'name' && (t.value === 'const' || t.value === 'let' || t.value === 'var')) {
      // In a for's head, the names belong to the for: its body, a block or one statement
      let into = null;
      if (isP(prev, '(') && tokens[k - 2]?.value === 'for') {
        const head = closing(tokens, k - 1);
        if (isP(tokens[head + 1], '{')) (into = block(head + 1)).from = k;
        else scopes.push(into = { from: k, to: expressionEnd(tokens, head + 1), names: new Set() });
      }
      // Each declarator: a pattern, then its initializer up to a comma at this depth, a ; or
      // the end of a for's head
      let j = k + 1;
      for (;;) {
        const end = isP(tokens[j], '{') || isP(tokens[j], '[') ? closing(tokens, j) + 1 : j + 1;
        const names = bindingNames(tokens, j, end);
        if (into) for (const n of names) into.names.add(n);
        else declare(names, t);
        j = end;
        if (isP(tokens[j], '=')) j = expressionEnd(tokens, j + 1);
        if (!isP(tokens[j], ',')) break;
        j++;
      }
      continue;
    }
    if (t.type === 'name' && (t.value === 'function' || t.value === 'class') && tokens[k + 1]?.type === 'name') {
      declare([tokens[k + 1].value], t);
      continue;
    }
    // Parameters: a parenthesized list before a function's body (a function, a method, a catch
    // clause, an arrow)
    if (isP(t, '(')) {
      const end = closing(tokens, k);
      const control = prev?.type === 'name' && ['if', 'for', 'while', 'switch', 'with'].includes(prev.value);
      if (!control && isP(tokens[end + 1], '{')) {
        const s = block(end + 1);
        s.from = Math.min(s.from, k);   // the parameters themselves, and their defaults
        for (const n of bindingNames(tokens, k + 1, end)) s.names.add(n);
      }
      else if (isP(tokens[end + 1], '=>')) arrow(k + 1, end, end + 2);
      continue;
    }
    if (isP(t, '=>') && prev?.type === 'name') arrow(k - 1, k, k + 1);
  }

  // Uses: names that are not property names, object keys, method names or keywords, and that
  // no scope round them declares
  const uses = [];
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (skip.has(k) || t.type !== 'name' || KEYWORDS.has(t.value)) continue;
    const prev = tokens[k - 1], next = tokens[k + 1];
    if (isP(prev, '.') || isP(prev, '?.')) continue;
    if (isP(next, ':') && (isP(prev, '{') || isP(prev, ','))) continue;
    const lead = isP(prev, '{') || isP(prev, '}') || isP(prev, ';') || isP(prev, ',') ||
      (prev?.type === 'name' && ['get', 'set', 'static', 'async'].includes(prev.value));
    if (lead && isP(next, '(') && isP(tokens[closing(tokens, k + 1) + 1], '{')) continue;   // a method
    if (scopes.some(s => s.from <= k && k <= s.to && s.names.has(t.value))) continue;
    const assigned = (next?.type === 'punct' && (ASSIGN.has(next.value) || next.value === '++' || next.value === '--')) ||
      isP(prev, '++') || isP(prev, '--');
    uses.push({ name: t.value, line: t.line, assigned });
  }
  return { name, top, imports, exports, uses };
}

// The text of every module in wallpaper/, by file name
export function readModules() {
  const texts = {};
  for (const f of readdirSync(DIR).filter(f => f.endsWith('.js')).sort()) texts[f] = readFileSync(new URL(f, DIR), 'utf8');
  return texts;
}

// What a browser would trip on in these modules (file name -> text, wallpaper/'s by default), one
// line each; none for modules that link and run
export function findProblems(texts = readModules()) {
  const mods = Object.entries(texts).map(([name, src]) => analyze(name, src));
  const byName = new Map(mods.map(m => [m.name, m]));
  const owner = new Map();   // top-level name -> the module that defines it
  const problems = [];
  for (const m of mods) {
    for (const [n, line] of m.top) {
      if (owner.has(n)) problems.push(m.name + ':' + line + ': defines ' + n + ', which ' + owner.get(n) + ' defines too');
      else owner.set(n, m.name);
    }
  }
  for (const m of mods) {
    const imported = new Map();   // name -> the module it comes from
    for (const im of m.imports) {
      const target = im.from.startsWith('./') && byName.get(im.from.slice(2));
      if (!target) { problems.push(m.name + ':' + im.line + ': imports ' + im.from + ', which is not a module in wallpaper/'); continue; }
      for (const { name: n, line } of im.names) {
        if (!target.exports.some(e => e.name === n)) problems.push(m.name + ':' + line + ': imports ' + n + ' from ' + target.name + ', which does not export it');
        if (m.top.has(n)) problems.push(m.name + ':' + line + ': imports ' + n + ' and defines it too');
        if (imported.has(n)) problems.push(m.name + ':' + line + ': imports ' + n + ' twice');
        imported.set(n, target.name);
      }
    }
    const exported = new Set();
    for (const { name: n, line } of m.exports) {
      if (!m.top.has(n)) problems.push(m.name + ':' + line + ': exports ' + n + ', which it does not define');
      if (exported.has(n)) problems.push(m.name + ':' + line + ': exports ' + n + ' twice');
      exported.add(n);
    }
    for (const u of m.uses) {
      if (m.top.has(u.name)) continue;
      if (imported.has(u.name)) {
        if (u.assigned) problems.push(m.name + ':' + u.line + ': assigns to ' + u.name + ', imported from ' + imported.get(u.name) + ' (an import cannot be assigned: call a setter)');
      } else if (owner.has(u.name)) problems.push(m.name + ':' + u.line + ': uses ' + u.name + ' from ' + owner.get(u.name) + ' without importing it');
    }
  }
  return [...new Set(problems)];
}

// Whether order (module names, the first to run first) runs each module after the ones it
// imports, as a browser does: depth first from entry, a module's imports before it, except an
// import that closes a cycle back to a module still loading (render.js and replay.js import
// main.js). graph maps each module to the modules it imports. Returns the first problem, or null.
export function orderProblem(order, graph, entry = 'main.js') {
  const at = new Map(order.map((n, i) => [n, i]));
  if (!at.has(entry)) return entry + ' is not loaded';
  const loading = new Set(), done = new Set();
  const visit = n => {
    loading.add(n);
    for (const dep of graph.get(n) ?? []) {
      if (!at.has(dep)) return n + ' imports ' + dep + ', which is not loaded';
      if (loading.has(dep)) continue;   // a cycle back to a module still loading
      if (!done.has(dep)) { const p = visit(dep); if (p) return p; }
      if (!(at.get(dep) < at.get(n))) return n + ' runs before ' + dep + ', which it imports';
    }
    loading.delete(n);
    done.add(n);
    return null;
  };
  return visit(entry);
}
