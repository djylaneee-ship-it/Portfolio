// Refonte 2.43 : code de la zone « studio ». Chargé après app.js.
// Page Roblox Studio (état du pont, test, places ouvertes, guide, packs d'assets) et page d'une place (scripts, réglages).

// Erreur lisible : clé envoyée par le serveur (rs.err.*), sinon le message reçu.
function rsErr(e, fallbackKey) {
  const k = e && (e.key || e.errorKey);
  if (k && has('rs.err.' + k)) return t('rs.err.' + k);
  if (k && has('err.' + k)) return t('err.' + k, (e && e.vars) || {});
  if (fallbackKey && has('rs.err.' + fallbackKey)) return t('rs.err.' + fallbackKey);
  return (e && (e.message || e.error)) || t('err.generic');
}

// Icône et teinte d'un script selon sa classe.
const RS_SCRIPT = { Script: ['terminal', 'srv'], LocalScript: ['monitor', 'cli'], ModuleScript: ['cube', 'mod'] };
const rsScriptIco = (cls) => { const [ico, tone] = RS_SCRIPT[cls] || ['changelog', 'mod']; return `<span class="rs-sico ${tone}">${icon(ico)}</span>`; };
const rsKb = (n) => (n >= 1024 ? (n / 1024).toFixed(n >= 10240 ? 0 : 1) + ' Ko' : (n || 0) + ' o');

