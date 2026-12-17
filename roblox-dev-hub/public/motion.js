// ---------- Motion design (façon After Effects) pour l'éditeur vidéo ----------
// Images clés avec courbes de vitesse, boucles, expressions (petit langage sûr, sans eval), formes vectorielles,
// tracés de masques, particules, éclairs, reflets d'objectif, calculs 3D (matrices, caméra). Utilisé par
// video-engine.js (rendu) et video-ui.js (éditeur d'images clés).
(function () {
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, k) => a + (b - a) * k;

  // ---------- Hasard reproductible et bruit (le même à chaque rendu) ----------
  function hash(...n) {
    let h = 2166136261;
    for (const x of n) { h ^= Math.floor(x * 1000) | 0; h = Math.imul(h, 16777619); h ^= h >>> 13; }
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  }
  const strHash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };
  // Bruit lisse 1D entre -1 et 1.
  function noise1(x, seed = 0) {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    return lerp(hash(i, seed) * 2 - 1, hash(i + 1, seed) * 2 - 1, u);
  }
  function fbm(x, seed, oct = 1, mult = 0.5) {
    let v = 0, a = 1, s = 0, f = 1;
    for (let o = 0; o < Math.max(1, Math.min(8, oct)); o++) { v += noise1(x * f, seed + o * 17) * a; s += a; a *= mult; f *= 2; }
    return v / s;
  }

  // ---------- Courbes de vitesse ----------
  // Bézier cubique (comme le graphique de vitesse d'After Effects) : x1,y1,x2,y2.
  function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const sx = (t) => ((ax * t + bx) * t + cx) * t;
    const sy = (t) => ((ay * t + by) * t + cy) * t;
    const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
      let t = x;
      for (let i = 0; i < 8; i++) { const e = sx(t) - x; const d = dx(t); if (Math.abs(e) < 1e-5 || Math.abs(d) < 1e-6) break; t -= e / d; }
      if (t < 0 || t > 1) { let lo = 0, hi = 1; t = x; for (let i = 0; i < 30; i++) { if (sx(t) < x) lo = t; else hi = t; t = (lo + hi) / 2; } }
      return sy(t);
    };
  }
  const EASES = {
    linear: (x) => x,
    hold: () => 0,
    ease: bezier(0.33, 0, 0.67, 1), // « Lissage de vitesse » (F9)
    easeIn: bezier(0.33, 0, 1, 1),
    easeOut: bezier(0, 0, 0.67, 1),
    fast: bezier(0.7, 0, 0.1, 1), // départ et arrivée très marqués (motion design moderne)
    back: (x) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); },
    backIn: (x) => { const c = 1.70158; return (c + 1) * x * x * x - c * x * x; },
    bounce: (x) => { const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75; if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375; return n * (x -= 2.625 / d) * x + 0.984375; },
    elastic: (x) => (x === 0 || x === 1 ? x : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * (2 * Math.PI) / 3) + 1),
    spring: (x) => 1 - Math.cos(x * Math.PI * 4.5) * Math.exp(-x * 6),
  };
  const EASE_NAMES = Object.keys(EASES);
  const bezCache = new Map();
  function easeFn(e) {
    if (Array.isArray(e) && e.length === 4) {
      const k = e.join(',');
      if (!bezCache.has(k)) bezCache.set(k, bezier(clamp(+e[0], 0, 1), +e[1], clamp(+e[2], 0, 1), +e[3]));
      return bezCache.get(k);
    }
    return EASES[e] || EASES.linear;
  }

  // ---------- Interpolation des valeurs (nombres, couleurs, listes, tracés) ----------
  function parseColor(s) {
    s = String(s || '').trim();
    let m = s.match(/^#([0-9a-f]{3,8})$/i);
    if (m) {
      let h = m[1];
      if (h.length <= 4) h = [...h].map((c) => c + c).join('');
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
    }
    m = s.match(/^rgba?\(([^)]+)\)$/i);
    if (m) { const p = m[1].split(',').map((x) => parseFloat(x)); return [p[0] || 0, p[1] || 0, p[2] || 0, p[3] ?? 1]; }
    return null;
  }
  const colorStr = (c) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${+c[3].toFixed(3)})`;
  function mix(a, b, k) {
    if (typeof a === 'number' && typeof b === 'number') return lerp(a, b, k);
    if (Array.isArray(a) && Array.isArray(b)) return a.map((x, i) => (i < b.length ? mix(x, b[i], k) : x));
    if (typeof a === 'string' && typeof b === 'string') {
      const ca = parseColor(a), cb = parseColor(b);
      if (ca && cb) return colorStr(ca.map((x, i) => lerp(x, cb[i], k)));
    }
    return k < 1 ? a : b;
  }

  // Liste d'images clés d'une propriété : [{t, v, e}] (t en secondes depuis le début du clip, e = courbe vers la suivante).
  const keyList = (k) => (Array.isArray(k) ? k : k && Array.isArray(k.k) ? k.k : []);
  function keyed(keys, t) {
    const n = keys.length;
    if (!n) return undefined;
    if (t <= keys[0].t) return keys[0].v;
    if (t >= keys[n - 1].t) return keys[n - 1].v;
    let i = 0;
    while (i < n - 2 && t >= keys[i + 1].t) i++;
    const a = keys[i], b = keys[i + 1];
    if (a.e === 'hold') return a.v;
    const span = b.t - a.t || 1e-6;
    return mix(a.v, b.v, easeFn(a.e)((t - a.t) / span));
  }
  // Boucle après la dernière clé (loopOut) : cycle, pingpong, offset, continue.
  function looped(keys, t, mode) {
    const n = keys.length;
    if (n < 2 || !mode || t <= keys[n - 1].t) return keyed(keys, t);
    const t0 = keys[0].t, t1 = keys[n - 1].t, d = t1 - t0 || 1;
    const k = Math.floor((t - t0) / d);
    const r = (t - t0) % d;
    if (mode === 'cycle') return keyed(keys, t0 + r);
    if (mode === 'pingpong') return keyed(keys, k % 2 ? t1 - r : t0 + r);
    if (mode === 'offset') {
      const delta = mix(keys[n - 1].v, keys[0].v, 1);
      const step = typeof delta === 'number' ? keys[n - 1].v - keys[0].v : 0;
      const v = keyed(keys, t0 + r);
      return typeof v === 'number' ? v + step * k : v;
    }
    if (mode === 'continue') {
      const v1 = keys[n - 1].v, v0 = keyed(keys, t1 - 0.04);
      return typeof v1 === 'number' ? v1 + (v1 - v0) / 0.04 * (t - t1) : v1;
    }
    return keyed(keys, t);
  }

  // ---------- Expressions (sans eval : petit analyseur, fonctions façon After Effects) ----------
  const TOK = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|([A-Za-z_]\w*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(<=|>=|==|!=|&&|\|\||[-+*/%^()[\],?:<>!=]))/gy;
  function tokenize(src) {
    const out = [];
    TOK.lastIndex = 0;
    let m;
    while (TOK.lastIndex < src.length && (m = TOK.exec(src))) {
      if (m[1] !== undefined) out.push({ n: parseFloat(m[1]) });
      else if (m[2] !== undefined) out.push({ id: m[2] });
      else if (m[3] !== undefined) out.push({ s: m[3].slice(1, -1) });
      else out.push({ op: m[4] });
    }
    if (src.slice(TOK.lastIndex).trim()) throw new Error('Unexpected "' + src.slice(TOK.lastIndex).trim().slice(0, 12) + '"');
    return out;
  }
  const vec = (f) => (a, b) => (Array.isArray(a) || Array.isArray(b)
    ? (Array.isArray(a) ? a : (Array.isArray(b) ? b : [])).map((_, i) => f(Array.isArray(a) ? a[i] : a, Array.isArray(b) ? b[i] : b)) : f(a, b));
  const BIN = {
    '+': vec((a, b) => a + b), '-': vec((a, b) => a - b), '*': vec((a, b) => a * b), '/': vec((a, b) => a / b), '%': vec((a, b) => a % b), '^': (a, b) => Math.pow(a, b),
    '<': (a, b) => +(a < b), '>': (a, b) => +(a > b), '<=': (a, b) => +(a <= b), '>=': (a, b) => +(a >= b), '==': (a, b) => +(a === b), '!=': (a, b) => +(a !== b),
  };
  const PREC = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6, '^': 7 };
  function parseExpr(tokens) {
    let i = 0;
    const peek = () => tokens[i];
    const isOp = (o) => tokens[i] && tokens[i].op === o;
    const eat = (o) => { if (!isOp(o)) throw new Error(`Expected "${o}"`); i++; };
    function primary() {
      const tk = tokens[i++];
      if (!tk) throw new Error('Unexpected end');
      let node;
      if (tk.n !== undefined) { const v = tk.n; node = () => v; }
      else if (tk.s !== undefined) { const v = tk.s; node = () => v; }
      else if (tk.op === '(') { node = ternary(); eat(')'); }
      else if (tk.op === '[') {
        const items = [];
        if (!isOp(']')) { do items.push(ternary()); while (isOp(',') && ++i); }
        eat(']');
        node = (env) => items.map((f) => f(env));
      } else if (tk.op === '-') { const a = unary(); node = (env) => BIN['*'](a(env), -1); }
      else if (tk.op === '+') node = unary();
      else if (tk.op === '!') { const a = unary(); node = (env) => +!a(env); }
      else if (tk.id) {
        const name = tk.id;
        if (isOp('(')) {
          i++;
          const args = [];
          if (!isOp(')')) { do args.push(ternary()); while (isOp(',') && ++i); }
          eat(')');
          node = (env) => {
            const f = env.fn[name];
            if (!f) throw new Error(`Unknown function ${name}()`);
            return f(...args.map((a) => a(env)));
          };
        } else node = (env) => { if (name in env.vars) return env.vars[name]; if (name in env.consts) return env.consts[name]; throw new Error(`Unknown name ${name}`); };
      } else throw new Error(`Unexpected "${tk.op}"`);
      while (isOp('[')) { i++; const idx = ternary(); eat(']'); const base = node; node = (env) => { const a = base(env); return Array.isArray(a) ? a[Math.floor(idx(env))] : a; }; }
      return node;
    }
    function unary() { return primary(); }
    function binary(minP) {
      let left = unary();
      while (peek() && peek().op && PREC[peek().op] >= minP) {
        const op = tokens[i++].op;
        const right = binary(PREC[op] + (op === '^' ? 0 : 1));
        const l = left;
        if (op === '&&') left = (env) => (l(env) ? right(env) : 0);
        else if (op === '||') left = (env) => l(env) || right(env);
        else left = (env) => BIN[op](l(env), right(env));
      }
      return left;
    }
    function ternary() {
      const c = binary(1);
      if (!isOp('?')) return c;
      i++;
      const a = ternary();
      eat(':');
      const b = ternary();
      return (env) => (c(env) ? a(env) : b(env));
    }
    const root = ternary();
    if (i < tokens.length) throw new Error(`Unexpected "${tokens[i].op || tokens[i].id || tokens[i].n}"`);
    return root;
  }
  // Plusieurs lignes : « x = 2; y = x*3; [x, y] » (var/let/const acceptés), la dernière ligne est la valeur.
  const exprCache = new Map();
  function compile(src) {
    if (exprCache.has(src)) return exprCache.get(src);
    let out;
    try {
      // « Math.sin » comme dans After Effects / JavaScript : mêmes fonctions sans préfixe.
      const lines = String(src).replace(/\/\/[^\n]*/g, '').replace(/\bMath\.(?=[a-zA-Z])/g, '').replace(/\bthisComp\.(?=width|height|duration)/g, '').split(/;|\n/).map((s) => s.trim()).filter(Boolean);
      if (lines.length > 40) throw new Error('Expression too long');
      const steps = lines.map((line) => {
        const m = line.match(/^(?:var|let|const)?\s*([A-Za-z_]\w*)\s*=(?!=)\s*([\s\S]+)$/);
        return m ? { name: m[1], f: parseExpr(tokenize(m[2])) } : { f: parseExpr(tokenize(line)) };
      });
      if (!steps.length) throw new Error('Empty expression');
      out = { run: (env) => { let v; for (const s of steps) { v = s.f(env); if (s.name) env.vars[s.name] = v; } return v; } };
    } catch (e) { out = { error: e.message }; }
    if (exprCache.size > 500) exprCache.clear();
    exprCache.set(src, out);
    return out;
  }

  // Fonctions disponibles dans les expressions.
  function exprFns(ctx) {
    const m = Math;
    let rnd = 0;
    const L = (x, a, b, v1, v2, f) => {
      if (v1 === undefined) { v1 = a; v2 = b; a = 0; b = 1; }
      const k = b === a ? 1 : clamp((x - a) / (b - a), 0, 1);
      return mix(v1, v2, f(k));
    };
    return {
      sin: m.sin, cos: m.cos, tan: m.tan, asin: m.asin, acos: m.acos, atan: m.atan, atan2: m.atan2, abs: m.abs, floor: m.floor, ceil: m.ceil,
      round: (x, d = 0) => { const k = 10 ** d; return m.round(x * k) / k; }, sqrt: m.sqrt, pow: m.pow, exp: m.exp, log: m.log, sign: m.sign,
      min: m.min, max: m.max, hypot: m.hypot, clamp, mod: (a, b) => ((a % b) + b) % b, fract: (x) => x - m.floor(x),
      lerp: mix, mix, linear: (x, a, b, v1, v2) => L(x, a, b, v1, v2, EASES.linear), ease: (x, a, b, v1, v2) => L(x, a, b, v1, v2, EASES.ease),
      easeIn: (x, a, b, v1, v2) => L(x, a, b, v1, v2, EASES.easeIn), easeOut: (x, a, b, v1, v2) => L(x, a, b, v1, v2, EASES.easeOut),
      smoothstep: (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); }, step: (a, x) => +(x >= a),
      degreesToRadians: (d) => d * m.PI / 180, radiansToDegrees: (r) => r * 180 / m.PI, length: (a, b) => (Array.isArray(a) ? m.hypot(...(b ? a.map((x, i) => x - b[i]) : a)) : m.abs(a)),
      // random() / random(max) / random(min, max) : change à chaque image, mais identique d'un rendu à l'autre.
      random: (a, b) => { const r = hash(ctx.seed, m.floor(ctx.local * ctx.fps), rnd++); return a === undefined ? r : b === undefined ? r * a : a + r * (b - a); },
      seedRandom: (s) => { ctx.seed = strHash(String(s)) + 7; return 0; },
      noise: (x, s = 0) => noise1(x, ctx.seed + s),
      // wiggle(fréquence, amplitude, octaves, multiplicateur) : tremblement lisse autour de la valeur.
      wiggle: (freq, amp, oct = 1, mult = 0.5, tt) => {
        const tm = (tt ?? ctx.local) * freq;
        const v = ctx.value;
        return Array.isArray(v) ? v.map((x, i) => x + fbm(tm, ctx.seed + i * 101, oct, mult) * amp) : (typeof v === 'number' ? v : 0) + fbm(tm, ctx.seed, oct, mult) * amp;
      },
      valueAtTime: (tt) => ctx.valueAt(tt),
      loopOut: (mode = 'cycle') => ctx.loopAt(mode),
      // Niveau du son (0 à 1) au temps courant : tous les sons, ou un clip / une piste (« A1 »).
      audio: (ref, smooth = 0) => ctx.audio(ref, smooth),
      time: () => ctx.time,
      posterizeTime: (fps) => m.floor(ctx.local * fps) / fps,
    };
  }

  // Valeur d'une propriété au temps local (images clés, boucle, expression).
  function propValue(c, path, local, base, env) {
    const kraw = c.keys && c.keys[path];
    const keys = keyList(kraw);
    const loop = (c.loops && c.loops[path]) || (kraw && kraw.loop);
    let value = keys.length ? looped(keys, local, loop) : base;
    const src = c.expr && c.expr[path];
    if (src && env) {
      const prog = compile(src);
      if (prog.error) { env.errors && env.errors.set(c.id + ':' + path, prog.error); return value; }
      const ctx = {
        local, time: (c.start || 0) + local, value, fps: env.fps || 30, seed: strHash(c.id + path),
        valueAt: (tt) => (keys.length ? looped(keys, tt, loop) : base),
        loopAt: (mode) => (keys.length ? looped(keys, local, mode) : value),
        audio: (ref, smooth) => (env.audio ? env.audio(ref, (c.start || 0) + local, smooth) : 0),
      };
      try {
        const v = prog.run({
          vars: { value, time: ctx.time, t: local, p: c.duration ? local / c.duration : 0, duration: c.duration || 0, inPoint: c.start || 0, outPoint: (c.start || 0) + (c.duration || 0), frame: Math.floor(local * ctx.fps), fps: ctx.fps, width: env.width, height: env.height, index: env.index || 0 },
          consts: { PI: Math.PI, E: Math.E }, fn: exprFns(ctx),
        });
        if (v !== undefined && v !== null && !(typeof v === 'number' && !Number.isFinite(v))) value = v;
        env.errors && env.errors.delete(c.id + ':' + path);
      } catch (e) { env.errors && env.errors.set(c.id + ':' + path, e.message); }
    }
    return value;
  }
  const getPath = (o, path) => path.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
  function setPath(o, path, v) {
    const ks = path.split('.');
    let x = o;
    for (let i = 0; i < ks.length - 1; i++) { if (x[ks[i]] == null) return; x = x[ks[i]]; }
    x[ks[ks.length - 1]] = v;
  }
  // Copie du clip avec toutes ses propriétés animées calculées au temps local.
  function resolve(c, local, env) {
    const paths = new Set([...Object.keys(c.keys || {}), ...Object.keys(c.expr || {})]);
    if (!paths.size) return c;
    const r = { ...c };
    for (const k of ['fx', 'masks', 'animators']) if (Array.isArray(c[k])) r[k] = c[k].map((x) => ({ ...x }));
    for (const path of paths) {
      const base = getPath(c, path);
      const v = propValue(c, path, local, base, env);
      if (v !== undefined) setPath(r, path, v);
    }
    return r;
  }

  // ---------- Formes vectorielles (calques de forme, masques) ----------
  // Tout devient un tracé SVG « d » (centré sur 0,0, en pixels) : dessin par Path2D, longueur par SVG pour « Réduire le tracé ».
  function smoothPath(pts, closed) {
    if (pts.length < 3) return 'M' + pts.map((p) => p.join(' ')).join(' L') + (closed ? 'Z' : '');
    const P = (i) => pts[closed ? (i + pts.length) % pts.length : clamp(i, 0, pts.length - 1)];
    let d = `M${P(0)[0]} ${P(0)[1]}`;
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      d += ` C${p1[0] + (p2[0] - p0[0]) / 6} ${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6} ${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]} ${p2[1]}`;
    }
    return d + (closed ? 'Z' : '');
  }
  function shapePath(s) {
    const w = Math.max(0, +s.w || 200), h = Math.max(0, +s.h || 200);
    switch (s.shape) {
      case 'ellipse': return `M${-w / 2} 0 A${w / 2} ${h / 2} 0 1 0 ${w / 2} 0 A${w / 2} ${h / 2} 0 1 0 ${-w / 2} 0Z`;
      case 'line': return `M${-w / 2} 0 L${w / 2} 0`;
      case 'polygon': case 'star': {
        const n = clamp(Math.round(+s.sides || (s.shape === 'star' ? 5 : 6)), 3, 64);
        const ro = w / 2, ri = ro * clamp(s.inner ?? 0.45, 0.01, 1);
        const pts = [];
        const steps = s.shape === 'star' ? n * 2 : n;
        for (let i = 0; i < steps; i++) {
          const a = -Math.PI / 2 + (i * 2 * Math.PI) / steps;
          const r = s.shape === 'star' && i % 2 ? ri : ro;
          pts.push([Math.cos(a) * r, Math.sin(a) * r * (h / w)]);
        }
        return 'M' + pts.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(' L') + 'Z';
      }
      case 'path': {
        if (Array.isArray(s.points) && s.points.length > 1) {
          const pts = s.points.filter((p) => Array.isArray(p)).map((p) => [+p[0] || 0, +p[1] || 0]);
          return s.smooth ? smoothPath(pts, s.closed !== false) : 'M' + pts.map((p) => p.join(' ')).join(' L') + (s.closed !== false ? 'Z' : '');
        }
        return String(s.d || 'M0 0').slice(0, 20000);
      }
      default: { // rect (coins arrondis)
        const r = clamp(+s.radius || 0, 0, Math.min(w, h) / 2);
        if (!r) return `M${-w / 2} ${-h / 2} H${w / 2} V${h / 2} H${-w / 2}Z`;
        return `M${-w / 2 + r} ${-h / 2} H${w / 2 - r} A${r} ${r} 0 0 1 ${w / 2} ${-h / 2 + r} V${h / 2 - r} A${r} ${r} 0 0 1 ${w / 2 - r} ${h / 2} H${-w / 2 + r} A${r} ${r} 0 0 1 ${-w / 2} ${h / 2 - r} V${-h / 2 + r} A${r} ${r} 0 0 1 ${-w / 2 + r} ${-h / 2}Z`;
      }
    }
  }
  const lenCache = new Map();
  let svgPath = null;
  function pathLength(d) {
    if (lenCache.has(d)) return lenCache.get(d);
    let L = 0;
    try {
      if (!svgPath) svgPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      svgPath.setAttribute('d', d);
      L = svgPath.getTotalLength();
    } catch {}
    if (lenCache.size > 400) lenCache.clear();
    lenCache.set(d, L);
    return L;
  }
  function makeFill(ctx, s, color, color2, w, h) {
    if (!color2) return color;
    const a = ((s.gradAngle ?? 90) - 90) * Math.PI / 180;
    const r = Math.max(w, h) / 2;
    const g = s.gradType === 'radial' ? ctx.createRadialGradient(0, 0, 0, 0, 0, r) : ctx.createLinearGradient(-Math.cos(a) * r, -Math.sin(a) * r, Math.cos(a) * r, Math.sin(a) * r);
    g.addColorStop(0, color); g.addColorStop(1, color2);
    return g;
  }
  // Dessine un calque de forme (remplissage, contour, pointillés, réduction du tracé, répéteur).
  function drawShape(ctx, s) {
    const d = shapePath(s);
    const path = new Path2D(d);
    const w = +s.w || 200, h = +s.h || 200;
    const copies = clamp(Math.round(+s.repeat || 1), 1, 200);
    for (let i = copies - 1; i >= 0; i--) {
      ctx.save();
      if (i) {
        ctx.translate((s.repeatX || 0) * i, (s.repeatY || 0) * i);
        ctx.rotate(((s.repeatRotation || 0) * i * Math.PI) / 180);
        const k = Math.pow(s.repeatScale ?? 1, i);
        ctx.scale(k, k);
        ctx.globalAlpha *= Math.pow(s.repeatOpacity ?? 1, i);
      }
      if (s.fill && s.fill !== 'none') { ctx.fillStyle = makeFill(ctx, s, s.fill, s.fill2, w, h); ctx.fill(path, s.evenOdd ? 'evenodd' : 'nonzero'); }
      if (s.stroke && s.stroke !== 'none' && s.strokeWidth > 0) {
        ctx.lineWidth = s.strokeWidth;
        ctx.lineCap = s.lineCap || 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = makeFill(ctx, s, s.stroke, s.stroke2, w, h);
        const ts = clamp(s.trimStart ?? 0, 0, 100) / 100, te = clamp(s.trimEnd ?? 100, 0, 100) / 100;
        const dash = Array.isArray(s.dash) && s.dash.length ? s.dash : null;
        if (ts > 0 || te < 1) {
          const L = pathLength(d) || 1;
          const off = ((s.trimOffset || 0) / 360) * L;
          if (te > ts) { ctx.setLineDash([L * (te - ts), L * 2]); ctx.lineDashOffset = -(L * ts + off); ctx.stroke(path); }
        } else {
          if (dash) { ctx.setLineDash(dash); ctx.lineDashOffset = s.dashOffset || 0; }
          ctx.stroke(path);
        }
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
  }
  // Tracé d'un masque, en pixels de la composition (x, y, points en fractions de l'image).
  function maskPath(m, W, H) {
    const cx = (m.x ?? 0.5) * W, cy = (m.y ?? 0.5) * H;
    let d;
    if (m.shape === 'path' && Array.isArray(m.points)) {
      const pts = m.points.filter((p) => Array.isArray(p)).map((p) => [(+p[0] || 0) * W - cx, (+p[1] || 0) * H - cy]);
      d = m.smooth ? smoothPath(pts, true) : 'M' + pts.map((p) => p.join(' ')).join(' L') + 'Z';
    } else d = shapePath({ shape: m.shape || 'rect', w: (m.w ?? 0.5) * W, h: (m.h ?? 0.5) * H, radius: (m.radius || 0) * Math.min(W, H), sides: m.sides, inner: m.inner });
    const p = new Path2D();
    const k = 1 + (m.expansion || 0) / Math.max(1, Math.min((m.w ?? 0.5) * W, (m.h ?? 0.5) * H) / 2);
    p.addPath(new Path2D(d), new DOMMatrix().translate(cx, cy).rotate(m.rotation || 0).scale(k, k));
    return p;
  }

  // ---------- Particules (façon CC Particle World), sans état : la même image à chaque rendu ----------
  const spriteCache = new Map();
  function sprite(shape, color, img) {
    const key = shape + color + (img ? img.src : '');
    if (spriteCache.has(key)) return spriteCache.get(key);
    const S = 64;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.translate(S / 2, S / 2);
    if (shape === 'image' && img && img.naturalWidth) g.drawImage(img, -S / 2, -S / 2, S, S);
    else if (shape === 'soft' || shape === 'smoke' || shape === 'glow') {
      const rg = g.createRadialGradient(0, 0, 0, 0, 0, S / 2);
      const col = parseColor(color) || [255, 255, 255, 1];
      const a = shape === 'smoke' ? 0.35 : 1;
      rg.addColorStop(0, colorStr([...col.slice(0, 3), a]));
      rg.addColorStop(shape === 'glow' ? 0.25 : 0.5, colorStr([...col.slice(0, 3), a * (shape === 'glow' ? 0.5 : 0.45)]));
      rg.addColorStop(1, colorStr([...col.slice(0, 3), 0]));
      g.fillStyle = rg;
      g.fillRect(-S / 2, -S / 2, S, S);
    } else {
      g.fillStyle = color;
      g.strokeStyle = color;
      if (shape === 'square') g.fillRect(-S / 2 + 4, -S / 2 + 4, S - 8, S - 8);
      else if (shape === 'star') g.fill(new Path2D(shapePath({ shape: 'star', w: S - 4, h: S - 4, sides: 5 })));
      else if (shape === 'ring') { g.lineWidth = 6; g.beginPath(); g.arc(0, 0, S / 2 - 5, 0, 7); g.stroke(); }
      else if (shape === 'spark') { g.fillRect(-S / 2, -3, S, 6); g.fillRect(-3, -S / 2, 6, S); }
      else { g.beginPath(); g.arc(0, 0, S / 2 - 2, 0, 7); g.fill(); }
    }
    if (spriteCache.size > 200) spriteCache.clear();
    spriteCache.set(key, c);
    return c;
  }
  function drawParticles(ctx, c, local, W, H, img) {
    const rate = clamp(+c.rate || 0, 0, 2000);
    const life = clamp(+c.life || 2, 0.05, 30);
    const lifeVar = clamp(c.lifeVar ?? 0.3, 0, 1);
    const seed = c.seed || 1;
    const shape = c.particle || 'circle';
    const col = c.color || '#ffffff', col2 = c.colorEnd || col;
    const g = +c.gravity || 0;
    const ex = (c.emitX ?? 0.5) * W, ey = (c.emitY ?? 0.5) * H;
    const ew = (c.emitW || 0) * W, eh = (c.emitH || 0) * H;
    const dir = ((c.direction ?? -90) * Math.PI) / 180;
    const spread = ((c.spread ?? 60) * Math.PI) / 180;
    const sp = +c.speed || 300, spVar = clamp(c.speedVar ?? 0.4, 0, 1);
    const size = +c.size || 12, sizeEnd = c.sizeEnd ?? size, sizeVar = clamp(c.sizeVar ?? 0.4, 0, 1);
    const o0 = c.opacityStart ?? 1, o1 = c.opacityEnd ?? 0;
    const turb = +c.turbulence || 0, tf = c.turbFreq || 1.2;
    const drag = clamp(+c.drag || 0, 0, 5);
    // Rafale : toutes les particules naissent au début (feu d'artifice, explosion).
    const burst = c.burst ? clamp(Math.round(+c.burst), 1, 4000) : 0;
    const first = burst ? 0 : Math.max(0, Math.floor((local - life * (1 + lifeVar)) * rate));
    const last = burst ? burst - 1 : Math.min(Math.floor(local * rate), first + 4000);
    ctx.save();
    if (c.glow) ctx.globalCompositeOperation = 'lighter';
    const baseA = ctx.globalAlpha;
    for (let i = first; i <= last; i++) {
      const born = burst ? 0 : i / rate;
      const lf = life * (1 - lifeVar * hash(seed, i, 1));
      const age = local - born;
      if (age < 0 || age > lf) continue;
      const k = age / lf;
      const a = dir + (hash(seed, i, 2) - 0.5) * spread;
      const v = sp * (1 - spVar * hash(seed, i, 3));
      // Freinage : la distance parcourue ralentit avec le temps.
      const dist = drag ? (v * (1 - Math.exp(-drag * age))) / drag : v * age;
      let x = ex + (hash(seed, i, 4) - 0.5) * ew + Math.cos(a) * dist;
      let y = ey + (hash(seed, i, 5) - 0.5) * eh + Math.sin(a) * dist + 0.5 * g * age * age;
      if (turb) { x += fbm(age * tf + i * 0.37, seed + i, 2) * turb; y += fbm(age * tf + i * 0.71, seed + i + 9, 2) * turb; }
      const s = lerp(size, sizeEnd, k) * (1 - sizeVar * hash(seed, i, 6));
      if (s <= 0.2) continue;
      const cc = col2 !== col ? mix(col, col2, Math.round(k * 8) / 8) : col;
      ctx.globalAlpha = baseA * clamp(lerp(o0, o1, k), 0, 1) * Math.min(1, age / 0.08);
      const spr = sprite(shape, cc, img);
      const rot = (((c.spin || 0) * Math.PI) / 180) * age + hash(seed, i, 7) * (c.randomRotation ? 6.28 : 0);
      if (rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.drawImage(spr, -s / 2, -s / 2, s, s); ctx.restore(); }
      else ctx.drawImage(spr, x - s / 2, y - s / 2, s, s);
    }
    ctx.restore();
  }

  // ---------- Éclairs (façon Advanced Lightning) ----------
  function drawLightning(ctx, f, local, W, H) {
    const x1 = (f.x1 ?? 0.2) * W, y1 = (f.y1 ?? 0.1) * H, x2 = (f.x2 ?? 0.8) * W, y2 = (f.y2 ?? 0.9) * H;
    const seed = Math.floor(local * (f.speed ?? 12)) + (f.seed || 0) * 1000;
    const disp = (f.chaos ?? 0.25) * Math.hypot(x2 - x1, y2 - y1);
    const segs = [];
    const split = (ax, ay, bx, by, d, depth, n, w) => {
      if (depth <= 0 || d < 2) { segs.push([ax, ay, bx, by, w]); return; }
      const mx = (ax + bx) / 2 + (hash(seed, n, 1) - 0.5) * d;
      const my = (ay + by) / 2 + (hash(seed, n, 2) - 0.5) * d;
      split(ax, ay, mx, my, d / 2, depth - 1, n * 2, w);
      split(mx, my, bx, by, d / 2, depth - 1, n * 2 + 1, w);
      if (hash(seed, n, 3) < (f.branches ?? 0.15) && depth > 2) {
        const bl = Math.hypot(bx - ax, by - ay) * 0.7;
        const ba = Math.atan2(by - ay, bx - ax) + (hash(seed, n, 4) - 0.5) * 1.6;
        split(mx, my, mx + Math.cos(ba) * bl, my + Math.sin(ba) * bl, d / 2, depth - 2, n * 7 + 3, w * 0.55);
      }
    };
    split(x1, y1, x2, y2, disp, 7, 1, 1);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    const draw = (lw, col, blur) => {
      ctx.strokeStyle = col; ctx.shadowColor = f.color || '#5ab0ff'; ctx.shadowBlur = blur;
      for (const s of segs) { ctx.lineWidth = lw * s[4]; ctx.beginPath(); ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); ctx.stroke(); }
    };
    const wd = (f.width ?? 4) * W / 1920;
    draw(wd * 3, f.color || '#5ab0ff', (f.glow ?? 30) * W / 1920);
    draw(wd, f.core || '#ffffff', 0);
    ctx.restore();
  }

  // ---------- Reflet d'objectif (façon Lens Flare) ----------
  function drawFlare(ctx, f, W, H) {
    const x = (f.x ?? 0.3) * W, y = (f.y ?? 0.3) * H;
    const b = clamp(f.brightness ?? 1, 0, 3);
    const col = parseColor(f.color || '#ffd9a0') || [255, 217, 160, 1];
    const c = (a) => colorStr([...col.slice(0, 3), clamp(a, 0, 1)]);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const r0 = Math.max(W, H) * 0.35 * b;
    let g = ctx.createRadialGradient(x, y, 0, x, y, r0);
    g.addColorStop(0, `rgba(255,255,255,${clamp(b, 0, 1)})`); g.addColorStop(0.08, c(0.6 * b)); g.addColorStop(1, c(0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // Traînée horizontale (anamorphique).
    g = ctx.createLinearGradient(x - W * 0.6, y, x + W * 0.6, y);
    g.addColorStop(0, c(0)); g.addColorStop(0.5, c(0.35 * b)); g.addColorStop(1, c(0));
    ctx.fillStyle = g; ctx.fillRect(x - W * 0.6, y - 2 * H / 1080, W * 1.2, 4 * H / 1080);
    // Cercles le long de l'axe qui passe par le centre.
    const cx = W / 2, cy = H / 2;
    [[0.4, 0.04, 0.2], [0.7, 0.025, 0.25], [1.2, 0.07, 0.12], [1.5, 0.03, 0.3], [1.8, 0.11, 0.08]].forEach(([k, r, a]) => {
      const px = x + (cx - x) * k * 2, py = y + (cy - y) * k * 2;
      const rr = Math.max(W, H) * r;
      const gg = ctx.createRadialGradient(px, py, rr * 0.6, px, py, rr);
      gg.addColorStop(0, c(a * b * 0.5)); gg.addColorStop(0.9, c(a * b)); gg.addColorStop(1, c(0));
      ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(px, py, rr, 0, 7); ctx.fill();
    });
    ctx.restore();
  }

  // ---------- 3D : matrices 4x4 (colonnes, comme WebGL) ----------
  const M = {
    id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    mul(a, b) {
      const o = new Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      return o;
    },
    t: (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
    s: (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1],
    rx: (d) => { const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; },
    ry: (d) => { const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; },
    rz: (d) => { const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
    apply(m, p) { const [x, y, z] = p; const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w, w]; },
    // Caméra : vue depuis « eye » vers « target » (repère After Effects : y vers le bas, z vers le fond).
    lookAt(eye, target) {
      let zx = target[0] - eye[0], zy = target[1] - eye[1], zz = target[2] - eye[2];
      const zl = Math.hypot(zx, zy, zz) || 1; zx /= zl; zy /= zl; zz /= zl;
      // Axe x = bas(0,1,0) × z : y reste vers le bas, comme dans After Effects.
      let xx = zz, xy = 0, xz = -zx;
      const xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      const r = [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, 0, 0, 0, 1];
      return M.mul(r, M.t(-eye[0], -eye[1], -eye[2]));
    },
  };
  // Matrice d'un calque : parent × position × orientation × rotations × échelle × point d'ancrage.
  function layerMatrix(c, W, H, extra = {}) {
    const x = (c.x ?? 0.5) * W + (extra.dx || 0), y = (c.y ?? 0.5) * H + (extra.dy || 0);
    const k = (c.scale ?? 1) * (extra.k || 1);
    let m = M.t(x, y, c.threeD ? +c.z || 0 : 0);
    if (c.threeD) { m = M.mul(m, M.rx(c.rotX || 0)); m = M.mul(m, M.ry(c.rotY || 0)); }
    m = M.mul(m, M.rz((c.rotation || 0) + (extra.rot || 0)));
    m = M.mul(m, M.s(k * (c.scaleX ?? 1), k * (c.scaleY ?? 1), 1));
    if (c.anchorX || c.anchorY) m = M.mul(m, M.t(-(c.anchorX || 0), -(c.anchorY || 0), 0));
    return m;
  }

  window.Motion = {
    clamp, lerp, mix, hash, noise1, fbm, bezier, EASES, EASE_NAMES, easeFn, keyList, keyed, looped, compile, propValue, resolve, getPath, setPath,
    parseColor, colorStr, shapePath, pathLength, drawShape, maskPath, drawParticles, drawLightning, drawFlare, M, layerMatrix,
  };
})();
