// ---------- Effets GPU de l'éditeur vidéo (WebGL) ----------
// Filtres image par image sur un calque (étalonnage, incrustation fond vert, distorsions, glitch, bruit fractal…),
// caches de piste (alpha / luminance) et rendu des calques 3D (perspective de la caméra, lumières).
// Chaque passe : le canvas du calque devient une texture, le shader dessine dans le canvas WebGL, qu'on recopie.
(function () {
  const VERT = `attribute vec2 a_pos; varying vec2 v_uv;
    void main() { v_uv = vec2(a_pos.x, 1.0 - a_pos.y); gl_Position = vec4(a_pos * 2.0 - 1.0, 0.0, 1.0); }`;
  const HEAD = `precision highp float; varying vec2 v_uv; uniform sampler2D u_tex; uniform vec2 u_res; uniform float u_time;
    vec4 T(vec2 uv) { return texture2D(u_tex, uv); }
    vec4 OUT(vec4 c) { return vec4(c.rgb * c.a, c.a); }
    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
    vec3 hue(vec3 c, float a) { const vec3 k = vec3(0.57735); float ca = cos(a); return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca); }
  `;
  // Chaque effet : son shader et ses réglages (nom → [uniform, défaut]).
  const FX = {
    colorCorrect: {
      u: { brightness: 0, contrast: 0, saturation: 0, hue: 0, gamma: 1, exposure: 0, temperature: 0, tint: 0, vibrance: 0 },
      src: `uniform float brightness, contrast, saturation, hue_, gamma, exposure, temperature, tint, vibrance;
        void main() { vec4 c = T(v_uv); vec3 r = c.rgb * pow(2.0, exposure);
          r += brightness; r = (r - 0.5) * (1.0 + contrast) + 0.5;
          r += vec3(temperature, 0.0, -temperature) * 0.2 + vec3(0.0, tint, 0.0) * 0.2;
          r = hue(r, hue_ * 0.0174533); float l = luma(r);
          float sat = max(r.r, max(r.g, r.b)) - min(r.r, min(r.g, r.b));
          r = mix(vec3(l), r, 1.0 + saturation + vibrance * (1.0 - sat));
          r = pow(max(r, 0.0), vec3(1.0 / max(gamma, 0.05)));
          gl_FragColor = OUT(vec4(clamp(r, 0.0, 1.0), c.a)); }`,
      map: { hue: 'hue_' },
    },
    levels: {
      u: { inBlack: 0, inWhite: 1, gammaL: 1, outBlack: 0, outWhite: 1 },
      src: `uniform float inBlack, inWhite, gammaL, outBlack, outWhite;
        void main() { vec4 c = T(v_uv); vec3 r = clamp((c.rgb - inBlack) / max(inWhite - inBlack, 0.001), 0.0, 1.0);
          r = pow(r, vec3(1.0 / max(gammaL, 0.05))); gl_FragColor = OUT(vec4(mix(vec3(outBlack), vec3(outWhite), r), c.a)); }`,
    },
    chromaKey: {
      u: { keyColor: '#00ff00', tolerance: 0.3, softness: 0.1, spill: 0.5 },
      src: `uniform vec3 keyColor; uniform float tolerance, softness, spill;
        vec2 cbcr(vec3 c) { return vec2(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b); }
        void main() { vec4 c = T(v_uv); float d = distance(cbcr(c.rgb), cbcr(keyColor));
          float a = smoothstep(tolerance * 0.5, tolerance * 0.5 + softness * 0.5 + 0.001, d);
          vec3 r = c.rgb; float l = luma(r);
          // Suppression du débordement de couleur (vert sur les bords).
          vec3 k = normalize(keyColor + 0.0001); float s = max(0.0, dot(r, k) - l) * spill; r -= k * s;
          gl_FragColor = OUT(vec4(r, c.a * a)); }`,
    },
    lumaKey: {
      u: { threshold: 0.1, softness: 0.1, invert: 0 },
      src: `uniform float threshold, softness, invert;
        void main() { vec4 c = T(v_uv); float a = smoothstep(threshold, threshold + softness + 0.001, luma(c.rgb));
          if (invert > 0.5) a = 1.0 - a; gl_FragColor = OUT(vec4(c.rgb, c.a * a)); }`,
    },
    invert: { u: { amount: 1 }, src: `uniform float amount; void main() { vec4 c = T(v_uv); gl_FragColor = OUT(vec4(mix(c.rgb, 1.0 - c.rgb, amount), c.a)); }` },
    posterize: { u: { levels: 6 }, src: `uniform float levels; void main() { vec4 c = T(v_uv); float l = max(levels, 2.0); gl_FragColor = OUT(vec4(floor(c.rgb * l) / (l - 1.0), c.a)); }` },
    pixelate: { u: { size: 16 }, src: `uniform float size; void main() { vec2 s = max(size, 1.0) / u_res; gl_FragColor = OUT(T((floor(v_uv / s) + 0.5) * s)); }` },
    tint: {
      u: { color: '#ff8800', amount: 0.5 },
      src: `uniform vec3 color; uniform float amount; void main() { vec4 c = T(v_uv); gl_FragColor = OUT(vec4(mix(c.rgb, color * luma(c.rgb) * 1.6, amount), c.a)); }`,
    },
    duotone: {
      u: { dark: '#1b1464', light: '#ff6a88' },
      src: `uniform vec3 dark, light; void main() { vec4 c = T(v_uv); gl_FragColor = OUT(vec4(mix(dark, light, luma(c.rgb)), c.a)); }`,
    },
    wave: {
      u: { amplitude: 20, wavelength: 200, speed: 1, angle: 0 },
      src: `uniform float amplitude, wavelength, speed, angle;
        void main() { float a = angle * 0.0174533; vec2 d = vec2(cos(a), sin(a)); vec2 px = v_uv * u_res;
          float w = sin((dot(px, vec2(-d.y, d.x)) / max(wavelength, 1.0) + u_time * speed) * 6.2832) * amplitude;
          gl_FragColor = OUT(T((px + d * w) / u_res)); }`,
    },
    turbulent: {
      u: { amount: 30, size: 120, speed: 0.5, complexity: 2 },
      src: `uniform float amount, size, speed, complexity;
        void main() { vec2 px = v_uv * u_res; vec2 p = px / max(size, 1.0); float t = u_time * speed; vec2 o = vec2(0.0); float a = 1.0;
          for (int i = 0; i < 6; i++) { if (float(i) >= complexity) break; o += (vec2(vnoise(p + t + 3.1), vnoise(p - t + 7.7)) - 0.5) * a; p *= 2.0; a *= 0.5; }
          gl_FragColor = OUT(T((px + o * amount * 2.0) / u_res)); }`,
    },
    bulge: {
      u: { cx: 0.5, cy: 0.5, radius: 300, amount: 0.6 },
      src: `uniform float cx, cy, radius, amount;
        void main() { vec2 px = v_uv * u_res; vec2 c = vec2(cx, cy) * u_res; vec2 d = px - c; float r = length(d) / max(radius, 1.0);
          if (r < 1.0) { float k = pow(r, 1.0 + amount) / max(r, 0.0001); d *= mix(1.0, k, smoothstep(1.0, 0.0, r)); }
          gl_FragColor = OUT(T((c + d) / u_res)); }`,
    },
    twirl: {
      u: { cx: 0.5, cy: 0.5, radius: 400, angle: 180 },
      src: `uniform float cx, cy, radius, angle;
        void main() { vec2 px = v_uv * u_res; vec2 c = vec2(cx, cy) * u_res; vec2 d = px - c; float r = length(d) / max(radius, 1.0);
          float a = angle * 0.0174533 * max(0.0, 1.0 - r) * max(0.0, 1.0 - r); float s = sin(a), co = cos(a);
          gl_FragColor = OUT(T((c + vec2(d.x * co - d.y * s, d.x * s + d.y * co)) / u_res)); }`,
    },
    rgbSplit: {
      u: { amount: 8, angle: 0 },
      src: `uniform float amount, angle;
        void main() { float a = angle * 0.0174533; vec2 o = vec2(cos(a), sin(a)) * amount / u_res;
          vec4 r = T(v_uv + o), g = T(v_uv), b = T(v_uv - o);
          gl_FragColor = OUT(vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)))); }`,
    },
    glitch: {
      u: { amount: 0.5, speed: 12, blocks: 24 },
      src: `uniform float amount, speed, blocks;
        void main() { float t = floor(u_time * speed); float row = floor(v_uv.y * blocks);
          float on = step(1.0 - amount * 0.6, h21(vec2(row, t)));
          float shift = (h21(vec2(row * 3.7, t + 1.0)) - 0.5) * 0.15 * amount * on;
          vec2 uv = v_uv + vec2(shift, 0.0); float s = 0.012 * amount * (0.3 + on);
          vec4 g = T(uv); vec4 r = T(uv + vec2(s, 0.0)); vec4 b = T(uv - vec2(s, 0.0));
          vec3 col = vec3(r.r, g.g, b.b);
          if (h21(vec2(t, row * 9.1)) > 1.0 - amount * 0.08) col = vec3(h21(v_uv * u_res + t));
          gl_FragColor = OUT(vec4(col, max(g.a, max(r.a, b.a)))); }`,
    },
    mirror: {
      u: { mode: 0 },
      src: `uniform float mode; void main() { vec2 uv = v_uv;
          if (mode < 0.5 || mode > 1.5) uv.x = uv.x > 0.5 ? 1.0 - uv.x : uv.x;
          if (mode > 0.5) uv.y = uv.y > 0.5 ? 1.0 - uv.y : uv.y; gl_FragColor = OUT(T(uv)); }`,
    },
    kaleidoscope: {
      u: { segments: 6, angle: 0, cx: 0.5, cy: 0.5 },
      src: `uniform float segments, angle, cx, cy;
        void main() { vec2 c = vec2(cx, cy) * u_res; vec2 d = v_uv * u_res - c; float r = length(d);
          float a = atan(d.y, d.x) + angle * 0.0174533; float seg = 6.2832 / max(segments, 1.0);
          a = mod(a, seg); a = abs(a - seg * 0.5);
          gl_FragColor = OUT(T((c + vec2(cos(a), sin(a)) * r) / u_res)); }`,
    },
    noise: {
      u: { amount: 0.15, colored: 0 },
      src: `uniform float amount, colored; void main() { vec4 c = T(v_uv); vec2 p = v_uv * u_res + fract(u_time * 13.7) * 100.0;
          vec3 n = colored > 0.5 ? vec3(h21(p), h21(p + 1.7), h21(p + 3.1)) : vec3(h21(p)); gl_FragColor = OUT(vec4(c.rgb + (n - 0.5) * amount, c.a)); }`,
    },
    // Générateur (remplace le calque) : bruit fractal animé (fumée, nuages, brouillard, fonds).
    fractalNoise: {
      u: { scale: 300, complexity: 5, evolution: 0.3, contrast: 1.2, brightness: 0, color1: '#000000', color2: '#ffffff', turbulent: 0 },
      src: `uniform float scale, complexity, evolution, contrast, brightness, turbulent; uniform vec3 color1, color2;
        void main() { vec2 p = v_uv * u_res / max(scale, 1.0); float t = u_time * evolution; float v = 0.0, a = 0.5, s = 0.0;
          for (int i = 0; i < 8; i++) { if (float(i) >= complexity) break; float n = vnoise(p + vec2(t, -t * 0.7) + float(i) * 13.1);
            if (turbulent > 0.5) n = abs(n * 2.0 - 1.0); v += n * a; s += a; p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
          v = clamp((v / s - 0.5) * contrast + 0.5 + brightness, 0.0, 1.0); gl_FragColor = OUT(vec4(mix(color1, color2, v), 1.0)); }`,
    },
    // Garde ce qui dépasse un seuil de luminosité (sert à la lueur).
    threshold: {
      u: { threshold: 0.6, softness: 0.2 },
      src: `uniform float threshold, softness; void main() { vec4 c = T(v_uv); float k = smoothstep(threshold, threshold + softness + 0.001, luma(c.rgb));
          gl_FragColor = OUT(vec4(c.rgb, c.a * k)); }`,
    },
  };
  const MATTE = `${HEAD} uniform sampler2D u_matte; uniform float u_mode;
    void main() { vec4 c = T(v_uv); vec4 m = texture2D(u_matte, v_uv); float k = u_mode < 1.5 ? m.a : luma(m.rgb) * m.a;
      if (mod(u_mode, 2.0) > 0.5) k = 1.0 - k; gl_FragColor = OUT(vec4(c.rgb, c.a * k)); }`;
  // Calque 3D : quad texturé en perspective, éclairé par les lumières de la scène.
  const VERT3D = `attribute vec2 a_pos; uniform mat4 u_mvp, u_model; uniform vec2 u_size; varying vec2 v_uv; varying vec3 v_world;
    void main() { v_uv = vec2(a_pos.x, 1.0 - a_pos.y); vec4 p = vec4((v_uv - 0.5) * u_size, 0.0, 1.0);
      v_world = (u_model * p).xyz; gl_Position = u_mvp * p; }`;
  const FRAG3D = `precision highp float; varying vec2 v_uv; varying vec3 v_world; uniform sampler2D u_tex; uniform int u_n;
    uniform vec3 u_lp[4]; uniform vec3 u_lc[4]; uniform vec3 u_lt[4]; uniform float u_ltype[4]; uniform float u_cone[4]; uniform vec3 u_normal;
    void main() { vec4 c = texture2D(u_tex, v_uv); vec3 light = vec3(1.0);
      if (u_n > 0) { light = vec3(0.0);
        for (int i = 0; i < 4; i++) { if (i >= u_n) break;
          if (u_ltype[i] > 1.5 && u_ltype[i] < 2.5) { light += u_lc[i]; continue; }
          vec3 L = u_ltype[i] > 0.5 && u_ltype[i] < 1.5 ? normalize(u_lp[i] - u_lt[i]) : normalize(u_lp[i] - v_world);
          float d = abs(dot(u_normal, L));
          if (u_ltype[i] > 2.5) { float ca = dot(-L, normalize(u_lt[i] - u_lp[i])); d *= smoothstep(cos(u_cone[i]), cos(u_cone[i] * 0.7), ca); }
          light += u_lc[i] * d; } }
      gl_FragColor = vec4(c.rgb * light * c.a, c.a); }`;

  const hex = (s) => { const c = window.Motion.parseColor(s) || [255, 255, 255, 1]; return [c[0] / 255, c[1] / 255, c[2] / 255]; };

  class MotionGL {
    constructor() {
      this.canvas = document.createElement('canvas');
      this.gl = this.canvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, alpha: true, antialias: true });
      this.ok = Boolean(this.gl);
      this.progs = new Map();
      if (!this.ok) return;
      const gl = this.gl;
      this.buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
      this.tex = this.newTex();
      this.tex2 = this.newTex();
    }
    newTex() {
      const gl = this.gl;
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
    prog(key, vs, fs) {
      if (this.progs.has(key)) return this.progs.get(key);
      const gl = this.gl;
      const sh = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader ' + key + ': ' + gl.getShaderInfoLog(s));
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      const out = { p, loc: {} };
      out.u = (n) => (n in out.loc ? out.loc[n] : (out.loc[n] = gl.getUniformLocation(p, n)));
      this.progs.set(key, out);
      return out;
    }
    size(w, h) { if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; } }
    upload(tex, src, unit = 0) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    }
    run(pr) {
      const gl = this.gl;
      gl.useProgram(pr.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      const a = gl.getAttribLocation(pr.p, 'a_pos');
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    begin(w, h) {
      const gl = this.gl;
      this.size(w, h);
      gl.viewport(0, 0, w, h);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    // Applique un effet sur un canvas (le résultat est recopié dedans). Renvoie false si l'effet n'est pas GPU.
    filter(cv, type, params, time, scale = 1) {
      const def = FX[type];
      if (!def || !this.ok) return false;
      const gl = this.gl;
      const pr = this.prog(type, VERT, HEAD + def.src);
      this.begin(cv.width, cv.height);
      this.upload(this.tex, cv);
      gl.useProgram(pr.p);
      gl.uniform1i(pr.u('u_tex'), 0);
      gl.uniform2f(pr.u('u_res'), cv.width, cv.height);
      gl.uniform1f(pr.u('u_time'), time);
      // Réglages en pixels : mis à l'échelle du rendu (aperçu réduit, export 4K…).
      const PX = ['amplitude', 'wavelength', 'amount', 'size', 'radius', 'scale'];
      for (const [k, d] of Object.entries(def.u)) {
        let v = params[k] ?? d;
        const name = (def.map && def.map[k]) || k;
        if (typeof d === 'string') gl.uniform3fv(pr.u(name), hex(v));
        else {
          v = Number(v) || 0;
          if (PX.includes(k) && !['glitch', 'noise', 'invert', 'tint'].includes(type)) v *= scale;
          gl.uniform1f(pr.u(name), v);
        }
      }
      this.run(pr);
      const ctx = cv.getContext('2d');
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'copy';
      ctx.filter = 'none';
      ctx.drawImage(this.canvas, 0, 0);
      ctx.restore();
      return true;
    }
    // Cache de piste : garde le calque là où le cache est opaque (alpha) ou clair (luminance).
    matte(cv, matteCv, mode) {
      if (!this.ok) return false;
      const gl = this.gl;
      const pr = this.prog('matte', VERT, MATTE);
      this.begin(cv.width, cv.height);
      this.upload(this.tex2, matteCv, 1);
      this.upload(this.tex, cv, 0);
      gl.useProgram(pr.p);
      gl.uniform1i(pr.u('u_tex'), 0);
      gl.uniform1i(pr.u('u_matte'), 1);
      gl.uniform2f(pr.u('u_res'), cv.width, cv.height);
      gl.uniform1f(pr.u('u_mode'), { alpha: 0, 'alpha-inverted': 1, luma: 2, 'luma-inverted': 3 }[mode] ?? 0);
      this.run(pr);
      const ctx = cv.getContext('2d');
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(this.canvas, 0, 0);
      ctx.restore();
      return true;
    }
    // Calque 3D : la texture (canvas du calque, taille W×H du rendu) posée en perspective. Résultat dans this.canvas.
    quad3d(src, mvp, model, size, normal, lights, w, h) {
      const gl = this.gl;
      const pr = this.prog('3d', VERT3D, FRAG3D);
      this.begin(w, h);
      this.upload(this.tex, src);
      gl.useProgram(pr.p);
      gl.uniform1i(pr.u('u_tex'), 0);
      gl.uniformMatrix4fv(pr.u('u_mvp'), false, new Float32Array(mvp));
      gl.uniformMatrix4fv(pr.u('u_model'), false, new Float32Array(model));
      gl.uniform2f(pr.u('u_size'), size[0], size[1]);
      gl.uniform3fv(pr.u('u_normal'), normal);
      const L = lights.slice(0, 4);
      gl.uniform1i(pr.u('u_n'), L.length);
      if (L.length) {
        const flat = (f) => new Float32Array([0, 1, 2, 3].flatMap((i) => (L[i] ? f(L[i]) : [0, 0, 0])));
        gl.uniform3fv(pr.u('u_lp[0]'), flat((l) => l.pos));
        gl.uniform3fv(pr.u('u_lc[0]'), flat((l) => l.color));
        gl.uniform3fv(pr.u('u_lt[0]'), flat((l) => l.target));
        gl.uniform1fv(pr.u('u_ltype[0]'), new Float32Array([0, 1, 2, 3].map((i) => (L[i] ? L[i].type : 0))));
        gl.uniform1fv(pr.u('u_cone[0]'), new Float32Array([0, 1, 2, 3].map((i) => (L[i] ? L[i].cone : 0.5))));
      }
      this.run(pr);
      return this.canvas;
    }
  }
  MotionGL.FX = FX;
  window.MotionGL = MotionGL;
})();