// ---------- Roblox Studio : Rovex se branche sur le serveur MCP de Studio et repasse ses outils à Claude ----------
let rsPollTimer = null;
let rsTestHtml = ''; // dernier résultat du test, gardé quand l'état se met à jour
let rsStudioFound = false; // Roblox Studio trouvé sur ce PC (dossier content), lu au chargement de la page
async function renderRobloxStudio() {
  rsTestHtml = '';
  // Les places arrivent après coup : Studio peut être lent, la page s'affiche tout de suite.
  const plReq = api('/robloxstudio/places').catch(() => null);
  const [d, ra] = await Promise.all([api('/robloxstudio'), api('/robloxstudio/assets').catch(() => null)]);
  const st = d.status || {};
  const tools = st.tools || [];
  rsStudioFound = Boolean(ra && ra.contentDirs);
  // En-tête : actions secondaires ; « Reconnecter » ne sert que pont allumé. L'action principale est l'interrupteur de la carte d'état.
  view.innerHTML = `
    <div id="rs-page">
    ${pageHead(t('navsec.roblox'), t('nav.rstudio'), t('rs.sub'), `${d.enabled ? `<button class="btn" id="rs-retry">${icon('refresh')}${t('rs.retry')}</button>` : ''}<button class="btn" id="rs-test">${icon('play')}${t('rs.test')}</button>`)}
    <div id="rs-live"></div>
    <div class="rs-cols">
      <section class="rs-sec">
        <div class="rs-sec-head"><h2>${icon('help')}${t('rs.guideTitle')}</h2><p>${t('rs.guideText')}</p></div>
        <ol class="rs-guide" id="rs-guide"></ol>
      </section>
      <section class="rs-sec">
        <div class="rs-sec-head"><h2>${icon('layers')}${t('ra.title')}</h2><p>${t('rs.assetsText')}</p></div>
        ${ra ? `<div class="panel rs-assets">
          <div class="rs-line"><div><b>${t('ra.auto')}</b><small>${t('rs.assetsAuto')}</small></div><label class="switch"><input type="checkbox" id="ra-auto" ${ra.auto ? 'checked' : ''}><span></span></label></div>
          <div class="rs-packs">${ra.packs.map((p) => `<span class="rs-pack" title="${esc(p.path)}">${icon('cube')}${esc(p.name)}</span>`).join('')}</div>
          <p class="rs-note">${t('rs.assetsWhere')} <code>ReplicatedStorage.RovexAssets</code> · ${t('rs.packsV', { v: esc(String(ra.version)) })}${ra.items ? ' · ' + t('rs.assetsItems', { n: ra.items }) : ''}</p>
          ${ra.contentDirs ? '' : `<div class="row">${uiChip(t('ra.noStudio'), 'warn', 'alert')}</div>`}
          <div class="row"><button class="btn" id="ra-now" ${ra.contentDirs ? '' : 'disabled'}>${icon('download')}${t('rs.importAll')}</button><button class="btn" id="ra-folder">${icon('folders')}${t('ra.folder')}</button></div>
          <p class="rs-note">${t('ra.help')}</p>
        </div>` : `<div class="panel">${uiEmpty({ ico: 'alert', title: t('rs.err.generic'), text: '' })}</div>`}
        <div class="rs-sec-head" style="margin-top:22px"><h2>${icon('wrench')}${t('rs.toolsTitle')}</h2><p>${t('rs.toolsText', { prefix: esc(d.prefix) })}</p></div>
        <div class="panel rs-tools">${tools.length ? tools.map((x) => `<div class="rs-tool" title="${esc(x.description)}"><code>${esc(d.prefix + x.name)}</code><small>${esc(x.description.slice(0, 110))}</small></div>`).join('') : `<p class="rs-note" style="margin:0">${t('rs.noTools')}</p>`}</div>
      </section>
    </div>
    <section class="rs-sec">
      <div class="rs-sec-head"><h2>${icon('sliders')}${t('rs.advTitle')}</h2><p>${t('rs.advText')}</p></div>
      <details class="panel rs-adv" id="rs-adv-cfg" ${st.state === 'error' && /rsBadJson|rsNoServer|rsHttp|rsNoCommand|rsNoCommandFound|rsSpawn/.test(st.errorKey || '') ? 'open' : ''}>
        <summary>${icon('terminal')}<span><b>${t('rs.cfgTitle')}</b><small>${t('rs.cfgText')}</small></span>${icon('chevron-down', 'rs-chev')}</summary>
        <textarea class="input big rs-cfg" id="rs-cfg" spellcheck="false">${esc(d.config)}</textarea>
        <div class="row"><button class="btn primary" id="rs-save">${t('rs.save')}</button><button class="btn" id="rs-default">${t('cn.default')}</button></div>
      </details>
      <details class="panel rs-adv">
        <summary>${icon('image')}<span><b>${t('rs.ocTitle')}</b><small>${d.hasOpenCloud ? t('rs.ocOn') : t('rs.ocOff')}</small></span>${icon('chevron-down', 'rs-chev')}</summary>
        <p class="rs-note">${t('rs.ocText')}</p>
        <form class="row" id="rs-oc">
          <input class="input" id="rs-oc-key" type="password" style="flex:2;min-width:220px" placeholder="${d.hasOpenCloud ? t('rs.ocSaved') : t('rs.ocKey')}" autocomplete="off">
          <select class="select" id="rs-oc-type"><option value="user" ${d.creatorType === 'user' ? 'selected' : ''}>${t('rs.ocUser')}</option><option value="group" ${d.creatorType === 'group' ? 'selected' : ''}>${t('rs.ocGroup')}</option></select>
          <input class="input" id="rs-oc-id" style="flex:1;min-width:140px" inputmode="numeric" placeholder="${t('rs.ocId')}" value="${esc(d.creatorId)}">
          <button class="btn primary">${t('save')}</button>
        </form>
      </details>
    </section>
    </div>`;
  rsDrawLive(d, undefined);
  plReq.then((pl) => { if ($('#rs-page') && !$('#rs-live .spinner')) rsDrawLive(d, pl, true); });

  // Bouton occupé le temps d'une action, puis la page est redessinée.
  const run = async (b, fn) => {
    b.disabled = true;
    const old = b.innerHTML;
    b.innerHTML = `<span class="spinner"></span>${t('rs.connecting')}`;
    try { await fn(); transition(renderRobloxStudio); } catch (e) { toast(rsErr(e), true); b.disabled = false; b.innerHTML = old; }
  };
  $('#rs-save').onclick = (e) => run(e.currentTarget, () => api('/robloxstudio', { method: 'PUT', body: { config: $('#rs-cfg').value, enabled: true } }));
  if ($('#rs-retry')) $('#rs-retry').onclick = (e) => run(e.currentTarget, () => api('/robloxstudio/restart', { method: 'POST' }));
  $('#rs-test').onclick = (e) => rsTest(e.currentTarget);
  if ($('#ra-auto')) $('#ra-auto').onchange = (e) => api('/robloxstudio/assets', { method: 'PUT', body: { auto: e.target.checked } }).then(() => toast(t('toast.saved'))).catch((er) => toast(rsErr(er), true));
  if ($('#ra-now')) $('#ra-now').onclick = (e) => rsImport(e.currentTarget, null);
  if ($('#ra-folder')) $('#ra-folder').onclick = async () => {
    try { const r = await api('/robloxstudio/assets/folder', { method: 'POST' }); if (!r.shown) toast(r.path); } catch (er) { toast(rsErr(er), true); }
  };
  $('#rs-default').onclick = () => { $('#rs-cfg').value = d.defaultConfig; toast(t('rs.defaultSet')); };
  $('#rs-oc').onsubmit = async (e) => {
    e.preventDefault();
    const body = { creatorType: $('#rs-oc-type').value, creatorId: $('#rs-oc-id').value };
    if ($('#rs-oc-key').value.trim()) body.openCloudKey = $('#rs-oc-key').value.trim();
    try { await api('/robloxstudio', { method: 'PUT', body }); toast(t('toast.saved')); $('#rs-oc-key').value = ''; } catch (err) { toast(rsErr(err), true); }
  };
  refreshPlaces(true);
  rsPoll();
}

// Mise à jour discrète de l'état (connexion en cours, nouvel essai, place ouverte ou fermée) tant que la page est affichée.
function rsPoll() {
  clearTimeout(rsPollTimer);
  rsPollTimer = setTimeout(async () => {
    if (!$('#rs-page') || document.hidden) { if ($('#rs-page')) rsPoll(); return; }
    if ($('#rs-live .spinner')) { rsPoll(); return; } // une action est en cours
    try {
      const [d, pl] = await Promise.all([api('/robloxstudio'), api('/robloxstudio/places').catch(() => null)]);
      if ($('#rs-page') && !$('#rs-live .spinner')) rsDrawLive(d, pl, true);
    } catch {}
    if ($('#rs-page')) rsPoll();
  }, 6000);
}

