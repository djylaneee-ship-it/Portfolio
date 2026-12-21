// Refonte 2.43 : code de la zone « home ». Chargé après app.js.
// L'accueil est un tableau de bord : état de Claude / Roblox Studio / Blender, premiers pas, actions rapides,
// journal humanisé de Claude, ressources récentes et chiffres de la bibliothèque.

let hmTimer = null;
let hmSeen = '';
const HM = { mcp: null, rs: null, bl: null, places: null };

// Actions rapides : [clé, lien, icône, teinte].
const HM_QUICK = [
  ['chat', '#/chat', 'chat', '#A78BFA'],
  ['images', '#/studio', 'image', '#F0ABFC'],
  ['library', '#/library', 'library', '#7DD3FC'],
  ['textures', '#/textures', 'textures', '#FDBA74'],
  ['video', '#/video', 'film', '#FDA4AF'],
  ['forge', '#/forge', 'forge', '#FCD34D'],
];

// Petits réglages gardés dans le navigateur (guide masqué, outils déjà essayés).
const hmGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const hmSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

// Étape 4 du guide : cochée dès qu'on a ouvert le studio d'images, la bibliothèque ou les textures.
function hmMarkTried() {
  if (/^#\/(studio|library|textures|buildtex|forge)\b/.test(location.hash)) hmSet('rovex-hm-tried', '1');
}
window.addEventListener('hashchange', hmMarkTried);
hmMarkTried();

const hmQuickLabel = (k) => ({ chat: t('nav.chat'), images: t('hm.q.images'), library: t('nav.library'), textures: t('nav.textures'), video: t('nav.video'), forge: t('hm.q.forge'), rstudio: t('nav.rstudio'), blender: 'Blender' }[k]);

function hmGreeting() {
  const h = new Date().getHours();
  const p = h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 18 ? 'day' : 'evening';
  const name = SESSION && SESSION.label && SESSION.label !== 'Admin' ? SESSION.label : '';
  return `${t('hm.hi.' + p)}${name ? `, <span class="hm-name">${esc(name)}</span>` : ''}`;
}

// ---------- Accueil ----------
async function renderHome() {
  const [recent, mcp, lv] = await Promise.all([api('/resources?limit=8').catch(() => ({ items: [] })), api('/mcp').catch(() => null), api('/level').catch(() => null)]);
  HM.mcp = mcp;
  const s = STATS.byType || {};
  hmGen++;
  const showStart = hmGet('rovex-hm-start-hidden') !== '1';
  const items = (recent.items || []).slice(0, 6);
  view.innerHTML = `
    <header class="hm-head" id="hm-root">
      <div class="hm-head-txt">
        <p class="eyebrow">${t('hm.eyebrow')} · ${esc(new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
        <h1 class="hm-title">${hmGreeting()}</h1>
        <p class="hm-status" id="hm-status" aria-live="polite"><span class="hm-status-dot"></span><span>${t('hm.status.loading')}</span></p>
        <div class="hm-sugg"><span>${t('hm.try')}</span>${t('hm.sugg').split('|').map((q) => `<a href="#/library?q=${encodeURIComponent(q)}">${icon('search')}${esc(q)}</a>`).join('')}</div>
      </div>
    </header>
    ${showStart ? `<section class="hm-start panel" id="hm-start"><div class="skel" style="min-height:150px;border-radius:14px"></div></section>` : ''}
    <section class="hm-sec" id="hm-state-sec">
      <div class="hm-sec-head"><h2>${t('hm.stateTitle')}</h2><button class="hm-link" id="hm-refresh" type="button">${icon('refresh')}${t('hm.refresh')}</button></div>
      <div class="hm-state" id="hm-state">
        ${['claude', 'rstudio', 'blender'].map((k) => `<article class="hm-svc" data-svc="${k}">${hmSvcSkeleton(k)}</article>`).join('')}
      </div>
    </section>
    <section class="hm-sec">
      <div class="hm-sec-head"><h2>${t('hm.quick')}</h2></div>
      <div class="hm-quick" id="hm-quick">${HM_QUICK.map(([k, href, ico, c]) => `
        <a class="hm-tile" href="${href}" style="--c:${c}">
          <span class="hm-tile-ico">${icon(ico)}</span>
          <span class="hm-tile-txt"><b>${esc(hmQuickLabel(k))}</b><small>${t('hm.q.' + k + 'T')}</small></span>
          <span class="hm-tile-go">${icon('arrow-right')}</span>
        </a>`).join('')}</div>
    </section>
    <div class="hm-cols">
      <section class="panel hm-act-panel">
        <div class="hm-sec-head"><h2>${t('hm.act.title')}</h2>
          <span class="hm-live" id="hm-live" hidden><span class="pulse"></span>${t('hm.live')}</span>
          <a class="hm-link" href="#/connect">${t('hm.act.all')}${icon('arrow-right')}</a></div>
        <div id="act-list">${activityList((mcp && mcp.log) || [])}</div>
      </section>
      <section class="panel hm-lib">
        <div class="hm-sec-head"><h2>${t('hm.lib.title')}</h2><a class="hm-link" href="#/library">${t('home.seeAll')}${icon('arrow-right')}</a></div>
        <div class="hm-nums">
          <a href="#/library"><b data-count="${Math.max(0, (STATS.total || 0) - (STATS.opensource || 0))}">0</b><span>${t('stat.resources')}</span></a>
          <a href="#/library"><b data-count="${s.video || 0}">0</b><span>${t('stat.videos')}</span></a>
          <a href="#/opensource"><b data-count="${STATS.opensource || 0}">0</b><span>${t('stat.opensource')}</span></a>
          <a href="#/channels"><b data-count="${STATS.channels || 0}">0</b><span>${t('stat.channels')}</span></a>
          <a href="#/examples"><b data-count="${STATS.examples || 0}">0</b><span>${t('stat.examples')}</span></a>
        </div>
        ${lv ? `<a class="hm-level" href="#/level">${ring(lv.progress, `<b>${lv.level}</b>`, true)}<span><small>${t('nav.level')}</small><b>${t('lvt.' + lv.title)}</b><em>${t('lv.understanding', { n: lv.overall })} · ${num(lv.xp)} XP</em></span>${icon('chevron-right')}</a>` : ''}
        <h3 class="hm-h3">${t('hm.lib.cats')}</h3>
        <div class="hm-cats">${META.categories.map((x) => cat(x.id)).filter((c) => ((STATS.learnByCategory || STATS.byCategory || {})[c.id] || 0) > 0).map((c) => `
          <a class="hm-cat" style="--c:${c.color}" href="#/library?cat=${c.id}" title="${esc(c.desc)}"><i></i>${esc(c.label)}<span>${num((STATS.learnByCategory || STATS.byCategory || {})[c.id])}</span></a>`).join('')}</div>
      </section>
    </div>
    <section class="hm-sec">
      <div class="hm-sec-head"><h2>${t('home.recent')}</h2><a class="hm-link" href="#/library">${t('home.seeAll')}${icon('arrow-right')}</a></div>
      ${items.length ? `<div class="hm-recent" id="hm-recent">${items.map(hmResCard).join('')}</div>`
        : uiEmpty({ ico: 'library', title: t('hm.recentEmpty'), text: t('hm.recentEmptyT'), action: `<a class="btn small" href="#/library">${icon('library')}${t('nav.library')}</a>` })}
    </section>
    <div class="hm-admin admin-only">
      <span class="hm-admin-label">${icon('admin')}${t('hm.adminTools')}</span>
      <a class="btn small" href="#/examples">${icon('examples')}${t('home.addExamples')}</a>
      <a class="btn small" href="#/explore">${icon('explore')}${t('nav.explore')}</a>
    </div>`;
  for (const g of $$('.hm-state, .hm-quick, .hm-recent, .hm-cats', view)) stagger(g);
  $('#hm-refresh').onclick = async (e) => {
    const b = e.currentTarget;
    b.classList.add('spin');
    await hmLoad(true);
    b.classList.remove('spin');
  };
  const rec = $('#hm-recent');
  if (rec) rec.addEventListener('click', (e) => {
    const el = e.target.closest('[data-res]');
    const r = el && items.find((x) => x.id === el.dataset.res);
    if (r) openDetail(r);
  });
  animateBars(view);
  if (lv) checkLevelUp(lv);
  hmLoad(false);
  clearInterval(hmTimer);
  hmTimer = setInterval(() => {
    if (!$('#hm-root')) { clearInterval(hmTimer); hmTimer = null; return; }
    if (!document.hidden) hmLoad(false);
  }, 20000);
}

// Ressource récente en carte compacte.
function hmResCard(r) {
  const c = cat(r.category);
  const th = r.thumbnail
    ? `<img src="${esc(r.thumbnail)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`
    : '';
  return `<button type="button" class="hm-res" data-res="${esc(r.id)}" style="--c:${c.color}">
    <span class="hm-res-th">${svgPath(TYPE_ICONS[r.type] || TYPE_ICONS.article)}${th}${r.type === 'video' ? `<span class="hm-res-play">${PLAY}</span>` : ''}</span>
    <span class="hm-res-txt"><b>${esc(r.title)}</b><small><i></i>${[esc(c.label), esc(typeLabel(r.type)), r.createdAt ? esc(ago(r.createdAt)) : ''].filter(Boolean).join(' · ')}</small></span>
  </button>`;
}

// ---------- Cartes d'état ----------
const HM_SVC = { claude: ['chat', 'hm.svc.claude', 'hm.svc.claudeSub'], rstudio: ['robloxstudio', 'nav.rstudio', 'hm.svc.rsSub'], blender: ['blender', 'Blender', 'hm.svc.blSub'] };
function hmSvcTop(k) {
  const [ico, title, sub] = HM_SVC[k];
  return `<div class="hm-svc-top"><span class="hm-svc-ico">${icon(ico)}</span><div><b>${title === 'Blender' ? title : t(title)}</b><small>${t(sub)}</small></div></div>`;
}
function hmSvcSkeleton(k) {
  return `${hmSvcTop(k)}<div class="hm-svc-body"><span class="skel hm-skel-chip"></span><span class="skel hm-skel-line"></span></div><div class="hm-svc-foot"><span class="skel hm-skel-btn"></span></div>`;
}
// info = { tone, chip, detail, href, label, primary }
function hmSvcFill(k, info) {
  const el = $(`.hm-svc[data-svc="${k}"]`);
  if (!el) return;
  const html = `${hmSvcTop(k)}
    <div class="hm-svc-body">${uiChip(info.chip, info.tone)}<p>${info.detail}</p></div>
    <div class="hm-svc-foot"><a class="btn small ${info.primary ? 'primary' : ''}" href="${info.href}">${esc(info.label)}${icon('arrow-right')}</a></div>`;
  if (el.dataset.sig === html) return; // rien n'a changé : pas de clignotement
  const first = !el.dataset.sig;
  el.dataset.sig = html;
  el.dataset.tone = info.tone;
  el.innerHTML = html;
  if (first && !reduced) $('.hm-svc-body', el).animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
}

const hmClaudeState = (m) => (m ? m.state || (m.connected ? 'active' : 'none') : 'unknown');
function hmCallsToday(m) {
  const since = Date.now() - 24 * 3600e3;
  return ((m && m.log) || []).filter((l) => Date.parse(l.t) > since).length;
}
function hmClaudeInfo(m) {
  const st = hmClaudeState(m);
  if (st === 'unknown') return { tone: 'muted', chip: t('hm.unknown'), detail: t('hm.unknownT'), href: '#/connect', label: t('hm.open') };
  const n = hmCallsToday(m);
  // Le journal reçu garde les 30 derniers appels : au-delà, « 30+ ».
  const calls = n ? t('hm.cl.calls', { n: n >= 30 ? '30+' : n }) : t('hm.cl.noCalls');
  if (st === 'active') return { tone: 'ok', chip: t('hm.cl.active'), detail: `${esc(claudeStateLabel(m))} · ${calls}`, href: '#/connect', label: t('hm.seeActivity') };
  if (st === 'recent') return { tone: 'info', chip: t('hm.cl.recent'), detail: `${esc(claudeStateLabel(m))} · ${calls}`, href: '#/connect', label: t('hm.seeActivity') };
  const primary = !document.getElementById('hm-start');
  if (st === 'linked') return { tone: 'warn', chip: t('hm.cl.linked'), detail: t('hm.cl.linkedT'), href: '#/connect', label: t('hm.connect'), primary };
  return { tone: 'muted', chip: t('hm.cl.none'), detail: t('hm.cl.noneT'), href: '#/connect', label: t('hm.connect'), primary };
}

// Roblox Studio : le pont MCP (/api/robloxstudio) et les places ouvertes (/api/place/studios).
function hmStudioOn(d, places) {
  return Boolean((places && places.length) || (d && d.enabled && d.status && d.status.state === 'ready'));
}
function hmStudioInfo(d, places) {
  if (!d && !places) return { tone: 'muted', chip: t('hm.unknown'), detail: t('hm.unknownT'), href: '#/robloxstudio', label: t('hm.open') };
  const list = places || [];
  const state = d ? (d.enabled ? (d.status && d.status.state) || 'starting' : 'off') : 'error';
  if (list.length) {
    // Chaque place ouverte mène à sa page (scripts et réglages du jeu).
    const names = list.slice(0, 2).map((p) => `<a href="#/place?s=${encodeURIComponent(p.id)}">${esc(p.name || p.id)}</a>`).join(', ') + (list.length > 2 ? ` +${list.length - 2}` : '');
    return { tone: 'ok', chip: t('hm.rs.places', { n: list.length }), detail: names, href: '#/robloxstudio', label: t('hm.open') };
  }
  if (state === 'ready') return { tone: 'ok', chip: t('hm.rs.on'), detail: t('hm.rs.noPlace'), href: '#/robloxstudio', label: t('hm.open') };
  if (state === 'starting') return { tone: 'info', chip: t('hm.rs.starting'), detail: t('hm.rs.startingT'), href: '#/robloxstudio', label: t('hm.open') };
  if (state === 'off') return { tone: 'muted', chip: t('hm.rs.off'), detail: t('hm.rs.offT'), href: '#/robloxstudio', label: t('hm.setup') };
  return { tone: 'warn', chip: t('hm.rs.error'), detail: t('hm.rs.errorT'), href: '#/robloxstudio', label: t('hm.setup') };
}

// Blender : l'add-on répond au ping (/api/blender).
function hmBlenderInfo(d) {
  if (!d) return { tone: 'muted', chip: t('hm.unknown'), detail: t('hm.unknownT'), href: '#/blender', label: t('hm.open') };
  if (!d.enabled) return { tone: 'muted', chip: t('hm.bl.off'), detail: t('hm.bl.offT'), href: '#/blender', label: t('hm.setup') };
  if (d.connected) {
    const file = d.file ? String(d.file).split(/[\\/]/).pop() : t('hm.bl.noFile');
    const detail = `Blender ${esc(d.blender || '')} · <span class="mono">${esc(file)}</span>`;
    if (d.addonOld) return { tone: 'warn', chip: t('hm.bl.old'), detail, href: '#/blender', label: t('hm.open') };
    return { tone: 'ok', chip: t('hm.bl.on'), detail, href: '#/blender', label: t('hm.open') };
  }
  return { tone: 'warn', chip: t('hm.bl.closed'), detail: t('hm.bl.closedT'), href: '#/blender', label: t('hm.open') };
}

// ---------- Guide « Par où commencer » ----------
function hmSteps() {
  const st = hmClaudeState(HM.mcp);
  const m = HM.mcp || {};
  // L'étape 1 suit l'état réel : déjà servi mais plus branché = « Rebrancher », pas coché.
  const lost = st === 'none' && Boolean((m.log && m.log.length) || m.lastCall);
  return [
    ['claude', st !== 'none' && st !== 'unknown', '#/connect', 'connect', lost ? 'reconnect' : ''],
    ['ask', Boolean((m.log && m.log.length) || m.lastCall), '#/chat', 'chat'],
    ['studio', hmStudioOn(HM.rs, HM.places), '#/robloxstudio', 'robloxstudio'],
    ['try', hmGet('rovex-hm-tried') === '1', '#/studio', 'image'],
  ];
}
function hmRenderStart() {
  const box = $('#hm-start');
  if (!box) return;
  const steps = hmSteps();
  const done = steps.filter((x) => x[1]).length;
  const all = done === steps.length;
  const next = steps.findIndex((x) => !x[1]);
  const html = `
    <div class="hm-start-head">
      <div><h2>${all ? t('hm.start.done') : t('hm.start.title')}</h2><p>${all ? t('hm.start.doneT') : t('hm.start.sub')}</p></div>
      <div class="hm-progress">
        <span class="hm-progress-n">${t('hm.start.count', { n: done })}</span>
        <span class="hm-bar"><i style="width:${(done / steps.length) * 100}%"></i></span>
        ${all ? `<button class="btn small" id="hm-start-hide" type="button">${icon('check')}${t('hm.start.hide')}</button>` : ''}
      </div>
    </div>
    <ol class="hm-steps">${steps.map(([k, ok, href, ico, go], i) => `
      <li>${ok ? '<div' : `<a href="${href}"`} class="hm-step ${ok ? 'done' : ''} ${i === next ? 'next' : ''}">
        <span class="hm-step-mark">${ok ? icon('check') : `<span>${i + 1}</span>`}</span>
        <span class="hm-step-txt"><b>${t('hm.step.' + k)}</b><small>${t('hm.step.' + k + 'T')}</small>
          ${ok ? `<span class="hm-step-ok">${t('hm.step.ok')}</span>` : `<span class="hm-link">${icon(ico)}${t('hm.step.go.' + (go || k))}</span>`}</span>
      ${ok ? '</div>' : '</a>'}</li>`).join('')}</ol>`;
  if (box.dataset.sig === html) return;
  box.dataset.sig = html;
  box.classList.toggle('all', all);
  box.innerHTML = html;
  // Guide terminé : il repasse sous les connexions.
  const sec = $('#hm-state-sec');
  if (all && sec && (box.compareDocumentPosition(sec) & Node.DOCUMENT_POSITION_FOLLOWING)) sec.after(box);
  const hide = $('#hm-start-hide');
  if (hide) hide.onclick = async () => {
    hmSet('rovex-hm-start-hidden', '1');
    if (!reduced) await box.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px) scale(.99)' }], { duration: 220, easing: 'ease-in' }).finished;
    box.remove();
  };
}

