// ---------- Éditeur vidéo (page #/video) : montage façon InVideo, que Claude pilote aussi par MCP (outils video_*) ----------
// Icônes du kit par type de calque (timeline, inspecteur).
const VD_KIND_ICO = { video: 'film', image: 'image', audio: 'mic', text: 'edit', color: 'palette', effect: 'wand', shape: 'grid', particles: 'spark', null: 'target', camera: 'video', light: 'spark', adjust: 'sliders', comp: 'layers' };
// Données et banques de médias dans le serveur (video.js), rendu dans public/video-engine.js. Ici : liste des projets,
// éditeur (aperçu, timeline, réglages du clip, médias, bibliothèques, textes, effets, sites) et les rendus demandés
// par Claude (images, export), pris par la fenêtre de l'app. Utilise les outils de app.js.
const VD_TRANSITIONS = ['none', 'fade', 'fade-black', 'fade-white', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'zoom-in', 'zoom-out', 'blur', 'wipe-left', 'wipe-right', 'wipe-up', 'circle', 'spin', 'glitch', 'flash'];
const VD_ANIMS = ['none', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'pan-up', 'pan-down', 'kenburns', 'shake', 'pulse', 'spin', 'float', 'sway'];
const VD_TEXT_ANIMS = ['none', 'typewriter', 'pop', 'fade-up', 'slide-up', 'slide-left', 'bounce', 'wave', 'zoom', 'flicker', 'word-by-word'];
const VD_BLENDS = ['normal', 'screen', 'multiply', 'overlay', 'lighter', 'darken', 'lighten', 'color-dodge', 'difference', 'soft-light', 'hard-light'];
const VD_FILTERS = {
  cinema: 'contrast(1.15) saturate(1.1) brightness(0.95)', bw: 'grayscale(1) contrast(1.2)', vintage: 'sepia(0.45) contrast(1.05) saturate(0.85) brightness(1.05)',
  vivid: 'saturate(1.6) contrast(1.1)', cold: 'hue-rotate(-12deg) saturate(1.1) brightness(1.02)', warm: 'sepia(0.25) saturate(1.3) hue-rotate(-8deg)',
  dream: 'blur(1.5px) brightness(1.15) saturate(1.2)', noir: 'grayscale(1) contrast(1.6) brightness(0.85)', fade: 'contrast(0.85) brightness(1.1) saturate(0.8)',
  neon: 'saturate(2) contrast(1.3) hue-rotate(15deg)',
};
const VD_FONTS = ['Inter', 'Arial', 'Impact', 'Georgia', 'Verdana', 'Trebuchet MS', 'Segoe UI', 'Times New Roman', 'Courier New', 'Comic Sans MS'];
const VD_FORMATS = ['16:9', '9:16', '1:1', '4:5', '4:3'];
// Modèles de texte du panneau Texte.
const VD_TEXTS = {
  title: { size: 130, weight: 900, textAnim: 'pop', stroke: '#000000', strokeWidth: 4, shadow: 18 },
  subtitle: { size: 70, weight: 600, textAnim: 'fade-up', y: 0.62 },
  caption: { size: 54, weight: 700, y: 0.86, bg: 'rgba(0,0,0,0.6)', textAnim: 'word-by-word', shadow: 0 },
  lower: { size: 56, weight: 800, x: 0.3, y: 0.82, align: 'left', bg: '#7c5cff', textAnim: 'slide-left', shadow: 0, maxWidth: 0.5 },
  quote: { size: 76, weight: 500, italic: true, textAnim: 'typewriter', font: 'Georgia' },
  neon: { size: 120, weight: 800, color: '#7df9ff', shadow: 45, shadowColor: '#00e5ff', textAnim: 'flicker' },
  meme: { size: 110, weight: 900, font: 'Impact', upper: true, stroke: '#000000', strokeWidth: 8, y: 0.15, shadow: 0 },
  hook: { size: 100, weight: 900, upper: true, color: '#ffe14d', stroke: '#000000', strokeWidth: 6, textAnim: 'bounce' },
};
const VD_COLORS = [['#0f0c29', '#302b63'], ['#ff512f', '#dd2476'], ['#11998e', '#38ef7d'], ['#000000', ''], ['#ffffff', ''], ['#7c5cff', '#00d4ff']];