// Carte d'état + places ouvertes + guide (redessinés sans toucher aux formulaires).
function rsDrawLive(d, pl, quiet) {
  const st = d.status || {};
  const state = d.enabled ? st.state || 'off' : 'off';
  const places = (pl && pl.places) || [];
  const active = places.find((p) => p.active) || (places.length === 1 ? places[0] : null);
  const tools = (st.tools || []).length;
  const why = state === 'error' ? rsErr({ key: st.errorKey, message: st.error }) : '';
  const retryIn = state === 'error' && st.nextRetryIn ? Math.ceil(st.nextRetryIn / 1000) : 0;
  // Titre + phrase de la carte d'état.
  let head; let text; let tone;
  if (state === 'off') { head = t('rs.h.off'); text = t('rs.h.offText'); tone = 'off'; }
  else if (state === 'starting') { head = t('rs.h.starting'); text = t('rs.h.startingText'); tone = 'wait'; }
  else if (state === 'error') { head = t('rs.h.error'); text = why + (retryIn ? ' ' + t('rs.retryIn', { n: retryIn }) : ''); tone = 'err'; }
  else if (pl === undefined) { head = t('rs.h.loading'); text = t('rs.h.loadingText'); tone = 'wait'; }
  else if (!places.length && pl && pl.listError) { head = t('rs.h.busy'); text = rsErr({ key: pl.listError }); tone = 'err'; }
  else if (!places.length) { head = t('rs.h.noPlace'); text = t('rs.h.noPlaceText'); tone = 'wait'; }
  else if (!active) { head = t('rs.h.pick'); text = t('rs.h.pickText', { n: places.length }); tone = 'wait'; }
  else { head = t('rs.h.ready', { name: esc(active.name) }); text = t('rs.h.readyText', { n: places.length, tools }); tone = 'ok'; }
  const check = (ico, label, value, ok) => `<div class="rs-check ${ok === true ? 'ok' : ok === false ? 'bad' : 'wait'}">
      <span class="rs-check-ico">${icon(ok === true ? 'check' : ok === false ? 'x' : ico)}</span>
      <span class="rs-check-txt"><small>${label}</small><b>${value}</b></span></div>`;
  const server = st.server ? esc([st.server.name, st.server.version].filter(Boolean).join(' ')) : '';
  // La section des places a pu être déplacée sous le guide au dessin précédent : on la retire avant de redessiner.
  const moved = $('#rs-places-sec');
  if (moved && !moved.closest('#rs-live')) moved.remove();
  $('#rs-live').innerHTML = `
    <section class="panel rs-hero ${tone} ${quiet ? 'quiet' : ''}">
      <div class="rs-hero-top">
        <span class="rs-orb">${icon('robloxstudio')}<i></i></span>
        <div class="rs-hero-text"><b>${head}</b><p>${text}</p></div>
        <label class="rs-switch"><span>${d.enabled ? t('rs.bridgeOn') : t('rs.bridgeOff')}</span><span class="switch"><input type="checkbox" id="rs-on" ${d.enabled ? 'checked' : ''}><span></span></span></label>
      </div>
      <div class="rs-checks">
        ${check('connect', t('rs.ck.bridge'), d.enabled ? t('rs.ck.on') : t('rs.ck.off'), d.enabled ? true : null)}
        ${check('robloxstudio', t('rs.ck.server'), state === 'ready' ? (server || t('rs.ck.reached')) : state === 'starting' ? t('rs.ck.starting') : state === 'off' ? '—' : t('rs.ck.unreached'), state === 'ready' ? true : state === 'error' ? false : null)}
        ${check('layers', t('rs.ck.places'), state !== 'ready' || pl === undefined || (pl && pl.listError) ? '—' : places.length ? t('rs.ck.nPlaces', { n: places.length }) : t('rs.ck.none'), state !== 'ready' || pl === undefined || (pl && pl.listError) || !places.length ? null : true)}
        ${check('target', t('rs.ck.active'), active ? esc(active.name) : places.length ? t('rs.ck.pick') : '—', active ? true : null)}
      </div>
      ${state === 'error' && st.error ? `<details class="rs-tech"><summary>${icon('terminal')}${t('rs.tech')}</summary><code>${esc(st.error)}</code></details>` : ''}
      <div id="rs-test-out">${rsTestHtml}</div>
    </section>
    <section class="rs-sec" id="rs-places-sec">
      <div class="rs-sec-head"><h2>${icon('cube')}${t('rs.placesTitle')}</h2><p>${t('rs.placesText')}</p></div>
      ${rsPlacesHtml(d, pl, state, why)}
    </section>`;
  // Guide : chaque étape cochée d'après l'état réel.
  const steps = [
    ['download', 'rs.g1', 'rs.g1t', state === 'ready' || rsStudioFound],
    ['robloxstudio', 'rs.s1', 'rs.s1t', state === 'ready'],
    ['cube', 'rs.g3', 'rs.g3t', places.length > 0],
    ['connect', 'rs.g4', 'rs.g4t', Boolean(d.enabled)],
    ['chat', 'rs.s3', 'rs.s3t', null],
  ];
  // Pont coupé : la prochaine étape est de l'allumer (étape 4), pas de réinstaller Studio.
  const next = !d.enabled ? 3 : steps.findIndex((s) => s[3] === false);
  if ($('#rs-guide')) $('#rs-guide').innerHTML = steps.map(([ico, h, p, done], i) => `
    <li class="rs-step ${done ? 'done' : i === next ? 'next' : ''}">
      <span class="rs-step-ico">${icon(done ? 'check' : ico)}</span>
      <div><b>${i + 1}. ${t(h)}</b><p>${t(p)}</p></div>
    </li>`).join('');
  $('#rs-on').onchange = async (e) => {
    const on = e.target.checked;
    $('#rs-live .rs-hero-text').innerHTML = `<b><span class="spinner"></span>${t('rs.connecting')}</b><p>${t('rs.h.startingText')}</p>`;
    try { await api('/robloxstudio', { method: 'PUT', body: { enabled: on } }); } catch (er) { toast(rsErr(er), true); }
    transition(renderRobloxStudio);
  };
  $$('[data-pilot]', $('#rs-live')).forEach((b) => b.onclick = async () => {
    b.disabled = true;
    b.innerHTML = `<span class="spinner"></span>${t('rs.pilotOn')}`;
    try {
      const p = places.find((x) => x.id === b.dataset.pilot);
      const r = await api('/robloxstudio/active', { method: 'PUT', body: { id: p.id, name: p.name } });
      toast(t('rs.pilotDone', { name: p.name }));
      const d2 = await api('/robloxstudio');
      rsDrawLive(d2, r);
      refreshPlaces();
    } catch (er) { toast(rsErr(er), true); b.disabled = false; }
  });
  $$('[data-import]', $('#rs-live')).forEach((b) => b.onclick = () => rsImport(b, b.dataset.import));
  rsBindCopy($('#rs-live'));
  $$('[data-act="on"]', $('#rs-live')).forEach((b) => b.onclick = () => { const s = $('#rs-on'); s.checked = true; s.onchange({ target: s }); });
  $$('[data-act="test"]', $('#rs-live')).forEach((b) => b.onclick = () => rsTest($('#rs-test')));
  const dot = $('#rs-dot');
  if (dot) dot.hidden = state !== 'ready';
  // Tant que tout n'est pas prêt, le guide passe avant « Places ouvertes » (qui n'a alors qu'un état vide).
  const sec = $('#rs-places-sec');
  const cols = $('#rs-page .rs-cols');
  if (sec && cols && state !== 'ready') cols.after(sec);
}