// Phrase d'état de l'en-tête.
function hmRenderStatus() {
  const el = $('#hm-status');
  if (!el) return;
  const st = hmClaudeState(HM.mcp);
  const studio = hmStudioOn(HM.rs, HM.places);
  const m = HM.mcp || {};
  // Déjà utilisé mais plus branché : on le dit, au lieu de « Commence par brancher Claude ».
  const lost = st === 'none' && Boolean((m.log && m.log.length) || m.lastCall);
  const key = st === 'active' && studio ? 'ready' : st === 'unknown' ? 'loading' : lost ? 'lost' : st;
  const tone = key === 'ready' || key === 'active' ? 'ok' : key === 'recent' ? 'info' : key === 'linked' || key === 'lost' ? 'warn' : 'muted';
  el.dataset.tone = tone;
  el.innerHTML = `<span class="hm-status-dot"></span><span>${st === 'unknown' ? t('hm.unknownT') : t('hm.status.' + key)}</span>${key === 'lost' ? `<a class="hm-link" href="#/connect">${t('hm.reconnect')}${icon('arrow-right')}</a>` : ''}`;
  // « En direct » seulement quand Claude est vraiment branché et actif.
  const live = $('#hm-live');
  if (live) live.hidden = st !== 'active';
}

// Charge l'état réel des trois services (la page s'affiche avant, avec des squelettes).
// hmGen change à chaque affichage de l'accueil : un chargement d'un affichage précédent ne remplit rien.
let hmGen = 0;
async function hmLoad(force) {
  const gen = hmGen;
  const alive = () => gen === hmGen && $('#hm-root');
  const [mcp, rs, places] = await Promise.all([
    api('/mcp').catch(() => HM.mcp),
    api('/robloxstudio').catch(() => null),
    api('/place/studios' + (force ? '?force=1' : '')).then((d) => (d && d.studios) || []).catch(() => (typeof PLACES !== 'undefined' ? PLACES : null)),
  ]);
  if (!alive()) return;
  HM.mcp = mcp; HM.rs = rs; HM.places = places;
  hmSvcFill('claude', hmClaudeInfo(mcp));
  hmSvcFill('rstudio', hmStudioInfo(rs, places));
  hmRenderStart();
  hmRenderStatus();
  // Blender répond plus lentement (ping de l'add-on, jusqu'à 4 s) : sa carte se remplit à part.
  const bl = await api('/blender').catch(() => null);
  if (!alive()) return;
  HM.bl = bl;
  hmSvcFill('blender', hmBlenderInfo(bl));
}