let VD = null; // état de l'éditeur ouvert
function vdStop() {
  if (!VD) return;
  clearInterval(VD.poll);
  if (VD.engine) VD.engine.destroy();
  if (VD.preview) VD.preview.pause();
  document.removeEventListener('keydown', VD.onKey);
  VD = null;
}
const vdNames = (key, ids) => { const n = t(key).split('|'); return Object.fromEntries(ids.map((id, i) => [id, n[i] || id])); };
const vdTime = (s) => { s = Math.max(0, s || 0); const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s % 1) * 10)}`; };
const vdOpts = (ids, names, sel) => ids.map((id) => `<option value="${esc(id)}" ${id === sel ? 'selected' : ''}>${esc(names[id] || id)}</option>`).join('');

async function renderVideo(params) {
  vdStop();
  const id = params.get('p');
  if (id) return renderVideoEditor(id);
  const { projects } = await api('/video');
  view.innerHTML = `
    ${pageHead(t('navsec.create'), t('vd.title'), t('vd.sub'), `<button class="btn" id="vd-keys">${icon('key')}<span>${t('vd.libraries')}</span></button><button class="btn" id="vd-export-any">${icon('film')}<span>${t('vd.exportProject')}…</span></button><button class="btn primary" id="vd-new">${icon('plus')}<span>${t('vd.new')}</span></button>`)}
    <div class="panel vd-claude" data-spot><b>${icon('chat')} ${t('vd.claudeTitle')}</b><p class="muted">${t('vd.claudeText')}</p></div>
    ${projects.length ? `<div class="vd-projects">${projects.map((p) => `<a class="vd-proj panel" href="#/video?p=${esc(p.id)}" data-spot>
        <span class="vd-cover" style="aspect-ratio:${p.width}/${p.height}">${p.cover ? (p.cover.kind === 'video' ? `<video src="${esc(p.cover.url)}#t=0.5" muted preload="metadata"></video>` : `<img src="${esc(p.cover.url)}" alt="">`) : icon('film')}</span>
        <b>${esc(p.name)}</b><small class="muted">${p.width}×${p.height} · ${vdTime(p.duration)} · ${t('vd.nClips', { n: p.clips })}${p.exports ? ` · ${t('vd.nExports', { n: p.exports })}` : ''}</small>
        <small class="muted">${ago(p.updatedAt)}</small>
        <span class="vd-proj-acts"><button class="btn" data-exp="${esc(p.id)}" ${p.clips ? '' : 'disabled'}>${icon('film')}<span>${t('vd.export')}</span></button></span>
        <button class="icon-btn vd-del" data-del="${esc(p.id)}" title="${t('vd.delete')}" aria-label="${t('vd.delete')}">${icon('x')}</button></a>`).join('')}</div>`
      : uiEmpty({ ico: 'video', title: t('vd.empty'), text: t('vd.emptyText') })}`;
  $('#vd-new').onclick = vdNewProject;
  $('#vd-keys').onclick = vdKeysModal;
  // Export sans ouvrir le projet : on choisit le projet, puis les réglages d'export ; le rendu se fait dans cette fenêtre.
  const exportProject = async (id) => {
    try { moExportModal(await api('/video/' + id), 0); } catch (er) { toast(er.message, true); }
  };
  $$('[data-exp]').forEach((b) => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); exportProject(b.dataset.exp); });
  $('#vd-export-any').onclick = () => {
    const ok = projects.filter((p) => p.clips);
    if (!ok.length) return toast(t('vd.emptyTimeline'), true);
    openModal(`<h2>${icon('film')} ${t('vd.exportProject')}</h2><p class="muted">${t('vd.pickProject')}</p>
      <div class="vd-pick">${ok.map((p) => `<button class="vd-pick-row" data-pick="${esc(p.id)}"><b>${esc(p.name)}</b><small class="muted">${p.width}×${p.height} · ${vdTime(p.duration)}</small></button>`).join('')}</div>`);
    $$('[data-pick]').forEach((b) => b.onclick = () => exportProject(b.dataset.pick));
  };
  $$('[data-del]').forEach((b) => b.onclick = async (e) => {
    e.preventDefault();
    if (!confirm(t('vd.deleteAsk'))) return;
    await api('/video/' + b.dataset.del, { method: 'DELETE' }).catch((er) => toast(er.message, true));
    renderVideo(new URLSearchParams());
  });
}

function vdNewProject() {
  openModal(`<h2>${t('vd.new')}</h2>
    <form id="vdn" class="tm-form">
      <input class="input" id="vdn-name" placeholder="${t('vd.namePh')}" required>
      <div class="row"><select class="select" id="vdn-format">${VD_FORMATS.map((f) => `<option value="${f}">${f} · ${t('vd.fmt.' + f.replace(':', '-'))}</option>`).join('')}</select>
        <select class="select" id="vdn-fps">${[24, 25, 30, 60].map((f) => `<option ${f === 30 ? 'selected' : ''}>${f}</option>`).join('')}</select></div>
      <button class="btn primary">${t('vd.create')}</button>
    </form>`);
  $('#vdn').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const p = await api('/video', { method: 'POST', body: { name: $('#vdn-name').value, format: $('#vdn-format').value, fps: Number($('#vdn-fps').value) } });
      closeModal();
      location.hash = '#/video?p=' + p.id;
    } catch (er) { toast(er.message, true); }
  };
  setTimeout(() => $('#vdn-name').focus(), 50);
}

// Clés gratuites des banques (gardées sur ce PC).
async function vdKeysModal() {
  const k = await api('/video/keys');
  openModal(`<h2>${icon('key')} ${t('vd.libraries')}</h2><p class="muted">${t('vd.keysText')}</p>
    <div class="vd-keys">${k.sources.map((s) => `<div class="vd-key"><b>${esc(s.name)}</b><small class="muted">${s.kinds.map((x) => t('vd.kind.' + x)).join(' · ')}</small>
      ${s.needsKey ? `<input class="input" type="password" data-key="${s.id}" placeholder="${s.hasKey ? '••••••••  ' + t('vd.keySaved') : t('vd.keyPh')}"><a href="${esc(s.site)}" target="_blank" rel="noopener">${t('vd.getKey')}</a>` : `<span class="vd-ok">✓ ${t('vd.noKey')}</span>`}</div>`).join('')}</div>
    <p class="muted small">${t('vd.pixabayMusic')}</p>
    <div class="row" style="margin-top:12px"><button class="btn primary" id="vdk-save">${t('vd.save')}</button></div>`);
  $('#vdk-save').onclick = async () => {
    const body = {};
    $$('[data-key]').forEach((i) => { if (i.value.trim()) body[i.dataset.key] = i.value.trim(); });
    try { await api('/video/keys', { method: 'PUT', body }); closeModal(); toast(t('vd.keysSaved')); } catch (er) { toast(er.message, true); }
  };
}

// ---------- Éditeur ----------
async function renderVideoEditor(id) {
  const p = await api('/video/' + id);
  VD = { p, sel: null, zoom: 60, tab: 'media', pending: 0, drag: null, lib: { kind: 'music', source: '', q: '', results: [] } };
  const TR = vdNames('vd.trNames', VD_TRANSITIONS);
  view.innerHTML = `
    <div class="vd-editor">
      <div class="vd-top">
        <a class="btn" href="#/video" title="${t('back')}" aria-label="${t('back')}">${icon('arrow-left')}</a>
        <input class="input vd-name" id="vd-name" value="${esc(p.name)}">
        <span class="muted small" id="vd-size"></span>
        <span style="flex:1"></span>
        <span class="muted small" id="vd-saved"></span>
        <button class="btn" id="vd-exports">${icon('download')}<span>${t('vd.exports')}</span></button>
        <button class="btn primary" id="vd-export">${icon('film')}<span>${t('vd.export')}</span></button>
      </div>
      <div class="vd-main">
        <aside class="vd-side panel">
          <div class="vd-tabs">${['media', 'library', 'text', 'motion', 'effects', 'sites'].map((x) => `<button class="vd-tab" data-tab="${x}">${t('vd.tab.' + x)}</button>`).join('')}</div>
          <div class="vd-side-body" id="vd-side"></div>
        </aside>
        <section class="vd-stage">
          <div class="vd-canvas-wrap" id="vd-wrap"><canvas id="vd-canvas"></canvas><div class="vd-drop-hint">${t('vd.dropFiles')}</div></div>
          <div class="vd-controls">
            <button class="btn" id="vd-back5" title="-5 s">${icon('arrow-left')}<small>5 s</small></button>
            <button class="btn primary vd-play" id="vd-play">${icon('play')}</button>
            <button class="btn" id="vd-fwd5" title="+5 s"><small>5 s</small>${icon('arrow-right')}</button>
            <span class="mono" id="vd-clock">0:00.0 / 0:00.0</span>
          </div>
        </section>
        <aside class="vd-inspect panel" id="vd-inspect"></aside>
      </div>
      <div class="vd-timeline panel">
        <div class="vd-tl-tools">
          <button class="btn" id="vd-split" title="S">${icon('scissors')} ${t('vd.split')}</button>
          <button class="btn" id="vd-dup">${icon('copy')} ${t('vd.duplicate')}</button>
          <button class="btn" id="vd-del" title="Suppr">${icon('trash')} ${t('vd.remove')}</button>
          <button class="btn" id="vd-addv">${icon('plus')}<span>${t('vd.addLayer')}</span></button>
          <button class="btn" id="vd-adda">${icon('plus')}<span>${t('vd.addAudio')}</span></button>
          <span style="flex:1"></span>
          <label class="muted small">${icon('search')} <input type="range" id="vd-zoom" min="10" max="240" value="60"></label>
        </div>
        <div class="vd-tl" id="vd-tl"></div>
      </div>
    </div>`;
  const canvas = $('#vd-canvas');
  VD.engine = new VideoEngine(canvas, p);
  VD.engine.on((ev) => {
    if (ev.type === 'time' || ev.type === 'pause') vdClock();
    // À l'arrêt : valeurs animées de l'inspecteur et masque en cours de dessin à jour.
    if ((ev.type === 'time' && !VD.engine.playing) || ev.type === 'pause') {
      const c = VD.p.clips.find((x) => x.id === VD.sel);
      if (c && (c.keys || c.expr) && !VD.typing) { clearTimeout(VD.insT); VD.insT = setTimeout(vdInspector, 120); }
      moOverlay();
    } if (ev.type === 'play' || ev.type === 'pause') $('#vd-play').innerHTML = icon(VD.engine.playing ? 'pause' : 'play'); });
  vdProbe();
  await VD.engine.whenReady(4000);
  VD.engine.seek(0);
  vdSide();
  vdTimeline();
  vdInspector();
  vdClock();
  $$('.vd-tab').forEach((b) => b.onclick = () => { VD.tab = b.dataset.tab; vdSide(); });
  $('#vd-play').onclick = () => (VD.engine.playing ? VD.engine.pause() : VD.engine.play());
  $('#vd-back5').onclick = () => VD.engine.seek(VD.engine.time - 5);
  $('#vd-fwd5').onclick = () => VD.engine.seek(VD.engine.time + 5);
  $('#vd-name').onchange = () => vdOps([{ op: 'project', set: { name: $('#vd-name').value } }]);
  $('#vd-export').onclick = moExportModal;
  $('#vd-exports').onclick = () => vdExportsModal();
  $('#vd-split').onclick = vdSplit;
  $('#vd-dup').onclick = () => VD.sel && vdOps([{ op: 'duplicate', id: VD.sel }]);
  $('#vd-del').onclick = () => VD.sel && vdOps([{ op: 'remove', id: VD.sel }]).then(() => { VD.sel = null; vdInspector(); });
  $('#vd-addv').onclick = () => vdOps([{ op: 'add_track', kind: 'video' }]);
  $('#vd-adda').onclick = () => vdOps([{ op: 'add_track', kind: 'audio' }]);
  $('#vd-zoom').oninput = (e) => { VD.zoom = Number(e.target.value); vdTimeline(); };
  // Clic sur l'aperçu : choisit le clip visible le plus haut à cet endroit (approximatif : le plus haut actif).
  canvas.onclick = (e) => {
    if (VD.pick) { const [x, y] = moCanvasPoint(e); VD.pick(x, y); return; }
    const act = VD.engine.clipsAt(VD.engine.time).filter((c) => c.kind !== 'audio');
    const order = VD.p.tracks.map((x) => x.id);
    act.sort((a, b) => order.indexOf(a.track) - order.indexOf(b.track));
    if (act[0]) { VD.sel = act[0].id; vdTimeline(); vdInspector(); }
  };
  // Fichiers glissés depuis l'ordinateur : importés dans les médias du projet.
  const wrap = $('.vd-editor');
  wrap.ondragover = (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); wrap.classList.add('drop'); } };
  wrap.ondragleave = (e) => { if (!wrap.contains(e.relatedTarget)) wrap.classList.remove('drop'); };
  wrap.ondrop = (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); wrap.classList.remove('drop'); vdUpload([...e.dataTransfer.files]); };
  VD.onKey = (e) => {
    if (!VD || /input|textarea|select/i.test(e.target.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); $('#vd-play').click(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && VD.sel) { e.preventDefault(); $('#vd-del').click(); }
    if (e.key === 's' || e.key === 'S') vdSplit();
  };
  document.addEventListener('keydown', VD.onKey);
  // Changements faits par Claude (ou un autre écran) : relus toutes les 2,5 s.
  VD.poll = setInterval(async () => {
    if (!VD || VD.pending || VD.drag || VD.typing) return;
    try {
      const r = await api(`/video/${VD.p.id}?rev=${VD.p.rev}`);
      if (VD && !r.same) vdApply(r);
    } catch {}
  }, 2500);
}

function vdApply(p) {
  if (!VD) return;
  VD.p = p;
  VD.engine.setProject(p);
  if (VD.sel && !p.clips.some((c) => c.id === VD.sel)) VD.sel = null;
  if (!VD.engine.playing) VD.engine.seek(VD.engine.time);
  vdTimeline();
  vdInspector();
  if (VD.tab === 'media') vdSide();
  vdProbe();
  moAudioScan();
  moOverlay();
  $('#vd-saved').textContent = '✓ ' + t('vd.saved');
}

// Envoie des modifications au serveur ; en cas de conflit (Claude a changé le projet), recharge.
async function vdOps(ops) {
  if (!VD) return;
  VD.pending++;
  $('#vd-saved').textContent = t('vd.saving');
  try {
    const r = await api(`/video/${VD.p.id}/edit`, { method: 'POST', body: { ops, rev: VD.p.rev } });
    VD.pending--;
    vdApply(r.project);
    return r.done;
  } catch (e) {
    VD.pending--;
    if (e.key === 'vdChanged') { toast(t('vd.reloaded')); vdApply(await api('/video/' + VD.p.id)); } else { toast(e.message, true); vdApply(await api('/video/' + VD.p.id)); }
  }
}

// Durée / taille des médias que le serveur n'a pas su lire (WebM, OGG…), lues ici puis enregistrées.
function vdProbe() {
  const missing = VD.p.media.filter((m) => (m.kind !== 'image' && !m.duration) || (m.kind !== 'audio' && !m.width));
  for (const m of missing) {
    if (VD.probing && VD.probing.has(m.id)) continue;
    (VD.probing = VD.probing || new Set()).add(m.id);
    const el = m.kind === 'image' ? new Image() : document.createElement(m.kind === 'video' ? 'video' : 'audio');
    const done = (info) => vdOps([{ op: 'media', media: m.id, ...info }]);
    if (m.kind === 'image') { el.onload = () => done({ width: el.naturalWidth, height: el.naturalHeight }); el.src = m.url; } else {
      el.preload = 'metadata';
      el.onloadedmetadata = () => {
        if (el.duration === Infinity) { el.currentTime = 1e7; el.ontimeupdate = () => { el.ontimeupdate = null; done({ duration: el.duration, width: el.videoWidth, height: el.videoHeight }); }; return; }
        done({ duration: el.duration, width: el.videoWidth || undefined, height: el.videoHeight || undefined });
      };
      el.src = m.url;
    }
  }
}

function vdClock() {
  if (!VD) return;
  const d = VD.engine.duration || 0;
  $('#vd-clock').textContent = `${vdTime(VD.engine.time)} / ${vdTime(d)}`;
  $('#vd-size').textContent = `${VD.p.width}×${VD.p.height} · ${VD.p.fps} fps`;
  const ph = $('#vd-ph');
  if (ph) ph.style.left = `${VD.engine.time * VD.zoom}px`;
}

// ---------- Timeline ----------
function vdTimeline() {
  const p = VD.p;
  const z = VD.zoom;
  const total = Math.max(30, (VD.engine.duration || 0) + 15);
  const step = z >= 120 ? 1 : z >= 40 ? 2 : z >= 20 ? 5 : 10;
  const ticks = [];
  for (let s = 0; s <= total; s += step) ticks.push(`<span style="left:${s * z}px">${vdTime(s).replace(/\.\d$/, '')}</span>`);
  const kindIco = (k) => icon(VD_KIND_ICO[k] || 'dot');
  const name = (c) => c.kind === 'text' ? c.text : c.kind === 'effect' ? (c.name || t('vd.effect')) : c.kind === 'color' ? t('vd.color') : (c.name || (p.media.find((m) => m.id === c.media) || {}).name || t('vd.k.' + c.kind));
  $('#vd-tl').innerHTML = `
    <div class="vd-heads"><div class="vd-ruler-pad"></div>${p.tracks.map((tr) => `<div class="vd-head ${tr.kind}">
      <b>${esc(tr.name || tr.id)}</b><span>
      ${tr.kind === 'audio' ? `<button class="icon-btn ${tr.muted ? 'off' : ''}" data-tmute="${tr.id}" title="${t('vd.mute')}">${icon(tr.muted ? 'volume-off' : 'volume')}</button>` : `<button class="icon-btn ${tr.hidden ? 'off' : ''}" data-thide="${tr.id}" title="${t('vd.hide')}">${icon(tr.hidden ? 'eye-off' : 'eye')}</button>`}
      <button class="icon-btn" data-tdel="${tr.id}" title="${t('vd.removeTrack')}">×</button></span></div>`).join('')}</div>
    <div class="vd-scroll" id="vd-scroll"><div class="vd-lanes" style="width:${total * z}px">
      <div class="vd-ruler" id="vd-ruler">${ticks.join('')}</div>
      ${p.tracks.map((tr) => `<div class="vd-lane ${tr.kind}" data-lane="${tr.id}">${p.clips.filter((c) => c.track === tr.id).map((c) => `
        <div class="vd-clip k-${c.kind} ${c.id === VD.sel ? 'sel' : ''}" data-clip="${c.id}" style="left:${c.start * z}px;width:${Math.max(4, c.duration * z)}px">
          <i class="vd-h l" data-h="l"></i><span>${kindIco(c.kind)} ${esc(String(name(c)).slice(0, 60))}</span>${c.transitionIn ? '<em class="vd-tri">◢</em>' : ''}<i class="vd-h r" data-h="r"></i></div>`).join('')}</div>`).join('')}
      <div class="vd-ph" id="vd-ph" style="left:${VD.engine.time * z}px"></div>
    </div></div>`;
  const sc = $('#vd-scroll');
  if (VD.scroll) sc.scrollLeft = VD.scroll;
  sc.onscroll = () => { VD.scroll = sc.scrollLeft; };
  // Règle : clic ou glisser pour se placer.
  const ruler = $('#vd-ruler');
  ruler.onpointerdown = (e) => {
    const go = (ev) => VD.engine.seek((ev.clientX - ruler.getBoundingClientRect().left) / VD.zoom);
    go(e);
    const mv = (ev) => go(ev);
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
  };
  $$('[data-tmute]').forEach((b) => b.onclick = () => { const tr = p.tracks.find((x) => x.id === b.dataset.tmute); vdOps([{ op: 'track', id: tr.id, muted: !tr.muted }]); });
  $$('[data-thide]').forEach((b) => b.onclick = () => { const tr = p.tracks.find((x) => x.id === b.dataset.thide); vdOps([{ op: 'track', id: tr.id, hidden: !tr.hidden }]); });
  $$('[data-tdel]').forEach((b) => b.onclick = () => { if (confirm(t('vd.removeTrackAsk'))) vdOps([{ op: 'remove_track', id: b.dataset.tdel }]); });
  // Médias glissés depuis le panneau Médias vers une piste.
  $$('.vd-lane').forEach((lane) => {
    lane.ondragover = (e) => { if ([...e.dataTransfer.types].includes('text/x-vd-media')) { e.preventDefault(); lane.classList.add('over'); } };
    lane.ondragleave = () => lane.classList.remove('over');
    lane.ondrop = (e) => {
      const mid = e.dataTransfer.getData('text/x-vd-media');
      lane.classList.remove('over');
      if (!mid) return;
      e.preventDefault();
      const start = Math.max(0, (e.clientX - lane.getBoundingClientRect().left) / VD.zoom);
      vdAddMedia(mid, { start: Math.round(start * 10) / 10, track: lane.dataset.lane });
    };
  });
  $$('.vd-clip').forEach((el) => { el.onpointerdown = (e) => vdDragStart(e, el); });
  moTimelineDecor();
}

// Déplacer un clip (et changer de piste) ou rogner ses bords, avec aimant sur les bords des autres clips.
function vdDragStart(e, el) {
  if (e.button !== 0) return;
  e.preventDefault();
  const c = VD.p.clips.find((x) => x.id === el.dataset.clip);
  if (!c) return;
  VD.sel = c.id;
  $$('.vd-clip').forEach((x) => x.classList.toggle('sel', x === el));
  vdInspector();
  const mode = e.target.dataset.h || 'move';
  const x0 = e.clientX;
  const m = VD.p.media.find((x) => x.id === c.media);
  const maxLen = m && m.duration && !c.loop ? (m.duration - (c.in || 0)) / (c.speed || 1) : Infinity;
  const edges = VD.p.clips.filter((x) => x.id !== c.id).flatMap((x) => [x.start, x.start + x.duration]).concat([0, VD.engine.time]);
  const snap = (s) => { for (const g of edges) if (Math.abs(g - s) * VD.zoom < 8) return g; return s; };
  const kindAudio = c.kind === 'audio';
  let next = { start: c.start, duration: c.duration, in: c.in, track: c.track };
  VD.drag = true;
  const mv = (ev) => {
    const d = (ev.clientX - x0) / VD.zoom;
    if (mode === 'move') {
      let s = Math.max(0, c.start + d);
      const s2 = snap(s);
      const e2 = snap(s + c.duration);
      s = s2 !== s ? s2 : e2 !== s + c.duration ? e2 - c.duration : s;
      next.start = Math.max(0, s);
      const lane = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.vd-lane');
      if (lane && lane.classList.contains('audio') === kindAudio && lane.dataset.lane !== next.track) { next.track = lane.dataset.lane; lane.appendChild(el); }
    } else if (mode === 'l') {
      let s = snap(Math.max(0, c.start + d));
      if (c.in !== undefined) s = Math.max(s, c.start - (c.in || 0) / (c.speed || 1));
      s = Math.min(s, c.start + c.duration - 0.1);
      next.start = s;
      next.duration = c.duration - (s - c.start);
      if (c.in !== undefined) next.in = (c.in || 0) + (s - c.start) * (c.speed || 1);
    } else {
      next.duration = Math.min(maxLen, Math.max(0.1, snap(c.start + c.duration + d) - c.start));
    }
    el.style.left = `${next.start * VD.zoom}px`;
    el.style.width = `${Math.max(4, next.duration * VD.zoom)}px`;
  };
  const up = (ev) => {
    removeEventListener('pointermove', mv);
    removeEventListener('pointerup', up);
    VD.drag = false;
    if (Math.abs(ev.clientX - x0) < 3 && next.track === c.track) return;
    const r = (x) => Math.round(x * 1000) / 1000;
    if (mode === 'move') vdOps([{ op: 'move', id: c.id, start: r(next.start), track: next.track }]);
    else vdOps([{ op: 'update', id: c.id, set: { start: r(next.start), duration: r(next.duration), ...(next.in !== undefined && { in: r(next.in) }) } }]);
  };
  addEventListener('pointermove', mv);
  addEventListener('pointerup', up);
}

function vdSplit() {
  if (!VD || !VD.sel) return toast(t('vd.selectFirst'), true);
  const c = VD.p.clips.find((x) => x.id === VD.sel);
  const at = VD.engine.time;
  if (!c || at <= c.start + 0.05 || at >= c.start + c.duration - 0.05) return toast(t('vd.splitHere'), true);
  vdOps([{ op: 'split', id: c.id, at: Math.round(at * 1000) / 1000 }]);
}

// Piste par défaut pour un média (vidéo/image sur la piste principale, son sur la musique).
function vdAddMedia(mid, at = {}) {
  const m = VD.p.media.find((x) => x.id === mid);
  if (!m) return;
  const kind = m.kind;
  const tracks = VD.p.tracks.filter((x) => (x.kind === 'audio') === (kind === 'audio'));
  let track = at.track && tracks.some((x) => x.id === at.track) ? at.track : (tracks.find((x) => x.id === 'V1') || tracks[tracks.length - 1] || {}).id;
  if (kind === 'audio' && !at.track) track = (tracks[0] || {}).id;
  const clip = { kind, media: mid, track, start: at.start ?? 'end' };
  if (kind === 'image') clip.animation = 'kenburns';
  return vdOps([{ op: 'add', clip }]).then((done) => { if (done && done[0]) { VD.sel = done[0].id; vdTimeline(); vdInspector(); } });
}

// ---------- Panneau de gauche ----------
function vdSide() {
  $$('.vd-tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === VD.tab));
  const box = $('#vd-side');
  const p = VD.p;
  if (VD.tab === 'media') {
    box.innerHTML = `<label class="btn primary vd-upload">${icon('upload')} ${t('vd.import')}<input type="file" id="vd-file" multiple accept="video/*,audio/*,image/*" hidden></label>
      <p class="muted small">${t('vd.importHint')}</p>
      <div class="vd-media">${p.media.map((m) => `<div class="vd-m" draggable="true" data-m="${m.id}" title="${esc(m.name)}${m.source ? `\n${esc(m.source.site)} · ${esc(m.source.author)} · ${esc(m.source.license)}` : ''}">
        <span class="vd-thumb">${m.kind === 'video' ? `<video src="${esc(m.url)}#t=0.5" muted preload="metadata"></video>` : m.kind === 'image' ? `<img src="${esc(m.url)}" alt="">` : '<i>♪</i>'}</span>
        <small>${esc(m.name)}</small><small class="muted">${m.duration ? vdTime(m.duration) : m.kind === 'image' ? icon('image') : ''}</small>
        <span class="vd-m-acts"><button class="icon-btn" data-madd="${m.id}" title="${t('vd.addToTimeline')}">${icon('plus')}</button><button class="icon-btn" data-mdel="${m.id}" title="${t('vd.delete')}">×</button></span></div>`).join('') || `<p class="muted">${t('vd.noMedia')}</p>`}</div>`;
    $('#vd-file').onchange = (e) => vdUpload([...e.target.files]);
    $$('[data-m]').forEach((el) => { el.ondragstart = (e) => { e.dataTransfer.setData('text/x-vd-media', el.dataset.m); e.dataTransfer.effectAllowed = 'copy'; }; });
    $$('[data-madd]').forEach((b) => b.onclick = () => vdAddMedia(b.dataset.madd, { start: VD.engine.time }));
    $$('[data-mdel]').forEach((b) => b.onclick = () => { if (confirm(t('vd.removeMediaAsk'))) vdOps([{ op: 'remove_media', media: b.dataset.mdel }]); });
  } else if (VD.tab === 'library') vdLibrary();
  else if (VD.tab === 'motion') moTab(box);
  else if (VD.tab === 'text') {
    box.innerHTML = `<p class="muted small">${t('vd.textHint')}</p><div class="vd-presets">${Object.keys(VD_TEXTS).map((k) => `<button class="vd-preset txt-${k}" data-text="${k}">${t('vd.text.' + k)}</button>`).join('')}</div>`;
    $$('[data-text]').forEach((b) => b.onclick = () => {
      const k = b.dataset.text;
      vdOps([{ op: 'add', clip: { kind: 'text', track: 'T1', text: t('vd.text.' + k), start: Math.round(VD.engine.time * 10) / 10, duration: 3, ...VD_TEXTS[k] } }]).then((d) => { if (d) { VD.sel = d[0].id; vdTimeline(); vdInspector(); } });
    });
  } else if (VD.tab === 'effects') {
    const TR = vdNames('vd.trNames', VD_TRANSITIONS);
    const AN = vdNames('vd.animNames', VD_ANIMS);
    const FI = vdNames('vd.filterNames', Object.keys(VD_FILTERS));
    box.innerHTML = `
      <h4>${t('vd.filters')}</h4><div class="vd-chips"><button class="chip" data-filter="">${t('vd.none')}</button>${Object.keys(VD_FILTERS).map((f) => `<button class="chip" data-filter="${f}">${esc(FI[f])}</button>`).join('')}</div>
      <h4>${t('vd.transitions')}</h4><p class="muted small">${t('vd.transHint')}</p><div class="vd-chips">${VD_TRANSITIONS.slice(1).map((x) => `<button class="chip" data-trans="${x}">${esc(TR[x])}</button>`).join('')}</div>
      <h4>${t('vd.animations')}</h4><div class="vd-chips">${VD_ANIMS.map((x) => `<button class="chip" data-anim="${x}">${esc(AN[x])}</button>`).join('')}</div>
      <h4>${t('vd.codeEffects')}</h4><p class="muted small">${t('vd.codeHint')}</p><div class="vd-chips">${Object.keys(VIDEO_CODE_PRESETS).map((x) => `<button class="chip" data-code="${x}">✦ ${esc(t('vd.fx.' + x))}</button>`).join('')}<button class="chip" data-code="">✦ ${t('vd.fx.empty')}</button></div>
      <h4>${t('vd.backgrounds')}</h4><div class="vd-chips">${VD_COLORS.map(([a, b]) => `<button class="vd-swatch" data-color="${a}" data-color2="${b}" style="background:${b ? `linear-gradient(90deg,${a},${b})` : a}"></button>`).join('')}</div>`;
    const sel = () => VD.p.clips.find((c) => c.id === VD.sel && c.kind !== 'audio');
    const need = () => { const c = sel(); if (!c) toast(t('vd.selectVisual'), true); return c; };
    $$('[data-filter]').forEach((b) => b.onclick = () => { const c = need(); if (c) vdOps([{ op: 'update', id: c.id, set: { filter: VD_FILTERS[b.dataset.filter] || '' } }]); });
    $$('[data-anim]').forEach((b) => b.onclick = () => { const c = need(); if (c) vdOps([{ op: 'update', id: c.id, set: { animation: b.dataset.anim } }]); });
    $$('[data-trans]').forEach((b) => b.onclick = () => {
      const c = need();
      if (!c) return;
      // Clip juste avant sur la même piste : vraie transition entre les deux (chevauchement) ; sinon entrée du clip.
      const prev = VD.p.clips.filter((x) => x.track === c.track && x.id !== c.id && Math.abs(x.start + x.duration - c.start) < 0.05)[0];
      vdOps(prev ? [{ op: 'transition', from: prev.id, to: c.id, type: b.dataset.trans, duration: 0.6 }] : [{ op: 'update', id: c.id, set: { transitionIn: { type: b.dataset.trans, duration: 0.6 } } }]);
    });
    $$('[data-code]').forEach((b) => b.onclick = () => {
      const k = b.dataset.code;
      const over = VD.p.tracks.find((x) => x.id === 'V2' && x.kind === 'video') || VD.p.tracks.find((x) => x.kind === 'video');
      vdOps([{ op: 'add', clip: { kind: 'effect', track: over.id, name: k ? t('vd.fx.' + k) : t('vd.fx.empty'), start: Math.round(VD.engine.time * 10) / 10, duration: 5, code: k ? VIDEO_CODE_PRESETS[k] : '// ctx, t, p, w, h, params, local, duration\n', fit: 'none' } }])
        .then((d) => { if (d) { VD.sel = d[0].id; vdTimeline(); vdInspector(); } });
    });
    $$('[data-color]').forEach((b) => b.onclick = () => {
      vdOps([{ op: 'add', clip: { kind: 'color', track: 'V1', color: b.dataset.color, color2: b.dataset.color2, start: Math.round(VD.engine.time * 10) / 10, duration: 5 } }])
        .then((d) => { if (d) { VD.sel = d[0].id; vdTimeline(); vdInspector(); } });
    });
  } else if (VD.tab === 'sites') {
    api('/video/keys').then((k) => {
      box.innerHTML = `<p class="muted small">${t('vd.sitesHint')}</p><div class="vd-sites">${k.sites.map((s) => `<a class="vd-site" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)} ↗</a>`).join('')}</div>`;
    });
  }
}

async function vdUpload(files) {
  for (const f of files) {
    $('#vd-saved').textContent = t('vd.uploading', { name: f.name });
    try {
      await api(`/video/${VD.p.id}/upload?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
    } catch (e) { toast(`${f.name} : ${e.message}`, true); }
  }
  if (VD) { vdApply(await api('/video/' + VD.p.id)); VD.tab = 'media'; vdSide(); }
}