// Cartes des places ouvertes (ou l'état vide qui dit quoi faire).
function rsPlacesHtml(d, pl, state, why) {
  const places = (pl && pl.places) || [];
  if (state === 'off') return uiEmpty({ ico: 'connect', title: t('rs.e.offTitle'), text: t('rs.e.offText') });
  if (state === 'starting' || (state === 'ready' && pl === undefined)) return `<div class="rs-places"><div class="skel" style="min-height:150px"></div><div class="skel" style="min-height:150px"></div></div>`;
  if (state === 'error') return uiEmpty({ ico: 'alert', title: t('rs.e.errTitle'), text: `${why}<br>${t('rs.e.errText')}`, action: `<button class="btn" data-act="test">${icon('play')}${t('rs.test')}</button>` });
  if (!places.length && pl && pl.listError) return uiEmpty({ ico: 'clock', title: t('rs.e.busyTitle'), text: esc(rsErr({ key: pl.listError })), action: `<button class="btn" data-act="test">${icon('play')}${t('rs.test')}</button>` });
  if (!places.length) return uiEmpty({ ico: 'cube', title: t('rs.e.noPlaceTitle'), text: t('rs.e.noPlaceText') });
  const cur = (pl && pl.assetsVersion) || 1;
  const single = places.length === 1;
  return `<div class="rs-places">${places.map((p, i) => {
    const info = p.info || {};
    const a = info.assets;
    const imp = p.import;
    let assets;
    if (imp && imp.ok === false && !a) assets = uiChip(t('rs.a.failed'), 'err', 'alert');
    else if (!p.info) assets = uiChip(t('rs.a.unknown'), 'muted', 'help');
    else if (!a) assets = uiChip(t('rs.a.none'), 'warn', 'download');
    else if (Number(a.version) < cur) assets = uiChip(t('rs.a.old', { v: a.version, cur }), 'warn', 'refresh');
    else assets = uiChip(t('rs.a.ok', { v: a.version, n: a.items }), 'ok', 'check');
    const pilot = p.active || single
      ? uiChip(t('rs.pilot'), 'accent', 'target')
      : `<button class="btn small" data-pilot="${esc(p.id)}">${icon('target')}${t('rs.pilotBtn')}</button>`;
    const meta = [
      info.published ? `PlaceId ${esc(String(info.placeId))}` : '',
      info.studioVersion ? `Studio ${esc(String(info.studioVersion).split('.').slice(0, 2).join('.'))}` : '',
    ].filter(Boolean).join(' · ');
    return `<article class="panel rs-place ${p.active || single ? 'on' : ''}" style="--i:${i}">
      <div class="rs-place-top">
        <span class="rs-place-ico">${icon('cube')}</span>
        <div class="rs-place-name"><b title="${esc(p.name)}">${esc(p.name)}</b><small class="mono">${meta || '&nbsp;'}</small></div>
        ${pilot}
      </div>
      <div class="rs-place-chips">
        ${p.info ? (info.published ? uiChip(t('rs.pub'), 'ok', 'globe') : uiChip(t('rs.unpub'), 'warn', 'lock')) : ''}
        ${info.running ? uiChip(t('rs.running'), 'info', 'play') : ''}
        ${assets}
      </div>
      ${p.error ? `<p class="rs-place-err">${icon('alert')}${esc(rsErr(p.error))}</p>` : ''}
      ${imp && imp.ok === false ? `<p class="rs-place-err">${icon('alert')}${esc(imp.key && has('err.' + imp.key) ? t('err.' + imp.key, imp.vars || {}) : rsErr(imp))}${imp.tries && imp.tries < 5 ? ' · ' + t('ra.retrying') : ''}</p>` : ''}
      <div class="rs-place-actions">
        <a class="btn small primary" href="#/place?s=${encodeURIComponent(p.id)}">${icon('opensource')}${t('rs.openScripts')}</a>
        <a class="btn small" href="#/place?s=${encodeURIComponent(p.id)}&tab=values">${icon('sliders')}${t('pl.values')}</a>
        <button class="btn small" data-import="${esc(p.id)}">${icon('download')}${a ? t('rs.reimport') : t('rs.import')}</button>
      </div>
    </article>`;
  }).join('')}</div>`;
}

