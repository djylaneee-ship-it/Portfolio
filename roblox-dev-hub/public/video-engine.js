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
  class VideoEngine {
    constructor(canvas, project, { exporting = false } = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.exporting = exporting;
      this.els = new Map(); // id du clip → <video>/<audio>
      this.imgs = new Map(); // id du média → Image
      this.bitmaps = new Map();
      this.time = 0;
      this.playing = false;
      this.effects = null;
      this.listeners = [];
      this.setProject(project);
    }

    setProject(p) {
      this.p = p;
      this.canvas.width = p.width;
      this.canvas.height = p.height;
      const media = new Map(p.media.map((m) => [m.id, m]));
      // Éléments son / vidéo : un par clip (deux clips du même fichier jouent à des moments différents).
      const keep = new Set();
      for (const c of p.clips) {
        const m = media.get(c.media);
        if (!m) continue;
        if (c.kind === 'image') {
          if (!this.imgs.has(m.id)) { const img = new Image(); img.decoding = 'async'; img.src = m.url; this.imgs.set(m.id, img); }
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
        if ([...this.els.values()].every(ok) && [...this.imgs.values()].every(imgOk)) return true;
        await sleep(60);
      }
      return false;
    }

    clipsAt(t) {
      const tracks = this.p.tracks;
      return this.p.clips.filter((c) => t >= c.start && t < c.start + c.duration);
    }

    // Où doit être chaque son / vidéo au temps t (lecture, saut, préparation du clip suivant).
    sync(t, playing) {
      const tracks = new Map(this.p.tracks.map((x) => [x.id, x]));
      const media = new Map(this.p.media.map((m) => [m.id, m]));
      for (const c of this.p.clips) {
        const el = this.els.get(c.id);
        if (!el) continue;
        const tr = tracks.get(c.track) || {};
        const m = media.get(c.media) || {};
        const local = t - c.start;
        const active = local >= 0 && local < c.duration;
        let want = (c.in || 0) + Math.max(0, local) * (c.speed || 1);
        if (c.loop && m.duration) want = (c.in || 0) + ((want - (c.in || 0)) % Math.max(0.05, m.duration - (c.in || 0)));
        // Volume : clip × fondus × piste coupée (le gain Web Audio permet jusqu'à 200 % à l'export).
        let vol = c.muted || tr.muted || (c.kind === 'video' && tr.hidden) ? 0 : (c.volume ?? 1);
        if (c.fadeIn && local < c.fadeIn) vol *= Math.max(0, local / c.fadeIn);
        if (c.fadeOut && local > c.duration - c.fadeOut) vol *= Math.max(0, (c.duration - local) / c.fadeOut);
        if (this.gains && this.gains.get(c.id)) { this.gains.get(c.id).gain.value = active ? vol : 0; el.volume = 1; } else el.volume = Math.min(1, Math.max(0, vol));
        if (active) {
          if (Math.abs(el.playbackRate - (c.speed || 1)) > 0.001) el.playbackRate = c.speed || 1;
          if (playing) {
            if (el.paused) { if (Math.abs(el.currentTime - want) > 0.05) el.currentTime = want; el.play().catch(() => {}); }
            else if (Math.abs(el.currentTime - want) > 0.3) el.currentTime = want;
          } else {
            if (!el.paused) el.pause();
            if (Math.abs(el.currentTime - want) > 0.02 && !el.seeking) el.currentTime = want;
          }
        } else {
          if (!el.paused) el.pause();
          // Clip qui arrive dans moins de 2 s : déjà calé sur son début.
          if (local < 0 && local > -2 && Math.abs(el.currentTime - (c.in || 0)) > 0.05 && !el.seeking) el.currentTime = c.in || 0;
        }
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
    }

    // Dessine l'image au temps t.
    async draw(t) {
      const { ctx } = this;
      const W = this.p.width;
      const H = this.p.height;
      const tracks = this.p.tracks.filter((x) => x.kind !== 'audio' && !x.hidden).reverse();
      const active = this.clipsAt(t);
      // Effets en code : leurs images d'abord (asynchrones), puis tout le dessin d'un coup.
      const fx = new Map();
      if (this.effects) {
        await Promise.all(active.filter((c) => c.kind === 'effect' && tracks.some((x) => x.id === c.track)).map(async (c) => fx.set(c.id, await this.effects.render(c, t, W, H))));
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'none';
      ctx.fillStyle = this.p.background || '#000';
      ctx.fillRect(0, 0, W, H);
      for (const tr of tracks) {
        for (const c of active.filter((x) => x.track === tr.id).sort((a, b) => a.start - b.start)) this.drawClip(c, t, W, H, fx.get(c.id));
      }
      for (const b of fx.values()) if (b) b.close();
    }

    drawClip(c, t, W, H, bmp) {
      const { ctx } = this;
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
      if (st.alpha <= 0.001) return;

      ctx.save();
      if (st.wipe) { ctx.beginPath(); ctx.rect(...st.wipe); ctx.clip(); }
      if (st.circle) { ctx.beginPath(); ctx.arc(W / 2, H / 2, st.circle, 0, Math.PI * 2); ctx.clip(); }
      ctx.globalAlpha = st.alpha;
      ctx.globalCompositeOperation = !c.blend || c.blend === 'normal' ? 'source-over' : c.blend;
      const f = [c.filter || '', st.blur > 0.05 ? `blur(${(st.blur * W / 1920).toFixed(1)}px)` : ''].join(' ').trim();
      ctx.filter = f || 'none';
      ctx.translate((c.x ?? 0.5) * W + st.dx, (c.y ?? 0.5) * H + st.dy);
      if (c.rotation || st.rot) ctx.rotate(((c.rotation || 0) + st.rot) * Math.PI / 180);
      const k = (c.scale ?? 1) * st.sx;
      ctx.scale(k, k);
      if (c.kind === 'text') this.drawText(c, local, W, H);
      else if (c.kind === 'color') {
        if (c.color2) {
          const a = ((c.angle ?? 90) - 90) * Math.PI / 180;
          const r = Math.hypot(W, H) / 2;
          const g = ctx.createLinearGradient(-Math.cos(a) * r, -Math.sin(a) * r, Math.cos(a) * r, Math.sin(a) * r);
          g.addColorStop(0, c.color); g.addColorStop(1, c.color2);
          ctx.fillStyle = g;
        } else ctx.fillStyle = c.color;
        ctx.fillRect(-W / 2, -H / 2, W, H);
      } else if (c.kind === 'effect') {
        if (bmp) ctx.drawImage(bmp, -W / 2, -H / 2, W, H);
      } else {
        const src = c.kind === 'video' ? this.els.get(c.id) : this.imgs.get(c.media);
        const sw = src && (src.videoWidth || src.naturalWidth);
        const sh = src && (src.videoHeight || src.naturalHeight);
        if (sw && sh && (c.kind !== 'video' || src.readyState >= 2)) {
          let dw = sw;
          let dh = sh;
          if (c.fit === 'fill') { dw = W; dh = H; } else if (c.fit !== 'none') { const r = (c.fit === 'contain' ? Math.min : Math.max)(W / sw, H / sh); dw = sw * r; dh = sh * r; }
          try { ctx.drawImage(src, -dw / 2, -dh / 2, dw, dh); } catch {}
        }
      }
      ctx.restore();
      if (st.overlay) {
        ctx.save();
        ctx.globalAlpha = st.overlay.a;
        ctx.fillStyle = st.overlay.color;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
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

    // Texte : retour à la ligne, contour, ombre, fond, animations (machine à écrire, pop, vague…).
    drawText(c, local, W, H) {
      const { ctx } = this;
      const size = c.size || 80;
      ctx.font = `${c.italic ? 'italic ' : ''}${c.weight || 800} ${size}px "${c.font || 'Inter'}", Inter, "Segoe UI", Arial, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const raw = c.upper ? String(c.text || '').toUpperCase() : String(c.text || '');
      const maxW = (c.maxWidth || 0.9) * W;
      const lines = [];
      for (const para of raw.split('\n')) {
        let line = '';
        for (const word of para.split(' ')) {
          const test = line ? line + ' ' + word : word;
          if (line && ctx.measureText(test).width > maxW) { lines.push(line); line = word; } else line = test;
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
      const widths = lines.map((l) => ctx.measureText(l).width);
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
      let used = 0;
      let wordsUsed = 0;
      lines.forEach((line, i) => {
        let txt = line;
        if (a === 'typewriter') { txt = line.slice(0, Math.max(0, shown - used)); used += line.length; }
        if (a === 'word-by-word') { const ws = line.split(' '); txt = ws.slice(0, Math.max(0, shownWords - wordsUsed)).join(' '); wordsUsed += ws.length; }
        if (!txt) return;
        const y = -blockH / 2 + lh * (i + 0.5);
        const lw = widths[i];
        const left = c.align === 'left' ? x0 : c.align === 'right' ? x0 - lw : -lw / 2;
        if (a === 'wave') {
          let x = left;
          [...txt].forEach((ch, j) => { this.glyph(c, ch, x, y + Math.sin(local * 6 + j * 0.45) * size * 0.08); x += ctx.measureText(ch).width; });
        } else this.glyph(c, txt, left, y);
      });
    }
    glyph(c, s, x, y) {
      const { ctx } = this;
      if (c.stroke && c.strokeWidth) {
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.lineWidth = c.strokeWidth * 2;
        ctx.strokeStyle = c.stroke;
        if (c.shadow) { ctx.shadowColor = c.shadowColor || 'rgba(0,0,0,.6)'; ctx.shadowBlur = c.shadow; ctx.shadowOffsetY = c.shadow / 3; }
        ctx.strokeText(s, x, y);
        ctx.restore();
      }
      ctx.save();
      if (c.shadow && !(c.stroke && c.strokeWidth)) { ctx.shadowColor = c.shadowColor || 'rgba(0,0,0,.6)'; ctx.shadowBlur = c.shadow; ctx.shadowOffsetY = c.shadow / 3; }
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

    // Image fixe au temps t, en JPEG (pour Claude).
    async still(t, maxSide = 768) {
      await this.settle(t);
      await this.draw(t);
      const r = Math.min(1, maxSide / Math.max(this.p.width, this.p.height));
      const c = document.createElement('canvas');
      c.width = Math.round(this.p.width * r);
      c.height = Math.round(this.p.height * r);
      c.getContext('2d').drawImage(this.canvas, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.82);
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
    static format(want) {
      const mp4 = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'];
      const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
      const list = want === 'webm' ? [...webm, ...mp4] : [...mp4, ...webm];
      const type = list.find((x) => window.MediaRecorder && MediaRecorder.isTypeSupported(x));
      return type ? { type, ext: type.startsWith('video/mp4') ? 'mp4' : 'webm' } : null;
    }
    async record({ format = 'mp4', onProgress, shouldStop } = {}) {
      const fmt = VideoEngine.format(format);
      if (!fmt) throw new Error('This window cannot record video (MediaRecorder missing)');
      if (!this.duration) throw new Error('The timeline is empty');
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
      await this.settle(0);
      await this.draw(0);
      const fps = this.p.fps || 30;
      const stream = new MediaStream([...this.canvas.captureStream(fps).getVideoTracks(), ...this.dest.stream.getAudioTracks()]);
      const px = this.p.width * this.p.height;
      const rec = new MediaRecorder(stream, { mimeType: fmt.type, videoBitsPerSecond: Math.round(Math.min(40e6, Math.max(4e6, px * fps * 0.2))), audioBitsPerSecond: 192e3 });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const stopped = new Promise((r) => { rec.onstop = r; });
      rec.start(1000);
      const t0 = performance.now();
      let lastProgress = 0;
      let cancelled = false;
      // Horloge par minuterie (pas requestAnimationFrame) : l'export continue même fenêtre cachée.
      while (true) {
        const t = (performance.now() - t0) / 1000;
        if (t >= this.duration) break;
        if (shouldStop && shouldStop()) { cancelled = true; break; }
        this.sync(t, true);
        await this.draw(t);
        if (onProgress && performance.now() - lastProgress > 500) { lastProgress = performance.now(); onProgress(t / this.duration); }
        await sleep(Math.max(1, 1000 / fps - 4));
      }
      await this.draw(this.duration - 0.001);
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