// Bibliothèques en ligne (sons, musiques, vidéos, images libres).
async function vdLibrary() {
  const box = $('#vd-side');
  const L = VD.lib;
  const k = VD.keys || (VD.keys = await api('/video/keys'));
  const srcs = k.sources.filter((s) => s.kinds.includes(L.kind));
  box.innerHTML = `
    <form class="vd-search" id="vd-lib">
      <div class="row"><select class="select" id="vdl-kind">${['music', 'sfx', 'video', 'image'].map((x) => `<option value="${x}" ${x === L.kind ? 'selected' : ''}>${t('vd.kind.' + x)}</option>`).join('')}</select>
        <select class="select" id="vdl-src"><option value="">${t('vd.allSources')}</option>${srcs.map((s) => `<option value="${s.id}" ${s.id === L.source ? 'selected' : ''} ${s.hasKey ? '' : 'disabled'}>${esc(s.name)}${s.hasKey ? '' : ' 🔑'}</option>`).join('')}</select></div>
      <div class="row"><input class="input" id="vdl-q" value="${esc(L.q)}" placeholder="${t('vd.searchPh')}"><button class="btn primary" title="${t('search')}" aria-label="${t('search')}">${icon('search')}</button></div>
    </form>
    ${srcs.some((s) => !s.hasKey) ? `<p class="muted small">${t('vd.moreWithKeys')} <a href="#" id="vdl-keys">${t('vd.libraries')}</a></p>` : ''}
    <div class="vd-results" id="vdl-res">${L.results.map(vdResult).join('') || `<p class="muted small">${t('vd.libHint')}</p>`}</div>`;
  $('#vdl-kind').onchange = (e) => { L.kind = e.target.value; L.source = ''; L.results = []; vdLibrary(); };
  $('#vdl-src').onchange = (e) => { L.source = e.target.value; };
  if ($('#vdl-keys')) $('#vdl-keys').onclick = (e) => { e.preventDefault(); VD.keys = null; vdKeysModal(); };
  $('#vd-lib').onsubmit = async (e) => {
    e.preventDefault();
    L.q = $('#vdl-q').value.trim();
    if (!L.q) return;
    $('#vdl-res').innerHTML = `<p class="muted">${t('vd.searching')}</p>`;
    try {
      const r = await api('/video/search', { method: 'POST', body: { kind: L.kind, source: L.source, query: L.q } });
      L.results = r.results;
      if (r.errors && r.errors.length) toast(r.errors.map((x) => x.error).join(' · '), true);
    } catch (er) { L.results = []; toast(er.message, true); }
    if (VD && VD.tab === 'library') vdLibrary();
  };
  vdBindResults();
}
function vdResult(r) {
  const audio = r.kind === 'music' || r.kind === 'sfx';
  return `<div class="vd-r" data-r="${esc(r.id)}">
    <span class="vd-thumb ${audio ? 'audio' : ''}">${r.thumb ? `<img src="${esc(r.thumb)}" alt="" loading="lazy">` : '<i>♪</i>'}${audio ? `<button class="vd-listen" data-listen="${esc(r.preview || '')}">▶</button>` : ''}${r.kind === 'video' && r.preview ? `<video data-hover="${esc(r.preview)}" muted loop playsinline></video>` : ''}</span>
    <small title="${esc(r.title)}">${esc(r.title)}</small><small class="muted">${esc(r.author)}${r.duration ? ' · ' + vdTime(r.duration) : ''}</small>
    <small class="muted vd-lic">${esc(r.source)} · ${esc(r.license)}</small>
    <button class="btn vd-r-add" data-radd="${esc(r.id)}">${icon('plus')}<span>${t('vd.add')}</span></button></div>`;
}
function vdBindResults() {
  let audio = VD.audio || (VD.audio = new Audio());
  $$('[data-listen]').forEach((b) => b.onclick = () => {
    if (!audio.paused && audio.dataset.src === b.dataset.listen) { audio.pause(); b.textContent = '▶'; return; }
    $$('[data-listen]').forEach((x) => { x.textContent = '▶'; });
    audio.src = b.dataset.listen;
    audio.dataset.src = b.dataset.listen;
    audio.play().catch(() => toast(t('vd.cannotPlay'), true));
    b.textContent = '❚❚';
  });
  $$('[data-hover]').forEach((v) => {
    const box = v.closest('.vd-r');
    box.onmouseenter = () => { if (!v.src) v.src = v.dataset.hover; v.play().catch(() => {}); v.classList.add('on'); };
    box.onmouseleave = () => { v.pause(); v.classList.remove('on'); };
  });
  $$('[data-radd]').forEach((b) => b.onclick = async () => {
    b.disabled = true;
    b.textContent = t('vd.downloading');
    try {
      const r = await api(`/video/${VD.p.id}/library`, { method: 'POST', body: { result: b.dataset.radd } });
      VD.p.rev = r.rev;
      VD.p.media.push(r.media);
      await vdAddMedia(r.media.id, { start: Math.round(VD.engine.time * 10) / 10 });
      b.textContent = '✓';
    } catch (e) { toast(e.message, true); b.disabled = false; b.innerHTML = `${icon('plus')}<span>${t('vd.add')}</span>`; }
  });
}