// « Tester la connexion » : lecture seule, chaque étape avec son résultat.
async function rsTest(b) {
  const out = $('#rs-test-out');
  if (!b || !out) return;
  b.disabled = true;
  const old = b.innerHTML;
  b.innerHTML = `<span class="spinner"></span>${t('rs.testing')}`;
  out.innerHTML = `<div class="rs-test"><div class="rs-test-row wait"><span class="spinner"></span><b>${t('rs.testing')}</b></div></div>`;
  const ids = ['bridge', 'tools', 'places', 'probe'];
  try {
    const r = await api('/robloxstudio/test', { method: 'POST', timeout: 60e3 });
    const by = Object.fromEntries(r.steps.map((s) => [s.id, s]));
    const detail = (s) => {
      if (!s.ok) return esc(rsErr(s));
      if (s.id === 'tools') return t('rs.t.toolsOk', { n: s.n });
      if (s.id === 'places') return esc(s.detail);
      if (s.id === 'probe') {
        const i = s.info || {};
        return [esc(i.name), i.studioVersion ? 'Studio ' + esc(i.studioVersion) : '', i.published ? t('rs.pub') + ' · PlaceId ' + esc(String(i.placeId)) : t('rs.unpub'),
          i.assets ? t('rs.a.ok', { v: i.assets.version, n: i.assets.items }) : t('rs.a.none')].filter(Boolean).join(' · ');
      }
      return esc(s.detail || t('rs.t.ok'));
    };
    const report = ['Rovex Hub · Roblox Studio', ...ids.map((id) => {
      const s = by[id];
      return `${!s ? '-' : s.ok ? 'OK' : 'ERREUR'} ${id}${s ? ` (${s.ms} ms)` : ''}: ${s ? (s.ok ? s.detail || '' : `${s.key || ''} ${s.error || ''}`) : 'skipped'}`.trim();
    })].join('\n');
    out.innerHTML = `<div class="rs-test ${r.ok ? 'ok' : 'bad'}">
      <div class="rs-test-title">${icon(r.ok ? 'check' : 'alert')}<b>${r.ok ? t('rs.t.allOk') : t('rs.t.someBad')}</b><small class="mono">${r.ms} ms</small><button class="btn small" data-rscopy="${esc(report)}">${icon('copy')}${t('rs.copyReport')}</button></div>
      ${ids.map((id) => {
        const s = by[id];
        const cls = !s ? 'skip' : s.ok ? 'ok' : 'bad';
        return `<div class="rs-test-row ${cls}"><span class="rs-test-ico">${icon(!s ? 'minus' : s.ok ? 'check' : 'x')}</span>
          <div><b>${t('rs.t.' + id)}</b><small>${s ? detail(s) : t('rs.t.skipped')}</small></div>${s ? `<small class="mono">${s.ms} ms</small>` : ''}</div>`;
      }).join('')}
    </div>`;
  } catch (e) {
    out.innerHTML = `<div class="rs-test bad"><div class="rs-test-title">${icon('alert')}<b>${t('rs.t.someBad')}</b></div><div class="rs-test-row bad"><span class="rs-test-ico">${icon('x')}</span><div><b>${t('rs.t.bridge')}</b><small>${esc(rsErr(e))}</small></div></div></div>`;
  }
  rsBindCopy(out);
  rsTestHtml = out.innerHTML.replace(/class="rs-test /, 'class="rs-test quiet ');
  b.disabled = false;
  b.innerHTML = old;
  try {
    const [d, pl] = await Promise.all([api('/robloxstudio'), api('/robloxstudio/places').catch(() => null)]);
    if ($('#rs-page')) rsDrawLive(d, pl, true);
  } catch {}
}

// Copie du rapport de test (l'icône du bouton est gardée).
function rsBindCopy(root) {
  $$('[data-rscopy]', root).forEach((b) => b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.rscopy); toast(t('copied')); } catch { toast(t('err.generic'), true); }
  });
}

// Import des packs d'assets : une place (id) ou toutes (null).
async function rsImport(b, id) {
  b.disabled = true;
  const old = b.innerHTML;
  b.innerHTML = `<span class="spinner"></span>${t('ra.importing')}`;
  try {
    const r = await api('/robloxstudio/assets', { method: 'POST', body: id ? { studioId: id, force: true } : { force: true } });
    const bad = r.places.filter((x) => !x.ok);
    const removed = r.places.reduce((n, x) => n + (x.scriptsRemoved || 0), 0);
    if (bad.length) toast(bad[0].key && has('err.' + bad[0].key) ? t('err.' + bad[0].key, bad[0].vars || {}) : rsErr(bad[0]), true);
    else toast(t('ra.ok', { n: r.places.length }) + (removed ? ' · ' + t('ra.scriptsRemoved', { n: removed }) : ''));
  } catch (er) { toast(rsErr(er), true); }
  b.disabled = false;
  b.innerHTML = old;
  if ($('#rs-page')) {
    const [d, pl] = await Promise.all([api('/robloxstudio'), api('/robloxstudio/places?force=1').catch(() => null)]);
    if ($('#rs-page')) rsDrawLive(d, pl);
  }
}

