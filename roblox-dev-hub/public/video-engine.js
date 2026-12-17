// ---------- Moteur de l'éditeur vidéo : dessine un projet sur un canvas (aperçu, images pour Claude, export) ----------
// Les clips visibles sont dessinés piste par piste (la piste du haut de la liste passe devant), avec position,
// échelle, rotation, filtre CSS, mode de fusion, animation et transitions. Les sons et vidéos sont des éléments
// <video>/<audio> calés sur le temps ; à l'export, leur son passe par Web Audio vers le MediaRecorder.
// Effets en code (clips « effect ») : exécutés dans un Worker lui-même dans un iframe sandbox (origine opaque,
// sans accès à l'app), arrêté s'il dépasse le temps.
(function () {
  const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  const easeBack = (x) => { x = Math.min(1, Math.max(0, x)); const c = 1.70158; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  const noise = (t) => Math.abs(Math.sin(t * 12.9898) * 43758.5453) % 1;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- Effets en code ----------
  const WORKER_SRC = `
    const fns = {}; const cvs = {};
    onmessage = (e) => {
      const m = e.data;
      if (m.type === 'code') {
        try { fns[m.id] = new Function('ctx', 't', 'p', 'w', 'h', 'params', 'local', 'duration', '"use strict";' + m.code); postMessage({ type: 'ok', id: m.id }); }
        catch (er) { fns[m.id] = null; postMessage({ type: 'error', id: m.id, error: String(er && er.message || er) }); }
        return;
      }
      if (m.type === 'frame') {
        let c = cvs[m.id];
        if (!c || c.width !== m.w || c.height !== m.h) c = cvs[m.id] = new OffscreenCanvas(m.w, m.h);
        const ctx = c.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none'; ctx.clearRect(0, 0, m.w, m.h);
        let error = '';
        try { if (fns[m.id]) fns[m.id](ctx, m.t, m.p, m.w, m.h, m.params || {}, m.local, m.duration); } catch (er) { error = String(er && er.message || er); }
        const bmp = c.transferToImageBitmap();
        postMessage({ type: 'frame', id: m.id, seq: m.seq, bmp, error }, [bmp]);
      }
    };`;
  const FRAME_SRC = `<!doctype html><script>
    let w = null;
    const start = () => { w = new Worker('data:text/javascript,' + encodeURIComponent(${JSON.stringify(WORKER_SRC)})); w.onmessage = (e) => parent.postMessage(e.data, '*', e.data.bmp ? [e.data.bmp] : []); };
    start();
    onmessage = (e) => { if (e.data && e.data.type === 'restart') { w.terminate(); start(); return; } w.postMessage(e.data); };
  <\/script>`;

  class EffectRunner {
    constructor() {
      this.frame = document.createElement('iframe');
      this.frame.setAttribute('sandbox', 'allow-scripts');
      this.frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;top:-10px;opacity:0;pointer-events:none;border:0';
      this.frame.srcdoc = FRAME_SRC;
      this.ready = new Promise((r) => { this.frame.onload = () => r(); });
      document.body.appendChild(this.frame);
      this.seq = 0;
      this.wait = new Map();
      this.codes = new Map();
      this.errors = new Map();
      this.onMsg = (e) => {
        if (e.source !== this.frame.contentWindow || !e.data) return;
        const m = e.data;
        if (m.type === 'error') this.errors.set(m.id, m.error);
        if (m.type === 'ok') this.errors.delete(m.id);
        if (m.type === 'frame') {
          if (m.error) this.errors.set(m.id, m.error);
          const f = this.wait.get(m.seq);
          if (f) { this.wait.delete(m.seq); f(m.bmp); } else if (m.bmp) m.bmp.close();
        }
      };
      window.addEventListener('message', this.onMsg);
    }
    post(m) { this.frame.contentWindow.postMessage(m, '*'); }
    async render(c, t, w, h) {
      await this.ready;
      if (this.codes.get(c.id) !== c.code) { this.codes.set(c.id, c.code); this.post({ type: 'code', id: c.id, code: c.code || '' }); }
      const seq = ++this.seq;
      const local = t - c.start;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          // Effet trop lent (boucle infinie ?) : le Worker est relancé, l'effet est marqué en erreur.
          this.wait.delete(seq);
          this.errors.set(c.id, 'Effect too slow (over 1.5 s per frame): stopped');
          this.codes.clear();
          this.post({ type: 'restart' });
          resolve(null);
        }, 1500);
        this.wait.set(seq, (bmp) => { clearTimeout(timer); resolve(bmp); });
        this.post({ type: 'frame', id: c.id, seq, t, p: local / c.duration, w, h, params: c.params, local, duration: c.duration });
      });
    }
    destroy() { window.removeEventListener('message', this.onMsg); this.frame.remove(); }
  }

  // ---------- Moteur ----------
  const MO = () => window.Motion;
  const INVISIBLE = ['audio', 'camera', 'light', 'null'];
  const ENV_RATE = 20; // valeurs d'enveloppe sonore par seconde (op « media »)
  class VideoEngine {
    // scale : taille du rendu / taille du projet (export 4K d'un projet 1080p, aperçu réduit…).
    constructor(canvas, project, { exporting = false, scale = 1, depth = 0 } = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.exporting = exporting;
      this.k = scale;
      this.depth = depth;
      this.els = new Map(); // id du clip → <video>/<audio>
      this.imgs = new Map(); // id du média → Image
      this.comps = new Map(); // id du projet imbriqué → moteur
      this.pool = []; // canvas de calques réutilisés
      this.time = 0;
      this.playing = false;
      this.effects = null;
      this.gl = null;
      this.exprErrors = new Map();
      this.listeners = [];
      this.setProject(project);
    }

    setProject(p) {
      this.p = p;
      this.canvas.width = Math.round(p.width * this.k);
      this.canvas.height = Math.round(p.height * this.k);
      this.byId = new Map(p.clips.map((c) => [c.id, c]));
      this.mediaById = new Map(p.media.map((m) => [m.id, m]));
      const media = this.mediaById;
      // Éléments son / vidéo : un par clip (deux clips du même fichier jouent à des moments différents).
      const keep = new Set();
      for (const c of p.clips) {
        const m = media.get(c.media);
        if (c.kind === 'comp' && c.comp && !this.comps.has(c.comp) && this.depth < 3) this.loadComp(c.comp);
        if (!m) continue;
        if (c.kind === 'image' || c.kind === 'particles' || c.kind === 'shape') {
          if (m.kind === 'image' && !this.imgs.has(m.id)) { const img = new Image(); img.decoding = 'async'; img.src = m.url; this.imgs.set(m.id, img); }
          continue;
        }
        if (c.kind !== 'video' && c.kind !== 'audio') continue;
        keep.add(c.id);
        let el = this.els.get(c.id);
        if (el && el.dataset.src !== m.url) { this.dropEl(c.id); el = null; }
        if (!el) {
          el = document.createElement(c.kind === 'video' ? 'video' : 'audio');
          el.preload = 'auto';
          el.playsInline = true;
          el.dataset.src = m.url;
          el.src = m.url;
          // À l'arrêt : redessine dès que l'image demandée est prête.
          if (c.kind === 'video') { const redraw = () => { if (!this.playing && !this.exporting && this.els.get(c.id) === el) this.redraw(); }; el.addEventListener('seeked', redraw); el.addEventListener('loadeddata', redraw); }
          if (this.audio) this.wire(c.id, el);
          this.els.set(c.id, el);
        }
      }
      for (const id of [...this.els.keys()]) if (!keep.has(id)) this.dropEl(id);
      this.duration = p.clips.reduce((x, c) => Math.max(x, c.start + c.duration), 0);
      if (p.clips.some((c) => c.kind === 'effect') && !this.effects) this.effects = new EffectRunner();
    }
    // Composition imbriquée (pré-composition) : un autre projet dessiné comme un calque.
    async loadComp(id) {
      this.comps.set(id, null);
      try {
        const r = await fetch('/api/video/' + encodeURIComponent(id));
        if (!r.ok) return;
        const sub = await r.json();
        if (!this.comps.has(id)) return;
        this.comps.set(id, new VideoEngine(document.createElement('canvas'), sub, { exporting: this.exporting, scale: this.k, depth: this.depth + 1 }));
        if (!this.playing) this.redraw();
      } catch {}
    }
    dropEl(id) {
      const el = this.els.get(id);
      if (!el) return;
      el.pause();
      el.removeAttribute('src');
      el.load();
      this.els.delete(id);
      if (this.gains) this.gains.delete(id);
    }
    on(fn) { this.listeners.push(fn); }
    emit(ev) { for (const f of this.listeners) f(ev); }

    // Médias prêts (au plus ms) : les vidéos ont une image, les images sont décodées.
    async whenReady(ms = 15000) {
      const until = Date.now() + ms;
      const ok = (el) => el.readyState >= 2 || el.error;
      const imgOk = (img) => img.complete;
      while (Date.now() < until) {
        if ([...this.els.values()].every(ok) && [...this.imgs.values()].every(imgOk) && [...this.comps.values()].every((e) => e !== null)) {
          for (const e of this.comps.values()) if (e) await e.whenReady(Math.max(0, until - Date.now()));
          return true;
        }
        await sleep(60);
      }
      return false;
    }

    clipsAt(t) {
      return this.p.clips.filter((c) => t >= c.start && t < c.start + c.duration);
    }

    // Contexte des expressions (taille, images/s, niveau du son).
    env(index = 0) {
      return { fps: this.p.fps || 30, width: this.p.width, height: this.p.height, errors: this.exprErrors, index, audio: (ref, time, smooth) => this.audioLevel(ref, time, smooth) };
    }
    // Niveau sonore (0 à 1) au temps « time » : tous les sons du montage, ou un clip, une piste, un média (id ou nom).
    audioLevel(ref, time, smooth = 0) {
      const at = (tt) => {
        let sum = 0;
        for (const c of this.p.clips) {
          if (c.kind !== 'audio' && c.kind !== 'video') continue;
          if (ref && ![c.id, c.track, c.media, c.name].includes(ref)) continue;
          const m = this.mediaById.get(c.media);
          if (!m || !Array.isArray(m.env) || c.muted) continue;
          const local = tt - c.start;
          if (local < 0 || local >= c.duration) continue;
          const mt = (c.in || 0) + local * (c.speed || 1);
          const v = m.env[Math.floor(mt * ENV_RATE)];
          if (v !== undefined) sum += (v / 100) * (c.volume ?? 1);
        }
        return Math.min(1, sum);
      };
      if (!smooth) return at(time);
      let s = 0, n = 0;
      for (let d = -smooth; d <= smooth + 1e-6; d += 1 / ENV_RATE) { s += at(time + d); n++; }
      return s / Math.max(1, n);
    }

    // Où doit être chaque son / vidéo au temps t (lecture, saut, préparation du clip suivant).
    sync(t, playing) {
      const tracks = new Map(this.p.tracks.map((x) => [x.id, x]));
      const media = this.mediaById;
      const env = this.env();
      for (const c of this.p.clips) {
        const el = this.els.get(c.id);
        if (!el) continue;
        const tr = tracks.get(c.track) || {};
        const m = media.get(c.media) || {};
        const local = t - c.start;
        const active = local >= 0 && local < c.duration;
        let want = (c.in || 0) + Math.max(0, local) * (c.speed || 1);
        // Remappage temporel : la clé « time » donne directement le temps dans le fichier.
        const remap = c.keys && c.keys.time;
        if (remap) want = Math.max(0, Number(MO().propValue(c, 'time', Math.max(0, local), want, env)) || 0);
        else if (c.loop && m.duration) want = (c.in || 0) + ((want - (c.in || 0)) % Math.max(0.05, m.duration - (c.in || 0)));
        // Volume : clip (animable) × fondus × piste coupée (le gain Web Audio permet jusqu'à 200 % à l'export).
        let vol = c.muted || tr.muted || (c.kind === 'video' && tr.hidden) ? 0 : Number((c.keys && c.keys.volume) || (c.expr && c.expr.volume) ? MO().propValue(c, 'volume', local, c.volume ?? 1, env) : c.volume ?? 1) || 0;
        if (c.fadeIn && local < c.fadeIn) vol *= Math.max(0, local / c.fadeIn);
        if (c.fadeOut && local > c.duration - c.fadeOut) vol *= Math.max(0, (c.duration - local) / c.fadeOut);
        if (this.gains && this.gains.get(c.id)) { this.gains.get(c.id).gain.value = active ? vol : 0; el.volume = 1; } else el.volume = Math.min(1, Math.max(0, vol));
        if (active) {
          const rate = remap ? 1 : c.speed || 1;
          if (Math.abs(el.playbackRate - rate) > 0.001) el.playbackRate = rate;
          // Remappage : l'image est calée à chaque fois (pas de lecture continue).
          if (playing && !remap) {
            if (el.paused) { if (Math.abs(el.currentTime - want) > 0.05) el.currentTime = want; el.play().catch(() => {}); }
            else if (Math.abs(el.currentTime - want) > 0.3) el.currentTime = want;
          } else {
            if (!el.paused) el.pause();
            if (Math.abs(el.currentTime - want) > (remap && playing ? 0.04 : 0.02) && !el.seeking) el.currentTime = want;
          }
        } else {
          if (!el.paused) el.pause();
          // Clip qui arrive dans moins de 2 s : déjà calé sur son début.
          if (local < 0 && local > -2 && Math.abs(el.currentTime - (c.in || 0)) > 0.05 && !el.seeking) el.currentTime = c.in || 0;
        }
      }
      for (const c of this.p.clips) {
        const sub = c.kind === 'comp' && this.comps.get(c.comp);
        if (sub) { const local = t - c.start; sub.sync(Math.max(0, local * (c.speed || 1)), playing && local >= 0 && local < c.duration); }
      }
    }

    // Attend que les vidéos visibles au temps t soient calées (images fixes pour Claude, début d'export).
    async settle(t) {
      this.sync(t, false);
      const until = Date.now() + 4000;
      while (Date.now() < until) {
        const busy = this.clipsAt(t).some((c) => { const el = this.els.get(c.id); return el && c.kind === 'video' && (el.seeking || el.readyState < 2); });
        if (!busy) break;
        await sleep(30);
      }
      for (const c of this.clipsAt(t)) { const sub = c.kind === 'comp' && this.comps.get(c.comp); if (sub) await sub.settle((t - c.start) * (c.speed || 1)); }
    }

    // ---------- Calques ----------
    layer(i) {
      const w = this.canvas.width, h = this.canvas.height;
      let c = this.pool[i];
      if (!c) c = this.pool[i] = document.createElement('canvas');
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      g.filter = 'none';
      g.shadowColor = 'transparent';
      g.clearRect(0, 0, w, h);
      return c;
    }
    glx() { if (!this.gl && window.MotionGL) this.gl = new MotionGL(); return this.gl && this.gl.ok ? this.gl : null; }

    // État d'animation d'un clip (préréglages d'animation + transitions d'entrée / sortie).
    animState(c, t, W, H) {
      const local = t - c.start;
      const p = Math.min(1, Math.max(0, local / c.duration));
      const s = c.animStrength ?? 1;
      const st = { alpha: c.opacity ?? 1, sx: 1, dx: 0, dy: 0, rot: 0, blur: 0, overlay: null, wipe: null, circle: null };
      switch (c.animation) {
        case 'zoom-in': st.sx *= 1 + 0.2 * s * p; break;
        case 'zoom-out': st.sx *= 1 + 0.2 * s * (1 - p); break;
        case 'pan-left': st.dx = (0.5 - p) * 0.12 * s * W; st.sx *= 1 + 0.13 * s; break;
        case 'pan-right': st.dx = (p - 0.5) * 0.12 * s * W; st.sx *= 1 + 0.13 * s; break;
        case 'pan-up': st.dy = (0.5 - p) * 0.12 * s * H; st.sx *= 1 + 0.13 * s; break;
        case 'pan-down': st.dy = (p - 0.5) * 0.12 * s * H; st.sx *= 1 + 0.13 * s; break;
        case 'kenburns': st.sx *= 1.05 + 0.15 * s * p; st.dx = (p - 0.5) * 0.05 * s * W; st.dy = (0.5 - p) * 0.04 * s * H; break;
        case 'shake': st.dx = (Math.sin(t * 47) * 6 + Math.sin(t * 23) * 4) * s * W / 1920; st.dy = (Math.cos(t * 41) * 6 + Math.sin(t * 31) * 3) * s * W / 1920; break;
        case 'pulse': st.sx *= 1 + 0.04 * s * Math.sin(t * Math.PI * 2.4); break;
        case 'spin': st.rot += 360 * s * p; break;
        case 'float': st.dy = Math.sin(t * 2) * 0.012 * s * H; break;
        case 'sway': st.rot += Math.sin(t * 1.5) * 3 * s; break;
      }
      const tin = c.transitionIn;
      const tout = c.transitionOut;
      if (tin && local < tin.duration) this.trans(st, tin.type, local / tin.duration, 'in', t, W, H);
      if (tout && local > c.duration - tout.duration) this.trans(st, tout.type, (c.duration - local) / tout.duration, 'out', t, W, H);
      return st;
    }

    // Matrice du calque au temps t (avec ses parents : leur position, rotation et échelle s'appliquent).
    matrixOf(c, t, st, depth = 0) {
      const W = this.p.width, H = this.p.height;
      const r = MO().resolve(c, t - c.start, this.env());
      const par = r.parent && depth < 8 && this.byId.get(r.parent);
      if (!par || par.id === c.id) return MO().layerMatrix(r, W, H, st ? { dx: st.dx, dy: st.dy, k: st.sx, rot: st.rot } : {});
      // Enfant : x, y relatifs au parent (0.5, 0.5 = sur le parent).
      const pm = this.matrixOf(par, t, null, depth + 1);
      const own = MO().layerMatrix({ ...r, x: r.x - 0.5, y: r.y - 0.5 }, W, H, st ? { dx: st.dx, dy: st.dy, k: st.sx, rot: st.rot } : {});
      return MO().M.mul(pm, own);
    }

    // Caméra active (la plus haute) et lumières, pour les calques 3D.
    scene(t, active) {
      const W = this.p.width, H = this.p.height;
      const env = this.env();
      const camC = active.filter((c) => c.kind === 'camera').sort((a, b) => this.order(a) - this.order(b))[0];
      const cam = camC ? MO().resolve(camC, t - camC.start, env) : {};
      const zoom = +cam.zoom || W * 1.3889;
      const eye = [(cam.x ?? 0.5) * W, (cam.y ?? 0.5) * H, cam.z ?? -zoom];
      const target = [(cam.poiX ?? 0.5) * W, (cam.poiY ?? 0.5) * H, +cam.poiZ || 0];
      let view = MO().M.lookAt(eye, target);
      if (cam.roll) view = MO().M.mul(MO().M.rz(-cam.roll), view);
      const n = 1, f = 200000;
      const proj = [zoom / (W / 2), 0, 0, 0, 0, -zoom / (H / 2), 0, 0, 0, 0, (f + n) / (f - n), 1, 0, 0, (-2 * f * n) / (f - n), 0];
      const lights = active.filter((c) => c.kind === 'light').map((lc) => {
        const l = MO().resolve(lc, t - lc.start, env);
        const col = MO().parseColor(l.color || '#ffffff') || [255, 255, 255, 1];
        const k = l.intensity ?? 1;
        return {
          type: { point: 0, parallel: 1, ambient: 2, spot: 3 }[l.lightType] ?? 0, cone: ((l.cone ?? 60) * Math.PI) / 360,
          pos: [(l.x ?? 0.5) * W, (l.y ?? 0.3) * H, l.z ?? -600], target: [(l.poiX ?? 0.5) * W, (l.poiY ?? 0.5) * H, +l.poiZ || 0],
          color: [col[0] / 255 * k, col[1] / 255 * k, col[2] / 255 * k],
        };
      });
      return { view, proj, eye, cam, zoom, lights, vp: MO().M.mul(proj, view) };
    }
    order(c) { const i = this.p.tracks.findIndex((x) => x.id === c.track); return i < 0 ? 999 : i; }

    // Dessine l'image au temps t.
    async draw(t) {
      const { ctx } = this;
      const W = this.p.width;
      const H = this.p.height;
      const K = this.k;
      const tracks = this.p.tracks.filter((x) => x.kind !== 'audio' && !x.hidden).reverse();
      const active = this.clipsAt(t);
      const visible = new Set(tracks.map((x) => x.id));
      // Effets en code et compositions imbriquées : leurs images d'abord (asynchrones), puis tout le dessin d'un coup.
      const fx = new Map();
      if (this.effects) await Promise.all(active.filter((c) => c.kind === 'effect' && visible.has(c.track)).map(async (c) => fx.set(c.id, await this.effects.render(c, t, W, H))));
      await Promise.all(active.filter((c) => c.kind === 'comp' && visible.has(c.track)).map(async (c) => { const sub = this.comps.get(c.comp); if (sub) await sub.draw(Math.max(0, (t - c.start) * (c.speed || 1))); }));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'none';
      ctx.fillStyle = this.p.background || '#000';
      ctx.fillRect(0, 0, W * K, H * K);
      // Calques servant de cache à un autre calque : pas dessinés eux-mêmes.
      const mattes = new Set(active.filter((c) => c.matte && c.matte.layer).map((c) => c.matte.layer));
      const list = [];
      for (const tr of tracks) for (const c of active.filter((x) => x.track === tr.id).sort((a, b) => a.start - b.start)) if (!INVISIBLE.includes(c.kind) && !mattes.has(c.id)) list.push(c);
      const sc = list.some((c) => c.threeD) ? this.scene(t, active) : null;
      // Calques 3D qui se suivent : triés du plus loin au plus proche de la caméra.
      for (let i = 0; i < list.length;) {
        if (!list[i].threeD) { await this.drawLayer(list[i], t, fx, sc); i++; continue; }
        let j = i;
        while (j < list.length && list[j].threeD) j++;
        const group = list.slice(i, j).map((c) => {
          const m = this.matrixOf(c, t, null);
          const p = MO().M.apply(sc.view, [m[12], m[13], m[14]]);
          return { c, d: p[2] };
        }).sort((a, b) => b.d - a.d);
        for (const g of group) await this.drawLayer(g.c, t, fx, sc);
        i = j;
      }
      for (const b of fx.values()) if (b) b.close();
    }

    // Un calque : contenu, flou de mouvement, effets, masques, cache, puis composition (2D ou 3D).
    async drawLayer(c, t, fx, sc) {
      const { ctx } = this;
      const W = this.p.width, H = this.p.height, K = this.k;
      const local = t - c.start;
      const env = this.env(this.order(c));
      const r = MO().resolve(c, local, env);
      const st = this.animState(r, t, W, H);
      if (st.alpha <= 0.001) return;
      const blend = !r.blend || r.blend === 'normal' ? 'source-over' : r.blend;
      const cssBlur = st.blur > 0.05 ? `blur(${(st.blur * W / 1920 * K).toFixed(1)}px)` : '';
      const fxList = Array.isArray(r.fx) ? r.fx.filter((f) => f && f.on !== false) : [];
      const masks = Array.isArray(r.masks) ? r.masks.filter((m) => m && m.on !== false) : [];
      const simple = !r.threeD && !fxList.length && !masks.length && !r.matte && !r.motionBlur && r.kind !== 'adjust';
      const setM = (g, m) => g.setTransform(m[0] * K, m[1] * K, m[4] * K, m[5] * K, m[12] * K, m[13] * K);

      if (simple) {
        ctx.save();
        if (st.wipe || st.circle) {
          ctx.setTransform(K, 0, 0, K, 0, 0);
          ctx.beginPath();
          if (st.wipe) ctx.rect(...st.wipe); else ctx.arc(W / 2, H / 2, st.circle, 0, Math.PI * 2);
          ctx.clip();
        }
        ctx.globalAlpha = st.alpha;
        ctx.globalCompositeOperation = blend;
        ctx.filter = [r.filter ? this.scaleFilter(r.filter) : '', cssBlur].join(' ').trim() || 'none';
        setM(ctx, this.matrixOf(c, t, st));
        this.content(ctx, r, local, fx);
        ctx.restore();
        this.overlay(st);
        return;
      }

      // Calque d'effets (adjustment layer) : agit sur tout ce qui est dessiné en dessous.
      const L = this.layer(0);
      const g = L.getContext('2d');
      if (r.kind === 'adjust') {
        g.filter = r.filter ? this.scaleFilter(r.filter) : 'none';
        g.drawImage(this.canvas, 0, 0);
        g.filter = 'none';
      } else {
        g.filter = [r.filter ? this.scaleFilter(r.filter) : '', r.threeD ? '' : cssBlur].join(' ').trim() || 'none';
        const echo = fxList.find((f) => f.type === 'echo');
        if (r.threeD) {
          // Calque 3D : contenu à plat au centre, la caméra le place ensuite.
          g.setTransform(K, 0, 0, K, (W / 2) * K, (H / 2) * K);
          this.content(g, r, local, fx);
        } else if (r.motionBlur || echo) {
          // Flou de mouvement : plusieurs instants du calque superposés (obturateur 180°). Écho : copies dans le passé.
          const fps = this.p.fps || 30;
          const n = echo ? Math.max(1, Math.min(20, Math.round(echo.count ?? 4))) : Math.max(2, Math.min(16, Math.round(r.motionBlurSamples || 8)));
          for (let i = n - 1; i >= 0; i--) {
            const tt = echo ? t - i * (echo.delay ?? 0.08) : t - (i / (n - 1)) * ((r.shutter ?? 180) / 360) / fps;
            if (tt < c.start) continue;
            const rr = MO().resolve(c, tt - c.start, env);
            g.globalAlpha = echo ? Math.pow(echo.decay ?? 0.6, i) : 1 / (n - i);
            setM(g, this.matrixOf(c, tt, this.animState(rr, tt, W, H)));
            this.content(g, rr, tt - c.start, fx);
          }
          g.globalAlpha = 1;
        } else {
          setM(g, this.matrixOf(c, t, st));
          this.content(g, r, local, fx);
        }
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.filter = 'none';
      for (const f of fxList) this.applyFx(L, f, local, r);
      if (masks.length) this.applyMasks(L, masks, r.threeD ? null : this.matrixOf(c, t, st));
      if (r.matte && r.matte.layer) {
        const src = this.byId.get(r.matte.layer);
        if (src && t >= src.start && t < src.start + src.duration) {
          const Mc = this.layer(1);
          const mg = Mc.getContext('2d');
          const rs = MO().resolve(src, t - src.start, env);
          mg.globalAlpha = rs.opacity ?? 1;
          setM(mg, this.matrixOf(src, t, this.animState(rs, t, W, H)));
          this.content(mg, rs, t - src.start, fx);
          mg.setTransform(1, 0, 0, 1, 0, 0);
          if (Array.isArray(rs.masks) && rs.masks.length) this.applyMasks(Mc, rs.masks.filter((m) => m && m.on !== false), rs.threeD ? null : this.matrixOf(src, t, this.animState(rs, t, W, H)));
          const gl = this.glx();
          if (!gl || !gl.matte(L, Mc, r.matte.mode || 'alpha')) {
            // Sans WebGL : cache alpha seulement.
            g.globalCompositeOperation = /inverted/.test(r.matte.mode || '') ? 'destination-out' : 'destination-in';
            g.drawImage(Mc, 0, 0);
            g.globalCompositeOperation = 'source-over';
          }
        } else if (!/inverted/.test(r.matte.mode || '')) return; // cache absent à cet instant : rien de visible
      }

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (st.wipe || st.circle) {
        ctx.setTransform(K, 0, 0, K, 0, 0);
        ctx.beginPath();
        if (st.wipe) ctx.rect(...st.wipe); else ctx.arc(W / 2, H / 2, st.circle, 0, Math.PI * 2);
        ctx.clip();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      }
      ctx.globalAlpha = st.alpha;
      ctx.globalCompositeOperation = blend;
      const gl = r.threeD && sc ? this.glx() : null;
      if (gl) {
        const model = this.matrixOf(c, t, st);
        const nz = MO().M.apply(model, [0, 0, 1]);
        const o = [model[12], model[13], model[14]];
        const nrm = [nz[0] - o[0], nz[1] - o[1], nz[2] - o[2]];
        const nl = Math.hypot(...nrm) || 1;
        const out = gl.quad3d(L, MO().M.mul(sc.vp, model), model, [W, H], nrm.map((x) => x / nl), sc.lights, W * K, H * K);
        // Profondeur de champ : flou selon l'écart à la distance de mise au point.
        let f = cssBlur;
        if (sc.cam.dof) {
          const d = Math.hypot(o[0] - sc.eye[0], o[1] - sc.eye[1], o[2] - sc.eye[2]);
          const focus = +sc.cam.focus || sc.zoom;
          const b = (sc.cam.aperture ?? 25) * Math.abs(d - focus) / Math.max(1, focus) * K;
          if (b > 0.3) f = (f + ` blur(${Math.min(80, b).toFixed(1)}px)`).trim();
        }
        ctx.filter = f || 'none';
        ctx.drawImage(out, 0, 0);
      } else {
        // Sans WebGL : calque 3D dessiné à plat.
        ctx.drawImage(L, 0, 0);
      }
      ctx.restore();
      this.overlay(st);
    }
    overlay(st) {
      if (!st.overlay) return;
      const { ctx } = this;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = st.overlay.a;
      ctx.fillStyle = st.overlay.color;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.restore();
    }
    // Filtres CSS : les flous et ombres en pixels suivent l'échelle du rendu.
    scaleFilter(f) {
      if (this.k === 1) return f;
      return f.replace(/(-?\d*\.?\d+)px/g, (_, n) => `${(parseFloat(n) * this.k).toFixed(2)}px`);
    }

    // Contenu d'un calque, centré sur l'origine (repère du calque).
    content(g, c, local, fx) {
      const W = this.p.width, H = this.p.height;
      if (c.kind === 'text') this.drawText(g, c, local, W, H);
      else if (c.kind === 'color') {
        if (c.color2) {
          const a = ((c.angle ?? 90) - 90) * Math.PI / 180;
          const r = Math.hypot(W, H) / 2;
          const gr = c.gradType === 'radial' ? g.createRadialGradient(0, 0, 0, 0, 0, r) : g.createLinearGradient(-Math.cos(a) * r, -Math.sin(a) * r, Math.cos(a) * r, Math.sin(a) * r);
          gr.addColorStop(0, c.color); gr.addColorStop(1, c.color2);
          g.fillStyle = gr;
        } else g.fillStyle = c.color;
        g.fillRect(-W / 2, -H / 2, W, H);
      } else if (c.kind === 'shape') MO().drawShape(g, c);
      else if (c.kind === 'particles') {
        g.save();
        g.translate(-W / 2, -H / 2);
        MO().drawParticles(g, c, local, W, H, c.media ? this.imgs.get(c.media) : null);
        g.restore();
      } else if (c.kind === 'effect') {
        const bmp = fx && fx.get(c.id);
        if (bmp) g.drawImage(bmp, -W / 2, -H / 2, W, H);
      } else if (c.kind === 'comp') {
        const sub = this.comps.get(c.comp);
        if (sub) this.drawSource(g, c, sub.canvas, sub.p.width, sub.p.height);
      } else if (c.kind === 'video' || c.kind === 'image') {
        const src = c.kind === 'video' ? this.els.get(c.id) : this.imgs.get(c.media);
        const sw = src && (src.videoWidth || src.naturalWidth);
        const sh = src && (src.videoHeight || src.naturalHeight);
        if (sw && sh && (c.kind !== 'video' || src.readyState >= 2)) this.drawSource(g, c, src, sw, sh);
      }
    }
    drawSource(g, c, src, sw, sh) {
      const W = this.p.width, H = this.p.height;
      let dw = sw;
      let dh = sh;
      if (c.fit === 'fill') { dw = W; dh = H; } else if (c.fit !== 'none') { const r = (c.fit === 'contain' ? Math.min : Math.max)(W / sw, H / sh); dw = sw * r; dh = sh * r; }
      try { g.drawImage(src, -dw / 2, -dh / 2, dw, dh); } catch {}
    }

    // Effets d'un calque (dans l'ordre de la liste). Sur GPU quand c'est possible, sinon en canvas 2D.
    applyFx(L, f, local, c) {
      const K = this.k;
      const W = this.p.width, H = this.p.height;
      const g = L.getContext('2d');
      const copy = () => { const T = this.layer(2); T.getContext('2d').drawImage(L, 0, 0); return T; };
      const amt = (v, d) => (v === undefined || v === null ? d : Number(v));
      switch (f.type) {
        case 'echo': return; // déjà fait au dessin du contenu
        case 'blur': {
          const T = copy();
          g.clearRect(0, 0, L.width, L.height);
          g.filter = `blur(${(amt(f.radius, 10) * K).toFixed(1)}px)`;
          g.drawImage(T, 0, 0);
          g.filter = 'none';
          return;
        }
        case 'glow': {
          const T = copy();
          const gl = this.glx();
          if (gl) gl.filter(T, 'threshold', { threshold: amt(f.threshold, 0.5), softness: amt(f.softness, 0.3) }, local, K);
          const tg = T.getContext('2d');
          if (f.color) { tg.globalCompositeOperation = 'source-in'; tg.fillStyle = f.color; tg.fillRect(0, 0, T.width, T.height); tg.globalCompositeOperation = 'source-over'; }
          g.globalCompositeOperation = 'lighter';
          const passes = Math.max(1, Math.min(4, Math.ceil(amt(f.intensity, 1.5))));
          g.globalAlpha = Math.min(1, amt(f.intensity, 1.5) / passes);
          for (let i = 0; i < passes; i++) { g.filter = `blur(${(amt(f.radius, 30) * K * (1 + i * 0.6)).toFixed(1)}px)`; g.drawImage(T, 0, 0); }
          g.filter = 'none'; g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
          return;
        }
        case 'directionalBlur': case 'radialBlur': {
          const T = copy();
          g.clearRect(0, 0, L.width, L.height);
          const n = 14;
          const a = (amt(f.angle, 0) * Math.PI) / 180;
          const len = amt(f.length, 40) * K;
          const cx = amt(f.cx, 0.5) * L.width, cy = amt(f.cy, 0.5) * L.height;
          for (let i = 0; i < n; i++) {
            const k = i / (n - 1) - 0.5;
            g.globalAlpha = 1 / (i + 1);
            g.save();
            if (f.type === 'directionalBlur') g.translate(Math.cos(a) * len * k, Math.sin(a) * len * k);
            else { const s = 1 + amt(f.amount, 0.15) * (k + 0.5); g.translate(cx, cy); g.scale(s, s); g.translate(-cx, -cy); }
            g.drawImage(T, 0, 0);
            g.restore();
          }
          g.globalAlpha = 1;
          return;
        }
        case 'dropShadow': {
          const T = copy();
          g.clearRect(0, 0, L.width, L.height);
          const a = (amt(f.angle, 135) * Math.PI) / 180;
          const d = amt(f.distance, 12) * K;
          const col = MO().parseColor(f.color || '#000000') || [0, 0, 0, 1];
          g.shadowColor = MO().colorStr([col[0], col[1], col[2], amt(f.opacity, 0.6)]);
          g.shadowBlur = amt(f.softness, 18) * K;
          g.shadowOffsetX = Math.cos(a) * d;
          g.shadowOffsetY = Math.sin(a) * d;
          g.drawImage(T, 0, 0);
          g.shadowColor = 'transparent';
          return;
        }
        case 'stroke': {
          // Contour autour de la forme du calque (Stroke / Outline).
          const T = copy();
          const w = amt(f.width, 6) * K;
          const S = this.layer(3);
          const sg = S.getContext('2d');
          for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; sg.drawImage(T, Math.cos(a) * w, Math.sin(a) * w); }
          sg.globalCompositeOperation = 'source-in';
          sg.fillStyle = f.color || '#ffffff';
          sg.fillRect(0, 0, S.width, S.height);
          g.globalCompositeOperation = 'destination-over';
          g.drawImage(S, 0, 0);
          g.globalCompositeOperation = 'source-over';
          return;
        }
        case 'fill': {
          g.globalCompositeOperation = 'source-atop';
          g.globalAlpha = amt(f.opacity, 1);
          g.fillStyle = f.color || '#ffffff';
          g.fillRect(0, 0, L.width, L.height);
          g.globalAlpha = 1;
          g.globalCompositeOperation = 'source-over';
          return;
        }
        case 'gradientRamp': {
          g.globalCompositeOperation = f.keepAlpha ? 'source-atop' : 'source-over';
          const gr = g.createLinearGradient(amt(f.x1, 0.5) * L.width, amt(f.y1, 0) * L.height, amt(f.x2, 0.5) * L.width, amt(f.y2, 1) * L.height);
          gr.addColorStop(0, f.color1 || '#000000'); gr.addColorStop(1, f.color2 || '#ffffff');
          g.fillStyle = gr;
          g.fillRect(0, 0, L.width, L.height);
          g.globalCompositeOperation = 'source-over';
          return;
        }
        case 'vignette': {
          g.globalCompositeOperation = 'source-atop';
          const gr = g.createRadialGradient(L.width / 2, L.height / 2, Math.min(L.width, L.height) * amt(f.size, 0.35), L.width / 2, L.height / 2, Math.max(L.width, L.height) * 0.75);
          gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${amt(f.amount, 0.7)})`);
          g.fillStyle = gr;
          g.fillRect(0, 0, L.width, L.height);
          g.globalCompositeOperation = 'source-over';
          return;
        }
        case 'lightning': g.setTransform(K, 0, 0, K, 0, 0); MO().drawLightning(g, f, local, W, H); g.setTransform(1, 0, 0, 1, 0, 0); return;
        case 'lensFlare': g.setTransform(K, 0, 0, K, 0, 0); MO().drawFlare(g, f, W, H); g.setTransform(1, 0, 0, 1, 0, 0); return;
        default: {
          const gl = this.glx();
          if (gl) try { gl.filter(L, f.type, f, local, K); } catch (e) { this.exprErrors.set(c.id + ':fx', e.message); }
        }
      }
    }
    // Masques : addition, soustraction, intersection, inversion, contour adouci, opacité.
    // Coordonnées en fractions de l'image, calque au repos (centré, sans rotation) : le masque suit ensuite le calque.
    applyMasks(L, masks, mat) {
      const K = this.k;
      const W = this.p.width, H = this.p.height;
      const Mk = this.layer(4);
      const mg = Mk.getContext('2d');
      masks.forEach((m, i) => {
        const tmp = this.layer(5);
        const tg = tmp.getContext('2d');
        if (mat) { tg.setTransform(mat[0] * K, mat[1] * K, mat[4] * K, mat[5] * K, mat[12] * K, mat[13] * K); tg.translate(-W / 2, -H / 2); }
        else tg.setTransform(K, 0, 0, K, 0, 0);
        tg.filter = m.feather ? `blur(${(m.feather * K).toFixed(1)}px)` : 'none';
        tg.fillStyle = `rgba(255,255,255,${m.opacity ?? 1})`;
        const path = MO().maskPath(m, W, H);
        if (m.invert) { tg.beginPath(); tg.rect(-W, -H, W * 3, H * 3); const p2 = new Path2D(); p2.addPath(path); p2.rect(-W, -H, W * 3, H * 3); tg.fill(p2, 'evenodd'); }
        else tg.fill(path);
        const mode = i === 0 && (m.mode || 'add') !== 'subtract' ? 'add' : m.mode || 'add';
        if (i === 0 && mode === 'subtract') { mg.fillStyle = '#fff'; mg.fillRect(0, 0, Mk.width, Mk.height); }
        mg.globalCompositeOperation = mode === 'subtract' ? 'destination-out' : mode === 'intersect' ? 'destination-in' : 'source-over';
        mg.drawImage(tmp, 0, 0);
        mg.globalCompositeOperation = 'source-over';
      });
      const g = L.getContext('2d');
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(Mk, 0, 0);
      g.globalCompositeOperation = 'source-over';
    }

    trans(st, type, q, dir, t, W, H) {
      q = Math.min(1, Math.max(0, q));
      const e = ease(q);
      const sign = dir === 'in' ? 1 : -1;
      switch (type) {
        case 'fade': st.alpha *= q; break;
        case 'fade-black': st.overlay = { color: '#000', a: 1 - q }; break;
        case 'fade-white': st.overlay = { color: '#fff', a: 1 - q }; break;
        case 'flash': st.overlay = { color: '#fff', a: (1 - q) * 0.9 }; break;
        case 'slide-left': st.dx += (1 - e) * W * sign; break;
        case 'slide-right': st.dx -= (1 - e) * W * sign; break;
        case 'slide-up': st.dy += (1 - e) * H * sign; break;
        case 'slide-down': st.dy -= (1 - e) * H * sign; break;
        case 'zoom-in': st.sx *= 0.5 + 0.5 * e; st.alpha *= q; break;
        case 'zoom-out': st.sx *= 1 + (1 - e) * 0.8; st.alpha *= q; break;
        case 'blur': st.blur += (1 - q) * 30; st.alpha *= Math.min(1, q * 1.5); break;
        case 'spin': st.rot += (1 - e) * 180 * -sign; st.sx *= 0.3 + 0.7 * e; st.alpha *= q; break;
        case 'wipe-left': st.wipe = dir === 'in' ? [W * (1 - e), 0, W * e + 1, H] : [0, 0, W * e + 1, H]; break;
        case 'wipe-right': st.wipe = dir === 'in' ? [0, 0, W * e + 1, H] : [W * (1 - e), 0, W * e + 1, H]; break;
        case 'wipe-up': st.wipe = dir === 'in' ? [0, H * (1 - e), W, H * e + 1] : [0, 0, W, H * e + 1]; break;
        case 'circle': st.circle = Math.max(0.5, e * Math.hypot(W, H) / 2); break;
        case 'glitch': {
          const k = 1 - q;
          st.dx += (noise(t * 7.1) - 0.5) * 0.08 * W * k;
          st.dy += (noise(t * 3.3) - 0.5) * 0.02 * H * k;
          if (noise(t * 11) > 0.6) st.alpha *= 0.4 + 0.6 * q;
          break;
        }
      }
    }

    // Texte : retour à la ligne, contour, ombre, fond, animations (machine à écrire, pop, vague…),
    // interlettrage et animateurs par caractère (sélecteur de plage façon After Effects).
    drawText(ctx, c, local, W, H) {
      const size = c.size || 80;
      ctx.font = `${c.italic ? 'italic ' : ''}${c.weight || 800} ${size}px "${c.font || 'Inter'}", Inter, "Segoe UI", Arial, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const track = +c.tracking || 0;
      const meas = (s) => ctx.measureText(s).width + (track ? track * [...s].length : 0);
      const raw = c.upper ? String(c.text || '').toUpperCase() : String(c.text || '');
      const maxW = (c.maxWidth || 0.9) * W;
      const lines = [];
      for (const para of raw.split('\n')) {
        let line = '';
        for (const word of para.split(' ')) {
          const test = line ? line + ' ' + word : word;
          if (line && meas(test) > maxW) { lines.push(line); line = word; } else line = test;
        }
        lines.push(line);
      }
      const lh = size * (c.lineHeight || 1.15);
      const total = lines.join('').length;
      const words = raw.split(/\s+/).filter(Boolean).length;
      let shown = total;
      let shownWords = words;
      let alpha = 1;
      let dy = 0;
      let dx = 0;
      let k = 1;
      const a = c.textAnim || 'none';
      if (a === 'typewriter') shown = Math.floor(total * Math.min(1, local / Math.max(0.4, Math.min(2.5, c.duration * 0.5, total * 0.05))));
      if (a === 'word-by-word') shownWords = Math.min(words, Math.floor(local / Math.max(0.12, Math.min(0.45, c.duration * 0.6 / Math.max(1, words)))) + 1);
      if (a === 'pop') k = easeBack(local / 0.4);
      if (a === 'zoom') { k = 1.6 - 0.6 * ease(local / 0.5); alpha = Math.min(1, local / 0.35); }
      if (a === 'fade-up') { alpha = Math.min(1, local / 0.5); dy = (1 - ease(local / 0.6)) * size * 0.8; }
      if (a === 'slide-up') { alpha = Math.min(1, local / 0.3); dy = (1 - ease(local / 0.5)) * size * 2; }
      if (a === 'slide-left') { alpha = Math.min(1, local / 0.3); dx = (1 - ease(local / 0.55)) * W * 0.25; }
      if (a === 'bounce') dy = -Math.abs(Math.sin(local * 7)) * size * 0.25 * Math.max(0, 1 - local / 1.4);
      if (a === 'flicker' && local < 0.8) alpha = noise(local * 37) > 0.45 ? 1 : 0.15;
      ctx.globalAlpha *= Math.max(0, alpha);
      ctx.translate(dx, dy);
      ctx.scale(k, k);
      const widths = lines.map((l) => meas(l));
      const blockW = Math.max(...widths, 1);
      const blockH = lines.length * lh;
      const x0 = c.align === 'left' ? -blockW / 2 : c.align === 'right' ? blockW / 2 : 0;
      if (c.bg) {
        const pad = size * 0.3;
        ctx.save();
        ctx.fillStyle = c.bg;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-blockW / 2 - pad, -blockH / 2 - pad * 0.6, blockW + pad * 2, blockH + pad * 1.2, size * 0.25); else ctx.rect(-blockW / 2 - pad, -blockH / 2 - pad * 0.6, blockW + pad * 2, blockH + pad * 1.2);
        ctx.fill();
        ctx.restore();
      }
      const anims = Array.isArray(c.animators) ? c.animators.filter((x) => x && x.on !== false) : [];
      const perChar = anims.length || track || a === 'wave';
      let used = 0;
      let wordsUsed = 0;
      let ci = 0, wi = 0;
      const nChars = lines.reduce((s, l) => s + [...l].length, 0);
      lines.forEach((line, i) => {
        let txt = line;
        if (a === 'typewriter') { txt = line.slice(0, Math.max(0, shown - used)); used += line.length; }
        if (a === 'word-by-word') { const ws = line.split(' '); txt = ws.slice(0, Math.max(0, shownWords - wordsUsed)).join(' '); wordsUsed += ws.length; }
        const y = -blockH / 2 + lh * (i + 0.5);
        const lw = widths[i];
        const left = c.align === 'left' ? x0 : c.align === 'right' ? x0 - lw : -lw / 2;
        if (!perChar) { if (txt) this.glyph(ctx, c, txt, left, y); return; }
        let x = left;
        [...line].forEach((ch, j) => {
          const cw = ctx.measureText(ch).width;
          const visible = j < [...txt].length;
          if (ch === ' ') wi++;
          let gx = 0, gy = 0, gs = 1, gr = 0, ga = 1, gt = 0, fill = null, gb = 0;
          for (const an of anims) {
            const units = an.basedOn === 'words' ? Math.max(1, words) : an.basedOn === 'lines' ? lines.length : Math.max(1, nChars);
            const idx = an.basedOn === 'words' ? wi : an.basedOn === 'lines' ? i : ci;
            const amt = this.selector(an, (idx + 0.5) / units) * ((an.amount ?? 100) / 100);
            if (!amt) continue;
            gx += (an.x || 0) * amt; gy += (an.y || 0) * amt; gr += (an.rotation || 0) * amt; gt += (an.tracking || 0) * amt; gb += (an.blur || 0) * amt;
            if (an.scale !== undefined) gs *= 1 + (an.scale - 1) * amt;
            if (an.opacity !== undefined) ga *= 1 + (an.opacity - 1) * amt;
            if (an.fill) fill = MO().mix(c.color || '#ffffff', an.fill, amt);
          }
          if (a === 'wave') gy += Math.sin(local * 6 + ci * 0.45) * size * 0.08;
          if (visible && ga > 0.002 && ch !== ' ') {
            ctx.save();
            ctx.translate(x + cw / 2 + gx, y + gy);
            if (gr) ctx.rotate((gr * Math.PI) / 180);
            if (gs !== 1) ctx.scale(gs, gs);
            ctx.globalAlpha *= Math.min(1, ga);
            if (gb > 0.2) ctx.filter = `blur(${(gb * this.k).toFixed(1)}px)`;
            this.glyph(ctx, fill ? { ...c, color: fill } : c, ch, -cw / 2, 0);
            ctx.restore();
          }
          x += cw + track + gt;
          ci++;
        });
        wi++;
      });
    }
    // Sélecteur de plage : part du texte touchée (0 à 1) à la position u (0 à 1), selon début, fin, décalage et forme.
    selector(an, u) {
      const off = (an.offset || 0) / 100;
      let s = (an.start ?? 0) / 100 + off, e = (an.end ?? 100) / 100 + off;
      if (e < s) [s, e] = [e, s];
      const span = Math.max(1e-4, e - s);
      const k = (u - s) / span;
      const sm = Math.max(0, Math.min(1, (an.smooth ?? 0) / 100));
      switch (an.shape || 'square') {
        case 'rampUp': return Math.max(0, Math.min(1, k));
        case 'rampDown': return Math.max(0, Math.min(1, 1 - k));
        case 'triangle': return k < 0 || k > 1 ? 0 : 1 - Math.abs(k * 2 - 1);
        case 'round': return k < 0 || k > 1 ? 0 : Math.sin(k * Math.PI);
        case 'smooth': return k < 0 || k > 1 ? 0 : (1 - Math.cos(k * Math.PI * 2)) / 2;
        default: {
          if (sm <= 0) return u >= s && u < e ? 1 : 0;
          const edge = sm * 0.5 * span + 1e-4;
          return Math.max(0, Math.min(1, (u - s + edge / 2) / edge, (e - u + edge / 2) / edge));
        }
      }
    }
    glyph(ctx, c, s, x, y) {
      if (c.stroke && c.strokeWidth) {
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.lineWidth = c.strokeWidth * 2;
        ctx.strokeStyle = c.stroke;
        if (c.shadow) { ctx.shadowColor = c.shadowColor || 'rgba(0,0,0,.6)'; ctx.shadowBlur = c.shadow * this.k; ctx.shadowOffsetY = (c.shadow / 3) * this.k; }
        ctx.strokeText(s, x, y);
        ctx.restore();
      }
      ctx.save();
      if (c.shadow && !(c.stroke && c.strokeWidth)) { ctx.shadowColor = c.shadowColor || 'rgba(0,0,0,.6)'; ctx.shadowBlur = c.shadow * this.k; ctx.shadowOffsetY = (c.shadow / 3) * this.k; }
      ctx.fillStyle = c.color || '#fff';
      ctx.fillText(s, x, y);
      ctx.restore();
    }

    // ---------- Lecture (aperçu) ----------
    // Un seul nouveau dessin à la fois (plusieurs vidéos peuvent finir de se caler en même temps).
    redraw() {
      if (this.redrawing) return;
      this.redrawing = true;
      requestAnimationFrame(async () => { try { await this.draw(this.time); } finally { this.redrawing = false; } });
    }
    async seek(t) {
      this.time = Math.max(0, Math.min(t, this.duration || 0));
      this.sync(this.time, this.playing);
      if (!this.playing) { await this.draw(this.time); this.emit({ type: 'time', t: this.time }); }
    }
    play() {
      if (this.playing) return;
      if (this.time >= this.duration - 0.02) this.time = 0;
      this.playing = true;
      this.t0 = performance.now() - this.time * 1000;
      const tick = async () => {
        if (!this.playing) return;
        this.time = (performance.now() - this.t0) / 1000;
        if (this.time >= this.duration) { this.time = this.duration; this.pause(); return; }
        this.sync(this.time, true);
        if (!this.busy) { this.busy = true; await this.draw(this.time); this.busy = false; }
        this.emit({ type: 'time', t: this.time });
        this.raf = requestAnimationFrame(tick);
      };
      this.emit({ type: 'play' });
      this.raf = requestAnimationFrame(tick);
    }
    pause() {
      this.playing = false;
      cancelAnimationFrame(this.raf);
      this.sync(this.time, false);
      this.draw(this.time);
      this.emit({ type: 'pause', t: this.time });
    }

    // Image fixe au temps t, en JPEG (pour Claude) ou PNG (image exportée).
    async still(t, maxSide = 768, type = 'image/jpeg') {
      await this.settle(t);
      await this.draw(t);
      const r = Math.min(1, maxSide / Math.max(this.canvas.width, this.canvas.height));
      const c = document.createElement('canvas');
      c.width = Math.round(this.canvas.width * r);
      c.height = Math.round(this.canvas.height * r);
      c.getContext('2d').drawImage(this.canvas, 0, 0, c.width, c.height);
      return c.toDataURL(type, 0.85);
    }

    // ---------- Export (temps réel) : canvas + sons → MediaRecorder ----------
    wire(id, el) {
      try {
        const src = this.audio.createMediaElementSource(el);
        const g = this.audio.createGain();
        g.gain.value = 0;
        src.connect(g).connect(this.dest);
        this.gains.set(id, g);
      } catch {}
    }
    // Moteur « de calcul » seulement (matrices, expressions), sans charger les médias.
    static math(p) {
      const e = Object.create(VideoEngine.prototype);
      Object.assign(e, { p, k: 1, exprErrors: new Map(), byId: new Map(p.clips.map((c) => [c.id, c])), mediaById: new Map(p.media.map((m) => [m.id, m])) });
      return e;
    }
    static format(want) {
      const mp4 = ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'];
      const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
      const list = want === 'webm' ? [...webm, ...mp4] : [...mp4, ...webm];
      const type = list.find((x) => window.MediaRecorder && MediaRecorder.isTypeSupported(x));
      return type ? { type, ext: type.startsWith('video/mp4') ? 'mp4' : 'webm' } : null;
    }
    // Options : format, fps, bitrate (Mb/s), from / to (zone de travail, en secondes).
    async record({ format = 'mp4', fps: wantFps, bitrate, from = 0, to, onProgress, shouldStop } = {}) {
      const fmt = VideoEngine.format(format);
      if (!fmt) throw new Error('This window cannot record video (MediaRecorder missing)');
      if (!this.duration) throw new Error('The timeline is empty');
      const t0s = Math.max(0, Math.min(from || 0, this.duration - 0.1));
      const t1s = Math.max(t0s + 0.1, Math.min(to || this.duration, this.duration));
      this.audio = new AudioContext();
      this.dest = this.audio.createMediaStreamDestination();
      this.gains = new Map();
      for (const [id, el] of this.els) this.wire(id, el);
      // Un son silencieux garde la piste audio vivante même sans aucun son dans le montage.
      const osc = this.audio.createConstantSource();
      const mute = this.audio.createGain();
      mute.gain.value = 0;
      osc.connect(mute).connect(this.dest);
      osc.start();
      await this.audio.resume();
      await this.whenReady();
      await this.settle(t0s);
      await this.draw(t0s);
      const fps = [24, 25, 30, 50, 60].includes(Number(wantFps)) ? Number(wantFps) : this.p.fps || 30;
      const stream = new MediaStream([...this.canvas.captureStream(fps).getVideoTracks(), ...this.dest.stream.getAudioTracks()]);
      const px = this.canvas.width * this.canvas.height;
      const bps = bitrate ? Math.round(Math.min(120, Math.max(1, Number(bitrate))) * 1e6) : Math.round(Math.min(60e6, Math.max(4e6, px * fps * 0.2)));
      const rec = new MediaRecorder(stream, { mimeType: fmt.type, videoBitsPerSecond: bps, audioBitsPerSecond: 192e3 });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const stopped = new Promise((r) => { rec.onstop = r; });
      rec.start(1000);
      const start = performance.now();
      let lastProgress = 0;
      let cancelled = false;
      // Horloge par minuterie (pas requestAnimationFrame) : l'export continue même fenêtre cachée.
      while (true) {
        const t = t0s + (performance.now() - start) / 1000;
        if (t >= t1s) break;
        if (shouldStop && shouldStop()) { cancelled = true; break; }
        this.sync(t, true);
        await this.draw(t);
        if (onProgress && performance.now() - lastProgress > 500) { lastProgress = performance.now(); onProgress((t - t0s) / (t1s - t0s)); }
        await sleep(Math.max(1, 1000 / fps - 4));
      }
      await this.draw(t1s - 0.001);
      await sleep(120);
      rec.stop();
      await stopped;
      for (const el of this.els.values()) el.pause();
      osc.stop();
      this.audio.close();
      if (cancelled) throw Object.assign(new Error('Export cancelled'), { cancelled: true });
      return { blob: new Blob(chunks, { type: fmt.type.split(';')[0] }), ext: fmt.ext };
    }

    destroy() {
      this.playing = false;
      cancelAnimationFrame(this.raf);
      for (const id of [...this.els.keys()]) this.dropEl(id);
      if (this.effects) this.effects.destroy();
      for (const e of this.comps.values()) if (e) e.destroy();
      this.comps.clear();
      if (this.audio && this.audio.state !== 'closed') this.audio.close();
    }
  }

  // Exemples d'effets en code pour le panneau Effets (Claude peut écrire les siens : même signature).
  const CODE_PRESETS = {
    snow: `const n = params.count || 160;\nfor (let i = 0; i < n; i++) {\n  const x = ((i * 97.3 + Math.sin(t * 0.6 + i) * 40) % w + w) % w;\n  const y = ((i * 53.7 + t * (40 + (i % 7) * 18)) % h);\n  const r = 1.5 + (i % 5);\n  ctx.fillStyle = 'rgba(255,255,255,' + (0.5 + (i % 3) * 0.2) + ')';\n  ctx.beginPath(); ctx.arc(x, y, r * w / 1920, 0, 7); ctx.fill();\n}`,
    rain: `ctx.strokeStyle = 'rgba(180,200,255,0.45)';\nctx.lineWidth = 2 * w / 1920;\nfor (let i = 0; i < (params.count || 220); i++) {\n  const x = (i * 131.7) % w;\n  const y = ((i * 71.3 + t * 1400) % (h + 80)) - 40;\n  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 8, y + 34); ctx.stroke();\n}`,
    confetti: `const cols = ['#ff4d6d', '#ffd166', '#06d6a0', '#4cc9f0', '#b388ff'];\nfor (let i = 0; i < (params.count || 140); i++) {\n  const x = (i * 89.1 + Math.sin(t * 2 + i) * 30) % w;\n  const y = ((i * 37.9 + t * (180 + (i % 5) * 60)) % (h + 40)) - 20;\n  ctx.save(); ctx.translate(x, y); ctx.rotate(t * 3 + i);\n  ctx.fillStyle = cols[i % cols.length]; ctx.fillRect(-6, -3, 12, 6);\n  ctx.restore();\n}`,
    vignette: `const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);\ng.addColorStop(0, 'rgba(0,0,0,0)');\ng.addColorStop(1, 'rgba(0,0,0,' + (params.strength ?? 0.75) + ')');\nctx.fillStyle = g; ctx.fillRect(0, 0, w, h);`,
    grain: `const img = ctx.createImageData(w / 4 | 0, h / 4 | 0);\nfor (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 28; }\nconst c = new OffscreenCanvas(img.width, img.height); c.getContext('2d').putImageData(img, 0, 0);\nctx.imageSmoothingEnabled = false; ctx.drawImage(c, 0, 0, w, h);`,
    lightLeak: `const x = w * (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(t * 0.7)));\nconst g = ctx.createRadialGradient(x, h * 0.3, 0, x, h * 0.3, w * 0.6);\ng.addColorStop(0, 'rgba(255,160,60,0.55)'); g.addColorStop(1, 'rgba(255,60,120,0)');\nctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);`,
    particles: `for (let i = 0; i < (params.count || 90); i++) {\n  const a = i * 2.4 + t * 0.3; const r = (i * 37 % 100) / 100;\n  const x = w / 2 + Math.cos(a) * r * w * 0.5; const y = h / 2 + Math.sin(a * 1.3) * r * h * 0.5;\n  const g = ctx.createRadialGradient(x, y, 0, x, y, 18 * w / 1920);\n  g.addColorStop(0, params.color || 'rgba(120,200,255,0.9)'); g.addColorStop(1, 'rgba(120,200,255,0)');\n  ctx.fillStyle = g; ctx.fillRect(x - 20, y - 20, 40, 40);\n}`,
    progressBar: `ctx.fillStyle = params.color || '#7c5cff';\nctx.fillRect(0, h - 14 * h / 1080, w * p, 14 * h / 1080);`,
    letterbox: `const b = h * (params.size ?? 0.11);\nctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, b); ctx.fillRect(0, h - b, w, b);`,
  };

  window.VideoEngine = VideoEngine;
  window.VIDEO_CODE_PRESETS = CODE_PRESETS;
})();