// ---------- Réglages du clip sélectionné ----------
function vdInspector() {
  const box = $('#vd-inspect');
  if (!box) return;
  const c = VD.p.clips.find((x) => x.id === VD.sel);
  if (!c) {
    box.innerHTML = `<h3>${t('vd.project')}</h3>
      <label>${t('vd.format')}<select class="select" data-proj="format"><option value="">${VD.p.width}×${VD.p.height}</option>${VD_FORMATS.map((f) => `<option value="${f}">${f} · ${t('vd.fmt.' + f.replace(':', '-'))}</option>`).join('')}</select></label>
      <label>FPS<select class="select" data-proj="fps">${[24, 25, 30, 50, 60].map((f) => `<option ${f === VD.p.fps ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
      <label>${t('vd.background')}<input type="color" data-proj="background" value="${esc(/^#[0-9a-f]{6}$/i.test(VD.p.background) ? VD.p.background : '#000000')}"></label>
      <p class="muted small">${t('vd.selectHint')}</p>`;
    $$('[data-proj]', box).forEach((i) => i.onchange = () => { if (i.value) vdOps([{ op: 'project', set: { [i.dataset.proj]: i.dataset.proj === 'fps' ? Number(i.value) : i.value } }]); });
    return;
  }
  const TR = vdNames('vd.trNames', VD_TRANSITIONS);
  const AN = vdNames('vd.animNames', VD_ANIMS);
  const TA = vdNames('vd.textAnimNames', VD_TEXT_ANIMS);
  const BL = vdNames('vd.blendNames', VD_BLENDS);
  const num = (k, label, min, max, step, v) => (v = moShown(c, k, v, step), `<label>${label}${moDiamond(c, k)}<span class="vd-num"><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${v ?? 0}"><input class="input" type="number" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${v ?? 0}"></span></label>`);
  const col = (k, label, v, allowNone) => `<label>${label}<span class="row"><input type="color" data-k="${k}" value="${esc(/^#[0-9a-f]{6}$/i.test(v || '') ? v : '#000000')}">${allowNone ? `<button class="chip ${v ? '' : 'on'}" data-none="${k}">${t('vd.none')}</button>` : ''}</span></label>`;
  const sel = (k, label, ids, names, v) => `<label>${label}<select class="select" data-k="${k}">${vdOpts(ids, names, v)}</select></label>`;
  const chk = (k, label, v) => `<label class="vd-chk"><input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}> ${label}</label>`;
  const visual = !['audio', 'camera', 'light'].includes(c.kind);
  const media = c.kind === 'video' || c.kind === 'audio';
  let html = `<h3>${icon(VD_KIND_ICO[c.kind] || 'dot')} ${t('vd.k.' + c.kind)}</h3>
    <div class="vd-grid2">${num('start', t('vd.start'), 0, 3600, 0.1, c.start)}${num('duration', t('vd.duration'), 0.1, 3600, 0.1, c.duration)}</div>`;
  if (c.kind === 'text') {
    html += `<label>${t('vd.textLabel')}<textarea class="input" data-k="text" rows="3">${esc(c.text)}</textarea></label>
      <div class="vd-grid2"><label>${t('vd.font')}<select class="select" data-k="font">${VD_FONTS.map((f) => `<option ${f === c.font ? 'selected' : ''} style="font-family:'${f}'">${f}</option>`).join('')}</select></label>
      <label>${t('vd.weight')}<select class="select" data-k="weight">${[300, 400, 600, 700, 800, 900].map((w) => `<option ${w === c.weight ? 'selected' : ''}>${w}</option>`).join('')}</select></label></div>
      ${num('size', t('vd.size'), 10, 400, 1, c.size)}
      <div class="vd-grid2">${col('color', t('vd.color'), c.color)}${col('stroke', t('vd.stroke'), c.stroke, true)}</div>
      ${num('strokeWidth', t('vd.strokeWidth'), 0, 30, 1, c.strokeWidth)}${num('shadow', t('vd.shadow'), 0, 80, 1, c.shadow)}
      <div class="vd-grid2">${col('bg', t('vd.textBg'), c.bg, true)}${sel('align', t('vd.align'), ['left', 'center', 'right'], vdNames('vd.alignNames', ['left', 'center', 'right']), c.align)}</div>
      ${sel('textAnim', t('vd.textAnim'), VD_TEXT_ANIMS, TA, c.textAnim)}
      ${num('maxWidth', t('vd.maxWidth'), 0.1, 1, 0.01, c.maxWidth)}
      <div class="row">${chk('upper', t('vd.upper'), c.upper)}${chk('italic', t('vd.italic'), c.italic)}</div>`;
  }
  if (c.kind === 'color') html += `<div class="vd-grid2">${col('color', t('vd.color'), c.color)}${col('color2', t('vd.color2'), c.color2, true)}</div>${num('angle', t('vd.angle'), -180, 180, 1, c.angle)}`;
  if (c.kind === 'effect') {
    const errMsg = VD.engine.effects && VD.engine.effects.errors.get(c.id);
    html += `<label>${t('vd.code')}<textarea class="input mono vd-code" data-k="code" rows="10" spellcheck="false">${esc(c.code)}</textarea></label>
      ${errMsg ? `<p class="vd-err">${icon('alert')} ${esc(errMsg)}</p>` : ''}
      <label>${t('vd.params')}<input class="input mono" data-k="params" value="${esc(JSON.stringify(c.params || {}))}"></label>
      <p class="muted small">${t('vd.codeApi')}</p>`;
  }
  if (media) {
    html += `${num('volume', t('vd.volume'), 0, 2, 0.05, c.volume)}${num('speed', t('vd.speed'), 0.25, 4, 0.05, c.speed)}
      <div class="vd-grid2">${num('fadeIn', t('vd.fadeIn'), 0, 10, 0.1, c.fadeIn)}${num('fadeOut', t('vd.fadeOut'), 0, 10, 0.1, c.fadeOut)}</div>
      ${num('in', t('vd.trimIn'), 0, 3600, 0.1, c.in)}
      <div class="row">${chk('muted', t('vd.muteClip'), c.muted)}${chk('loop', t('vd.loop'), c.loop)}</div>`;
  }
  if (visual) {
    const fKey = Object.keys(VD_FILTERS).find((k) => VD_FILTERS[k] === c.filter) || (c.filter ? 'custom' : '');
    html += `<h4>${t('vd.layout')}</h4>
      <div class="vd-grid2">${num('x', 'X', -0.5, 1.5, 0.01, c.x)}${num('y', 'Y', -0.5, 1.5, 0.01, c.y)}</div>
      <div class="vd-grid2">${num('scale', t('vd.scale'), 0.05, 5, 0.01, c.scale)}${num('rotation', t('vd.rotation'), -180, 180, 1, c.rotation)}</div>
      ${num('opacity', t('vd.opacity'), 0, 1, 0.01, c.opacity)}
      ${c.kind === 'video' || c.kind === 'image' ? sel('fit', t('vd.fit'), ['cover', 'contain', 'fill', 'none'], vdNames('vd.fitNames', ['cover', 'contain', 'fill', 'none']), c.fit) : ''}
      <h4>${t('vd.look')}</h4>
      <label>${t('vd.filter')}<select class="select" id="vd-fpreset"><option value="">${t('vd.none')}</option>${Object.keys(VD_FILTERS).map((k) => `<option value="${k}" ${k === fKey ? 'selected' : ''}>${esc(vdNames('vd.filterNames', Object.keys(VD_FILTERS))[k])}</option>`).join('')}<option value="custom" ${fKey === 'custom' ? 'selected' : ''}>CSS…</option></select></label>
      <input class="input mono" data-k="filter" value="${esc(c.filter)}" placeholder="brightness(1.1) contrast(1.2) saturate(1.3)">
      ${sel('blend', t('vd.blend'), VD_BLENDS, BL, c.blend)}
      <div class="vd-grid2">${sel('animation', t('vd.animation'), VD_ANIMS, AN, c.animation)}${num('animStrength', t('vd.strength'), 0, 3, 0.1, c.animStrength)}</div>
      <h4>${t('vd.transitions')}</h4>
      <div class="vd-grid2">${sel('tinType', t('vd.tIn'), VD_TRANSITIONS, TR, (c.transitionIn || {}).type || 'none')}${num('tinDur', t('vd.duration'), 0.1, 3, 0.05, (c.transitionIn || {}).duration || 0.5)}</div>
      <div class="vd-grid2">${sel('toutType', t('vd.tOut'), VD_TRANSITIONS, TR, (c.transitionOut || {}).type || 'none')}${num('toutDur', t('vd.duration'), 0.1, 3, 0.05, (c.transitionOut || {}).duration || 0.5)}</div>`;
  }
  html += moSections(c, { num, sel, col, chk });
  box.innerHTML = html;
  // Modification : appliquée tout de suite dans l'aperçu, envoyée au serveur un peu après.
  let timer = null;
  let set = {};
  const flush = () => { const s = set; set = {}; VD.typing = false; if (Object.keys(s).length) vdOps([{ op: 'update', id: c.id, set: s }]); };
  const change = (k, v) => {
    if (k === 'tinType' || k === 'tinDur') { const tr = { type: k === 'tinType' ? v : (c.transitionIn || {}).type || 'fade', duration: k === 'tinDur' ? v : (c.transitionIn || {}).duration || 0.5 }; c.transitionIn = tr.type === 'none' ? null : tr; set.transitionIn = tr; }
    else if (k === 'toutType' || k === 'toutDur') { const tr = { type: k === 'toutType' ? v : (c.transitionOut || {}).type || 'fade', duration: k === 'toutDur' ? v : (c.transitionOut || {}).duration || 0.5 }; c.transitionOut = tr.type === 'none' ? null : tr; set.transitionOut = tr; }
    else if (k === 'params') { try { c.params = JSON.parse(v || '{}'); set.params = c.params; } catch { return; } }
    else if (moChange(c, k, v, set)) { /* images clés, effets, masques, caches */ }
    else { c[k] = v; set[k] = v; }
    VD.typing = true;
    if (!VD.engine.playing) VD.engine.draw(VD.engine.time);
    clearTimeout(timer);
    timer = setTimeout(flush, 450);
  };
  $$('[data-k]', box).forEach((i) => {
    const k = i.dataset.k;
    const read = () => (i.type === 'checkbox' ? i.checked : i.type === 'range' || i.type === 'number' ? Number(i.value) : /^(weight)$/.test(k) ? Number(i.value) : i.value);
    i.oninput = () => {
      if (i.type === 'range' || i.type === 'number') $$(`[data-k="${k}"]`, box).forEach((o) => { if (o !== i) o.value = i.value; });
      if (i.type !== 'checkbox' && i.tagName !== 'SELECT') change(k, read());
    };
    i.onchange = () => change(k, read());
  });
  $$('[data-none]', box).forEach((b) => b.onclick = () => change(b.dataset.none, ''));
  moBind(box, c, change, (s) => { clearTimeout(timer); set = {}; VD.typing = false; vdOps([{ op: 'update', id: c.id, set: s }]); });
  const fp = $('#vd-fpreset', box);
  if (fp) fp.onchange = () => { if (fp.value !== 'custom') { const v = VD_FILTERS[fp.value] || ''; $('[data-k="filter"]', box).value = v; change('filter', v); } };
}

// ---------- Export ----------
// pid : projet à exporter (celui ouvert dans l'éditeur par défaut, ou choisi dans la liste des projets).
async function vdExport(format, opts = {}, pid = VD && VD.p.id) {
  let stop = false;
  openModal(`<h2>${icon('film')} ${t('vd.exporting')}</h2><p class="muted">${t('vd.exportText')}</p>
    <div class="vd-progress"><i id="vde-bar"></i></div><p class="mono" id="vde-pct">0 %</p>
    <button class="btn" id="vde-cancel">${t('vd.cancel')}</button>`);
  $('#vde-cancel').onclick = () => { stop = true; };
  try {
    const x = await vdRender(pid, format, { ...opts, onProgress: (f) => { const b = $('#vde-bar'); if (b) { b.style.width = `${f * 100}%`; $('#vde-pct').textContent = `${Math.round(f * 100)} %`; } }, shouldStop: () => stop });
    closeModal();
    vdExportsModal(x, pid);
  } catch (e) {
    closeModal();
    if (!e.cancelled) toast(e.message, true);
  }
}
// Rend un projet en vidéo dans une fenêtre cachée de l'éditeur et l'enregistre dans les exports du projet.
// Options : scale (taille du rendu / taille du projet), fps, bitrate (Mb/s), from / to (secondes).
async function vdRender(pid, format, { onProgress, shouldStop, job, scale, fps, bitrate, from, to } = {}) {
  const p = await api('/video/' + pid);
  const canvas = document.createElement('canvas');
  const eng = new VideoEngine(canvas, p, { exporting: true, scale: Math.min(4, Math.max(0.1, Number(scale) || 1)) });
  try {
    const { blob, ext } = await eng.record({ format, fps, bitrate, from, to, onProgress, shouldStop });
    const d = Math.min(eng.duration, to || eng.duration) - Math.max(0, from || 0);
    return await api(`/video/${pid}/exports?ext=${ext}&w=${canvas.width}&h=${canvas.height}&d=${d.toFixed(2)}&fps=${fps || p.fps}${job ? '&job=' + job : ''}`, { method: 'POST', body: blob });
  } finally { eng.destroy(); }
}
async function vdExportsModal(fresh, pid) {
  const p = await api('/video/' + (pid || VD.p.id));
  const list = p.exports || [];
  openModal(`<h2>${icon('download')} ${t('vd.exports')}</h2>${fresh ? `<p class="vd-ok">✓ ${t('vd.exported')}</p>` : ''}
    ${list.length ? list.map((x) => `<div class="vd-exp"><video src="${esc(x.url)}" controls preload="metadata"></video>
      <div><b>${esc(x.file)}</b><small class="muted">${x.width}×${x.height} · ${vdTime(x.duration)} · ${(x.size / 1048576).toFixed(1)} Mo · ${ago(x.at)}</small>
      <span class="row"><a class="btn" href="${esc(x.url)}" download="${esc(x.file)}">${icon('download')}<span>${t('vd.download')}</span></a><button class="btn" data-show="${esc(x.file)}">${icon('external')}<span>${t('vd.showFile')}</span></button></span></div></div>`).join('') : `<p class="muted">${t('vd.noExports')}</p>`}`);
  $$('[data-show]').forEach((b) => b.onclick = () => api(`/video/${p.id}/exports/${encodeURIComponent(b.dataset.show)}/show`, { method: 'POST' }).catch((e) => toast(e.message, true)));
}

// ---------- Rendus demandés par Claude (images fixes, export) ----------
let VD_JOB_BUSY = false;
setInterval(async () => {
  if (VD_JOB_BUSY || typeof SESSION === 'undefined' || !SESSION) return;
  let job = null;
  try {
    const r = await fetch('/api/video/jobs/next');
    if (!r.ok) return;
    job = (await r.json()).job;
  } catch { return; }
  if (!job) return;
  VD_JOB_BUSY = true;
  const done = (body) => fetch(`/api/video/jobs/${job.id}/done`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
  try {
    if (job.kind === 'frames') {
      const p = await api('/video/' + job.project);
      const canvas = document.createElement('canvas');
      const eng = new VideoEngine(canvas, p);
      try {
        await eng.whenReady();
        const frames = [];
        for (const t of job.opts.times || [0]) frames.push(await eng.still(Math.min(Math.max(0, t), Math.max(0, eng.duration - 0.01)), job.opts.size || 768));
        await done({ frames, errors: { ...(eng.effects ? Object.fromEntries(eng.effects.errors) : {}), ...Object.fromEntries(eng.exprErrors) } });
      } finally { eng.destroy(); }
    } else if (job.kind === 'export') {
      toast(t('vd.claudeExporting'));
      let cancel = false;
      await vdRender(job.project, job.opts.format, {
        ...job.opts,
        job: job.id,
        shouldStop: () => cancel,
        onProgress: (f) => fetch(`/api/video/jobs/${job.id}/progress`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ progress: f }) }).then((r) => r.json()).then((r) => { if (r.cancel) cancel = true; }).catch(() => {}),
      });
      toast(t('vd.claudeExported'));
    } else if (job.kind === 'track') {
      // Suivi de mouvement demandé par Claude : calculé ici, appliqué au projet.
      const p = await api('/video/' + job.project);
      const r = await moTrack(p, job.opts.clip, job.opts);
      await api(`/video/${job.project}/edit`, { method: 'POST', body: { ops: r.ops } });
      const step = Math.max(1, Math.ceil(r.points.length / 40));
      await done({ track: { count: r.points.length, points: r.points.filter((_, i) => i % step === 0), applied: r.ops.map((o) => o.op + (o.id ? ' ' + o.id : ' null layer')) } });
      if (VD && VD.p.id === job.project) vdApply(await api('/video/' + job.project));
    }
  } catch (e) { await done({ error: e.message || String(e) }); }
  VD_JOB_BUSY = false;
}, 3000);