// ---------- La place ouverte dans Studio : scripts et réglages du jeu ----------
// Les Studio connectés apparaissent dans le menu, sous « Roblox Studio ».
let placesWatch = null;
let PLACES = [];
let rsActiveId = '';
async function refreshPlaces(force) {
  if (document.hidden && !force) return;
  const d = await api('/place/studios' + (force ? '?force=1' : '')).catch(() => null);
  PLACES = (d && d.studios) || [];
  rsActiveId = (d && d.active) || '';
  const dot = $('#rs-dot');
  if (dot && d) dot.hidden = !d.ready;
  const box = $('#side-places');
  if (!box) return;
  box.hidden = !PLACES.length;
  const cur = new URLSearchParams(location.hash.split('?')[1] || '').get('s') || '';
  $('#side-places-list').innerHTML = PLACES.map((p) => `<a href="#/place?s=${encodeURIComponent(p.id)}" data-s="${esc(p.id)}" class="rs-side ${location.hash.startsWith('#/place') && cur === p.id ? 'active' : ''}" title="${esc(p.name)}"><span class="rs-side-dot ${p.id === rsActiveId || PLACES.length === 1 ? 'on' : ''}"></span><span class="rs-side-name">${esc(p.name)}</span></a>`).join('');
}
function watchPlaces() {
  if (placesWatch) return;
  refreshPlaces();
  placesWatch = setInterval(refreshPlaces, 20e3);
}

const segKey = (segs) => JSON.stringify(segs);

async function renderPlace(params) {
  const s = params.get('s') || '';
  const tab = params.get('tab') === 'values' ? 'values' : 'scripts';
  const p = PLACES.find((x) => x.id === s) || { name: 'Roblox Studio' };
  const link = (t2) => `#/place?s=${encodeURIComponent(s)}${t2 === 'values' ? '&tab=values' : ''}`;
  view.innerHTML = `
    <div id="pl-page">
    ${pageHead(t('navsec.roblox'), esc(p.name), t('pl.sub'), `<a class="btn" href="#/robloxstudio">${icon('arrow-left')}${t('rs.allPlaces')}</a><button class="btn" id="pl-refresh">${icon('refresh')}${t('pl.refresh')}</button>`)}
    <div class="pl-bar">${uiTabs([['scripts', t('pl.scripts'), 'opensource'], ['values', t('pl.values'), 'sliders']], tab, 'pl-tabs2')}<div class="pl-meta" id="pl-meta"></div></div>
    <div id="pl-body"><div class="pl-grid"><div class="skel" style="min-height:420px"></div><div class="skel" style="min-height:420px"></div></div></div>
    </div>`;
  $$('.pl-tabs2 [data-tab]').forEach((b) => b.onclick = () => { if (b.dataset.tab !== tab) location.hash = link(b.dataset.tab); });
  $('#pl-refresh').onclick = () => transition(() => renderPlace(params));
  // Fiche de la place (publiée ? pilotée par Claude ?) sans bloquer la page.
  api('/robloxstudio/places').then((r) => {
    const me = ((r && r.places) || []).find((x) => x.id === s);
    if (!me || !$('#pl-meta')) return;
    const i = me.info || {};
    $('#pl-meta').innerHTML = [
      me.active || r.places.length === 1 ? uiChip(t('rs.pilot'), 'accent', 'target') : '',
      me.info ? (i.published ? uiChip(t('rs.pub'), 'ok', 'globe') : uiChip(t('rs.unpub'), 'warn', 'lock')) : '',
    ].join('');
  }).catch(() => {});
  try {
    if (tab === 'values') await placeValues(s, params);
    else await placeScripts(s, params);
  } catch (e) {
    if (!$('#pl-body')) return;
    $('#pl-body').innerHTML = uiEmpty({ ico: 'alert', title: t('pl.error'), text: esc(rsErr(e)), action: `<a class="btn primary" href="#/robloxstudio">${icon('robloxstudio')}${t('rs.goStudio')}</a>` });
  }
}