// ---------- Journal humanisé de Claude (accueil et page Connexion) ----------
// [famille, icône] par outil MCP ; le libellé vient de t('hm.tool.<famille>').
function hmToolInfo(tool) {
  const name = String(tool || '');
  const map = {
    search_resources: 'search', search_opensource: 'oss', load_skill: 'skill', list_skills: 'skill',
    get_example: 'example', list_examples: 'example', get_resource: 'resource', list_categories: 'resource',
    add_resource: 'add', import_url: 'add', generate_image: 'image', upload_image_to_roblox: 'upload',
    find_vfx_textures: 'textures', find_build_textures: 'textures', team_task_create: 'task', team_task_update: 'taskUpdate',
    rovex_folder: 'folder', rovex_assets: 'studio', find_lessons: 'lesson', lesson_get: 'lesson', lessons_todo: 'lesson',
    lesson_frames: 'lesson', lesson_save: 'lesson', explore_internet: 'explore', explore_status: 'explore',
    list_channels: 'channels', sync_channels: 'channels', update_notes: 'app', dev_app_info: 'app', dev_set_custom: 'app',
  };
  const fam = map[name] || (/^chat_/.test(name) ? 'chat' : /^team_/.test(name) ? 'team' : /^video_/.test(name) ? 'video'
    : /^meshy_/.test(name) ? 'model3d' : /^(blender_|r6_)/.test(name) ? 'blender' : /^studio_/.test(name) ? 'studio' : 'other');
  const ico = { search: 'search', oss: 'opensource', skill: 'skills', example: 'examples', resource: 'library', add: 'plus', image: 'image', upload: 'upload',
    textures: 'textures', task: 'check', taskUpdate: 'check', folder: 'folders', studio: 'robloxstudio', lesson: 'learn', explore: 'explore', channels: 'channels',
    app: 'sliders', chat: 'chat', team: 'team', video: 'film', model3d: 'cube', blender: 'blender', other: 'spark' }[fam];
  return { fam, ico };
}
function activityList(log) {
  if (!log || !log.length) {
    return uiEmpty({ ico: 'chat', title: t('hm.act.emptyT'), text: t('hm.act.emptyX'), action: `<a class="btn small" href="#/connect">${icon('connect')}${t('hm.act.emptyGo')}</a>` });
  }
  const prev = hmSeen;
  hmSeen = log[0].t || '';
  // Les identifiants bruts (ex. « afed524e ») ne sont pas des recherches lisibles : on les cache,
  // et le regroupement ×n compare ce qui est affiché.
  const shownQ = (l) => (l.q && !/^[0-9a-f-]{6,}$/i.test(l.q) ? l.q : '');
  const rows = [];
  for (const l of log) {
    const last = rows[rows.length - 1];
    if (last && last.tool === l.tool && shownQ(last) === shownQ(l)) { last.n++; continue; }
    rows.push({ ...l, n: 1 });
  }
  return `<ul class="hm-acts">${rows.slice(0, 6).map((l) => {
    const { fam, ico } = hmToolInfo(l.tool);
    const label = t('hm.tool.' + fam, { tool: l.tool });
    const q = shownQ(l);
    // Catégorie inconnue (texte libre) : on garde son nom plutôt que la clé de traduction.
    const cats = l.category ? l.category.split(' + ').map((x) => { const lb = cat(x).label; return lb === 'cat.' + x ? x : lb; }).join(' + ') : '';
    const isNew = prev && l.t > prev;
    return `<li class="hm-act ${isNew ? 'is-new' : ''}" title="${esc(l.tool)}">
      <span class="hm-act-ico">${icon(ico)}</span>
      <div class="hm-act-main">
        <b>${esc(label)}${q ? ` <q>${esc(q)}</q>` : ''}${l.n > 1 ? ` <span class="hm-act-n">×${l.n}</span>` : ''}</b>
        <small>${[cats ? `<span class="hm-act-cat">${esc(cats)}</span>` : '', typeof l.count === 'number' ? esc(t('act.results', { n: l.count })) : '', `<span title="${esc(dateTime(l.t))}">${esc(ago(l.t))}</span>`].filter(Boolean).join('<i>·</i>')}</small>
      </div>
    </li>`;
  }).join('')}</ul>`;
}