async function placeScripts(s, params) {
  const d = await api('/place/scripts?s=' + encodeURIComponent(s));
  const list = d.scripts || [];
  if (d.name && $('.page-head .h1')) $('.page-head .h1').textContent = d.name;
  const body = $('#pl-body');
  if (!body) return;
  const counts = { all: list.length };
  for (const x of list) counts[x.class] = (counts[x.class] || 0) + 1;
  const filters = [['all', t('rs.f.all')], ['Script', 'Script'], ['LocalScript', 'LocalScript'], ['ModuleScript', 'ModuleScript']].filter(([k]) => k === 'all' || counts[k]);
  body.innerHTML = list.length ? `
    <div class="pl-grid">
      <div class="panel pl-list">
        <label class="pl-search">${icon('search')}<input class="input" id="pl-q" placeholder="${t('pl.search', { n: list.length })}" autocomplete="off"></label>
        <div class="pl-filters">${filters.map(([k, l]) => `<button class="pl-filter ${k === 'all' ? 'on' : ''}" data-f="${k}">${k === 'all' ? '' : rsScriptIco(k)}${esc(l)}<small>${counts[k]}</small></button>`).join('')}</div>
        <div id="pl-items" class="pl-items"></div>
      </div>
      <div class="panel pl-editor" id="pl-editor">${uiEmpty({ ico: 'opensource', title: t('pl.pick'), text: t('pl.pickText') })}</div>
    </div>` : uiEmpty({ ico: 'opensource', title: t('pl.none'), text: t('rs.noScripts') });
  if (!list.length) return;
  let open = null; // { item, source, dirty }
  let filter = 'all';
  const closed = new Set();
  const draw = () => {
    const q = $('#pl-q').value.trim().toLowerCase();
    const items = list.map((x, i) => ({ ...x, i })).filter((x) => (filter === 'all' || x.class === filter) && (!q || x.full.toLowerCase().includes(q)));
    const groups = {};
    for (const x of items) (groups[x.path[0][0]] = groups[x.path[0][0]] || []).push(x);
    $('#pl-items').innerHTML = Object.entries(groups).map(([svc, xs]) => `<div class="pl-group ${closed.has(svc) && !q ? 'shut' : ''}">
      <button class="pl-group-head" data-g="${esc(svc)}">${icon('chevron-down', 'pl-chev')}<span>${esc(svc)}</span><small>${xs.length}</small></button>
      <div class="pl-group-body">${xs.map((x) => `
      <button class="pl-item ${open && segKey(open.item.path) === segKey(x.path) ? 'active' : ''}" data-i="${x.i}" title="${esc(x.full)}">
        ${rsScriptIco(x.class)}<span class="pl-name"><b>${esc(x.path[x.path.length - 1][0])}</b><small>${esc(x.path.slice(1, -1).map((z) => z[0]).join(' › ')) || esc(svc)}</small></span><small class="pl-size mono">${rsKb(x.size)}</small>
      </button>`).join('')}</div></div>`).join('') || `<p class="rs-note" style="padding:8px">${t('pl.none')}</p>`;
    $$('[data-i]', $('#pl-items')).forEach((b) => b.onclick = () => openScript(list[Number(b.dataset.i)]));
    $$('[data-g]', $('#pl-items')).forEach((b) => b.onclick = () => { const g = b.dataset.g; if (closed.has(g)) closed.delete(g); else closed.add(g); draw(); });
  };
  $$('[data-f]', body).forEach((b) => b.onclick = () => { filter = b.dataset.f; $$('[data-f]', body).forEach((x) => x.classList.toggle('on', x === b)); draw(); });
  const openScript = async (item) => {
    if (open && open.dirty && !confirm(t('pl.discard'))) return;
    const ed = $('#pl-editor');
    ed.innerHTML = '<div class="skel" style="min-height:420px"></div>';
    try {
      const r = await api('/place/read', { method: 'POST', body: { s, path: item.path } });
      open = { item, source: r.source, dirty: false };
      draw();
      const lines = r.source.split('\n').length;
      ed.innerHTML = `
        <div class="pl-head">
          ${rsScriptIco(r.class)}
          <div class="pl-head-name"><b>${esc(item.path[item.path.length - 1][0])}<span class="pl-class">${esc(r.class)}</span></b><small class="mono" title="${esc(r.full)}">${esc(r.full)}</small></div>
          <div class="pl-head-actions">
            <span class="pl-dirty" id="pl-dirty" hidden>${t('pl.unsaved')}</span>
            <button class="icon-btn" id="pl-copy" title="${t('copy')}">${icon('copy')}</button>
            <button class="icon-btn" id="pl-reload" title="${t('rs.reload')}">${icon('refresh')}</button>
            <button class="btn primary" id="pl-save">${icon('upload')}${t('pl.save')}</button>
          </div>
        </div>
        <div class="code-ed"><pre class="gutter" id="pl-gutter"></pre><div class="pl-code-wrap" id="pl-wrap"><pre class="pl-hl" id="pl-hl" aria-hidden="true"></pre><textarea id="pl-code" spellcheck="false" wrap="off"></textarea></div></div>
        <div class="pl-foot mono"><span id="pl-stats">${t('rs.lines', { n: lines })} · ${rsKb(new Blob([r.source]).size)}</span><span>${t('rs.saveHint')}</span></div>`;
      const ta = $('#pl-code');
      const hl = $('#pl-hl');
      ta.value = r.source;
      // Couleurs du code (mots-clés, textes, commentaires, nombres) dessinées sous la zone de saisie.
      const canHl = typeof highlight === 'function' && r.source.length < 300e3;
      $('#pl-wrap').classList.toggle('plain', !canHl);
      let hlFrame = 0;
      const paint = () => {
        if (!canHl) return;
        cancelAnimationFrame(hlFrame);
        hlFrame = requestAnimationFrame(() => { hl.innerHTML = highlight(ta.value) + '\n '; hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft; });
      };
      const gutter = () => { $('#pl-gutter').textContent = Array.from({ length: ta.value.split('\n').length }, (_, i) => i + 1).join('\n'); };
      gutter();
      paint();
      ta.onscroll = () => { $('#pl-gutter').scrollTop = ta.scrollTop; hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft; };
      ta.oninput = () => { open.dirty = ta.value !== open.source; $('#pl-dirty').hidden = !open.dirty; gutter(); paint(); $('#pl-stats').textContent = t('rs.lines', { n: ta.value.split('\n').length }) + ' · ' + rsKb(new Blob([ta.value]).size); };
      ta.onkeydown = (e) => {
        if (e.key === 'Tab') { e.preventDefault(); const a = ta.selectionStart; ta.setRangeText('\t', a, ta.selectionEnd, 'end'); ta.oninput(); }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      };
      const save = async () => {
        const b = $('#pl-save');
        b.disabled = true;
        try {
          await api('/place/write', { method: 'POST', body: { s, path: item.path, source: ta.value } });
          open.source = ta.value; open.dirty = false; $('#pl-dirty').hidden = true;
          toast(t('pl.saved'));
        } catch (e) { toast(rsErr(e), true); }
        b.disabled = false;
      };
      $('#pl-save').onclick = save;
      $('#pl-copy').onclick = async () => { try { await navigator.clipboard.writeText(ta.value); toast(t('copied')); } catch { toast(t('err.generic'), true); } };
      $('#pl-reload').onclick = () => { if (open.dirty && !confirm(t('pl.discard'))) return; open.dirty = false; openScript(item); };
    } catch (e) { ed.innerHTML = uiEmpty({ ico: 'alert', title: t('pl.error'), text: esc(rsErr(e)) }); }
  };
  $('#pl-q').oninput = draw;
  draw();
  const want = params.get('path');
  if (want) { const it = list.find((x) => x.full === want); if (it) openScript(it); }
}

async function placeValues(s) {
  const d = await api('/place/values?s=' + encodeURIComponent(s) + '&force=1');
  if (d.name && $('.page-head .h1')) $('.page-head .h1').textContent = d.name;
  const body = $('#pl-body');
  if (!body) return;
  const total = d.groups.reduce((n, g) => n + g.values.length, 0);
  if (!total) { body.innerHTML = uiEmpty({ ico: 'sliders', title: t('pv.none'), text: t('pv.noneText') }); return; }
  body.innerHTML = `
    <div class="pv-top"><label class="pl-search" style="flex:1">${icon('search')}<input class="input" id="pv-q" placeholder="${t('pv.search', { n: total })}" autocomplete="off"></label><p class="rs-note">${t('rs.pvHelp')}</p></div>
    <div id="pv-groups" class="pv-groups"></div>`;
  const KIND = { number: ['rs.k.number', 'info'], string: ['rs.k.string', 'muted'], bool: ['rs.k.bool', 'accent'] };
  const input = (v, gi, vi) => {
    const id = `pv-${gi}-${vi}`;
    if (v.kind === 'bool') return `<label class="switch"><input type="checkbox" id="${id}" ${v.value ? 'checked' : ''}><span></span></label>`;
    return `<input class="input pv-in ${v.kind === 'number' ? 'pv-num' : ''}" id="${id}" type="${v.kind === 'number' ? 'number' : 'text'}" step="any" value="${esc(String(v.value))}">`;
  };
  const draw = () => {
    const q = $('#pv-q').value.trim().toLowerCase();
    $('#pv-groups').innerHTML = d.groups.map((g, gi) => {
      const rows = g.values.map((v, vi) => ({ v, vi })).filter(({ v }) => !q || `${g.full} ${v.group} ${v.name} ${v.comment}`.toLowerCase().includes(q));
      if (!rows.length) return '';
      return `<div class="panel pv-card" style="--i:${gi}">
        <div class="pl-head">${rsScriptIco(g.class)}<div class="pl-head-name"><b>${esc(g.path[g.path.length - 1][0])}<span class="pl-class">${t('rs.nValues', { n: g.values.length })}</span></b><small class="mono">${esc(g.full)}</small></div>
          <a class="btn small" href="#/place?s=${encodeURIComponent(s)}&path=${encodeURIComponent(g.full)}">${icon('opensource')}${t('pv.code')}</a></div>
        ${rows.map(({ v, vi }) => `<div class="pv-row">
          <div class="pv-label"><b>${v.group ? `<span>${esc(v.group)} › </span>` : ''}${esc(v.name)}</b>${v.comment ? `<small>${esc(v.comment)}</small>` : ''}</div>
          <span class="pv-kind">${uiChip(t(KIND[v.kind][0]), KIND[v.kind][1])}<small class="mono">${t('pv.line', { n: v.line })}</small></span>
          <div class="pv-ctl">${input(v, gi, vi)}<button class="btn small primary" data-save="${gi}-${vi}" hidden>${t('save')}</button></div></div>`).join('')}
      </div>`;
    }).join('') || uiEmpty({ ico: 'search', title: t('rs.noMatch'), text: '' });
    $$('.pv-row').forEach((row) => {
      const btn = row.querySelector('[data-save]');
      const [gi, vi] = btn.dataset.save.split('-').map(Number);
      const v = d.groups[gi].values[vi];
      const el = row.querySelector(`#pv-${gi}-${vi}`);
      const val = () => (v.kind === 'bool' ? el.checked : v.kind === 'number' ? Number(el.value) : el.value);
      const save = async () => {
        btn.disabled = true;
        try {
          const r = await api('/place/value', { method: 'POST', body: { s, path: d.groups[gi].path, line: v.line, text: v.text, kind: v.kind, value: val() } });
          v.text = r.text; v.value = val(); btn.hidden = true;
          row.classList.add('saved');
          setTimeout(() => row.classList.remove('saved'), 900);
          toast(t('pv.saved', { name: v.name }));
        } catch (e) { toast(rsErr(e), true); if (v.kind === 'bool') el.checked = v.value; }
        btn.disabled = false;
      };
      if (v.kind === 'bool') el.onchange = save;
      else {
        el.oninput = () => { btn.hidden = String(val()) === String(v.value); row.classList.toggle('dirty', !btn.hidden); };
        el.onkeydown = (e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { el.value = v.value; el.oninput(); } };
        btn.onclick = save;
      }
    });
  };
  $('#pv-q').oninput = draw;
  draw();
}
