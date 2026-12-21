// Rovex Hub 2.43, zone « claude » : pages Connexion Claude, Skills, Prompts et Niveau de Claude.
// (Le Chat Claude garde sa logique dans app.js ; son habillage est dans ui/claude.css.)

// ---------- Petits outils communs ----------
// Chemin raccourci pour l'affichage : « …/Claude/claude_desktop_config.json » (le chemin complet reste dans l'infobulle).
function cxShortPath(s) {
  const str = String(s || '');
  if (!/[\\/]/.test(str) || /^\w+:\/\//.test(str) || /^localhost/.test(str)) return str;
  const parts = str.split(/[\\/]+/).filter(Boolean);
  return parts.length > 2 ? '…/' + parts.slice(-2).join('/') : str;
}
// Icône du kit pour chaque catégorie (skills et modèles de prompts).
const CX_CAT_ICO = { scripting: 'opensource', vfx: 'spark', animation: 'play', cutscenes: 'film', gui: 'grid', gfx: 'image', modeling: 'cube', building: 'buildtex', audio: 'mic', design: 'gamepad', gameplay: 'gamepad', tools: 'wrench' };
const cxCatIco = (id) => CX_CAT_ICO[id] || 'skills';
// Boutons « copier » qui gardent leur icône (bindCopy d'app.js remplace tout le texte).
function cxBindCopy(root = document) {
  $$('[data-cxcopy]', root).forEach((b) => b.onclick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!(await copyText(b.dataset.cxcopy))) return toast(t('toast.copyFail'), true);
    const old = b.innerHTML;
    b.innerHTML = icon('check') + (b.classList.contains('cx-mini') ? '' : `<span>${t('copied')}</span>`);
    b.classList.add('done');
    setTimeout(() => { b.innerHTML = old; b.classList.remove('done'); }, 1400);
  });
}
const cxCopyBtn = (text, label = t('copy'), cls = 'btn small') => `<button type="button" class="${cls}" data-cxcopy="${esc(text)}">${icon('copy')}<span>${label}</span></button>`;
// Apparition douce d'un bloc (onglets) ; coupée si l'utilisateur réduit les animations.
function cxReveal(el) {
  if (!el || reduced || !el.animate) return;
  el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
// Onglets d'une page : affiche le bon panneau, garde le choix dans l'URL sans recharger la page.
function cxTabs(root, route, current, onPick) {
  const show = (id, anim) => {
    $$('.ui-tab', root).forEach((b) => { const on = b.dataset.tab === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    $$('[data-pane]', view).forEach((p) => { p.hidden = p.dataset.pane !== id; });
    if (anim) cxReveal($(`[data-pane="${id}"]`, view));
    try { history.replaceState(null, '', '#/' + route + '?tab=' + id); } catch {}
    onPick(id);
  };
  $$('.ui-tab', root).forEach((b) => b.onclick = () => show(b.dataset.tab, true));
  show(current, false);
  return show;
}
const cxWantTab = (list, fallback) => {
  const want = new URLSearchParams(location.hash.split('?')[1] || '').get('tab');
  return list.includes(want) ? want : fallback;
};

// ---------- Connexion Claude : grande carte d'état, puis Diagnostic / Mes applis / Avancé / Activité ----------
let CX_TAB = 'diag';
const CX_TABS = ['diag', 'apps', 'adv', 'log'];
let CX_SHOW = null; // change d'onglet (page Connexion)
let CX_DIAG = null; // dernier diagnostic (réparations possibles)

// Grande carte d'état : état réel, appli, dernier signe, adresse du serveur et l'action principale.
function cxHero(m) {
  const st = m.state || (m.connected ? 'active' : 'none');
  const when = m.lastSeen && m.lastCall ? (m.lastSeen > m.lastCall ? m.lastSeen : m.lastCall) : (m.lastSeen || m.lastCall);
  const tone = { active: 'ok', recent: 'info', linked: 'warn', none: 'muted' }[st] || 'muted';
  const main = st === 'active' || st === 'recent'
    ? `<a class="btn primary" href="#/chat">${icon('chat')}<span>${t('cx.openChat')}</span></a>`
    : st === 'linked' ? `<button class="btn primary" id="cx-recheck">${icon('refresh')}<span>${t('cl.recheck')}</span></button>`
      : `<button class="btn primary" id="cx-link">${icon('connect')}<span>${t('cl.link')}</span></button>`;
  // Bouton secondaire : jamais vers l'onglet déjà ouvert juste en dessous.
  const second = st === 'active'
    ? `<button class="btn" data-goto="log">${icon('clock')}<span>${t('cx.seeLog')}</span></button>`
    : CX_TAB === 'diag' ? `<button class="btn" data-goto="apps">${icon('monitor')}<span>${t('cx.tApps')}</span></button>`
      : `<button class="btn" data-goto="diag">${icon('target')}<span>${t('cx.seeDiag')}</span></button>`;
  const host = String(m.url || '').replace(/^https?:\/\//, '');
  return `<section class="cx-hero ${st}" data-st="${st}" data-spot>
      <div class="cx-hero-ico"><span class="cx-orbit"></span><span class="cx-orbit two"></span>${icon('connect')}</div>
      <div class="cx-hero-body">
        ${uiChip(t('cx.st.' + st), tone)}
        <h2>${t(st === 'none' && when ? 'cx.h.lost' : 'cx.h.' + st)}</h2>
        <p>${t(st === 'none' && when ? 'cx.stt.lost' : 'cx.stt.' + st, { when: when ? ago(when) : '' })}</p>
        <div class="cx-meta">
          ${m.client ? `<span>${icon('monitor')}${t('cx.client')} <b>${esc(m.client)}</b></span>` : ''}
          <span>${icon('clock')}${t('cx.seen')} <b>${when ? ago(when) : t('dg.never')}</b></span>
          <span>${icon('globe')}${t('cx.server')} <code>${esc(host)}</code><button type="button" class="cx-mini" data-cxcopy="${esc(m.url)}" title="${t('copy')}">${icon('copy')}</button></span>
        </div>
      </div>
      <div class="cx-hero-act">${main}${second}</div>
    </section>`;
}
function cxBindHero() {
  const hero = $('.cx-hero');
  if (!hero) return;
  cxBindCopy(hero);
  $$('[data-goto]', hero).forEach((b) => b.onclick = () => { if (CX_SHOW) CX_SHOW(b.dataset.goto, true); $('#cx-tabbar').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' }); });
  // « Connecter automatiquement » : les mêmes réparations que le diagnostic (Claude Desktop et/ou Claude Code).
  const link = $('#cx-link', hero);
  if (link) link.onclick = async () => {
    link.disabled = true;
    try {
      const fixes = CX_DIAG ? CX_DIAG.checks.filter((c) => c.fix) : [];
      if (fixes.length) for (const x of fixes) await api('/claude/' + x.fix, { method: 'POST' });
      else await api('/claude/desktop', { method: 'POST' });
      toast(t('toast.saved'));
      transition(renderConnect);
    } catch (e) { toast(e.message, true); link.disabled = false; if (CX_SHOW) CX_SHOW('apps', true); }
  };
  const re = $('#cx-recheck', hero);
  if (re) re.onclick = () => transition(renderConnect);
}
// État en direct : quand Claude se connecte ou se déconnecte, la carte (et le diagnostic) se mettent à jour seuls.
setInterval(async () => {
  const hero = $('.cx-hero');
  if (!hero || document.hidden) return;
  await refreshMcp();
  const st = MCP.state || (MCP.connected ? 'active' : 'none');
  if (!hero.isConnected || st === hero.dataset.st) return;
  hero.outerHTML = cxHero(MCP);
  cxBindHero();
  cxReveal($('.cx-hero'));
  loadDiag(); loadClaudeApps();
}, 8000);

async function renderConnect() {
  await refreshMcp();
  const m = MCP;
  CX_TAB = cxWantTab(CX_TABS, CX_TAB);
  CX_DIAG = null;
  // Claude Desktop n'accepte que des serveurs lancés par une commande (pas d'adresse http dans son fichier).
  const cfg = JSON.stringify({ mcpServers: { 'rovex-hub': m.desktopEntry || { command: 'node', args: [m.mcpPath] } } }, null, 2);
  const cmd = `claude mcp add --transport http rovex-hub ${m.url}`;
  const clients = [
    ['Cursor', 'C', '~/.cursor/mcp.json', JSON.stringify({ mcpServers: { 'rovex-hub': { url: m.url } } }, null, 2)],
    ['Windsurf', 'W', '~/.codeium/windsurf/mcp_config.json', JSON.stringify({ mcpServers: { 'rovex-hub': { serverUrl: m.url } } }, null, 2)],
    ['VS Code (Copilot)', 'VS', '.vscode/mcp.json', JSON.stringify({ servers: { 'rovex-hub': { type: 'http', url: m.url } } }, null, 2)],
  ];
  view.innerHTML = `
    ${pageHead(t('navsec.claude'), t('nav.connect'), t('cx.cnSub'))}
    ${cxHero(m)}
    <div class="cx-tabbar" id="cx-tabbar">${uiTabs([['diag', t('cx.tDiag'), 'target'], ['apps', t('cx.tApps'), 'monitor'], ['adv', t('cx.tAdv'), 'sliders'], ['log', t('cx.tLog'), 'clock']], CX_TAB, 'cx-tabs')}</div>
    <div class="cx-pane" data-pane="diag"><div class="panel cx-diag" id="cn-diag"><div class="skel" style="min-height:260px"></div></div></div>
    <div class="cx-pane" data-pane="apps" hidden>
      <div class="cx-sec"><h3>${t('cx.appsTitle')}</h3><p>${t('cx.appsText')}</p></div>
      <div class="cx-apps" id="claude-apps"><div class="skel" style="min-height:200px"></div><div class="skel" style="min-height:200px"></div></div>
      <a class="cx-chatlink" href="#/chat" data-spot><span class="cx-tile">${icon('chat')}</span><div><b>${t('cn.chatTitle')}</b><p>${t('cn.chatText')}</p></div>${icon('arrow-right')}</a>
      <div class="cx-sec"><h3>${t('cn.othersTitle')}</h3><p>${t('cn.othersText')}</p></div>
      <div class="cx-clients">${clients.map(([name, mono, file, snippet]) => `
        <div class="cx-client" data-spot>
          <div class="cx-client-top"><span class="cx-client-ico">${mono}</span><div><b>${name}</b><small class="mono">${esc(file)}</small></div></div>
          <details><summary>${icon('chevron-right')}<span>${t('cx.seeCfg')}</span></summary><pre class="cx-code">${esc(snippet)}</pre></details>
          ${cxCopyBtn(snippet, t('cx.copyCfg'))}
        </div>`).join('')}</div>
    </div>
    <div class="cx-pane" data-pane="adv" hidden>
      <div class="cx-grid2">
        <div class="panel cx-card" data-spot><div class="cx-card-head"><span class="cx-tile">${icon('monitor')}</span><div><h3>${t('cx.manualTitle')}</h3><p>${t('cx.manualText')}</p></div></div>
          <pre class="cx-code">${esc(cfg)}</pre><div class="row">${cxCopyBtn(cfg, t('cn.copyCfg'), 'btn')}</div></div>
        <div class="panel cx-card" data-spot><div class="cx-card-head"><span class="cx-tile">${icon('terminal')}</span><div><h3>${t('cx.cmdTitle')}</h3><p>${t('cx.cmdText')}</p></div></div>
          <pre class="cx-code">${esc(cmd)}</pre><div class="row">${cxCopyBtn(cmd, t('cn.copyCmd'), 'btn')}</div></div>
      </div>
      <div class="panel cx-card" data-spot><div class="cx-card-head"><span class="cx-tile">${icon('search')}</span><div><h3>${t('cx.testTitle')}</h3><p>${t('cn.s3t')}</p></div></div>
        <form class="cx-test" id="cx-test"><input class="input" id="cn-q" value="${esc(t('cn.testQ'))}" aria-label="${t('cn.testLabel')}"><button class="btn primary" id="cn-test">${icon('search')}<span>${t('cn.testGo')}</span></button></form>
        <div class="cx-test-out" id="cn-out"></div></div>
      <div class="cx-grid2 admin-only">
        <div class="panel cx-card" data-spot><div class="cx-card-head"><span class="cx-tile">${icon('wrench')}</span><div><h3>${t('cn.tools')}</h3><p>${t('cn.toolsT')}</p></div></div>
          <div class="cx-tools">${(m.tools || []).map((x) => `<div class="tool"><div><b>${esc(x.name)}</b><small>${esc(t('tool.' + x.name))}</small></div>
            <label class="switch"><input type="checkbox" data-tool="${x.name}" ${x.enabled ? 'checked' : ''}><span></span></label></div>`).join('')}</div></div>
        <div class="panel cx-card" data-spot><div class="cx-card-head"><span class="cx-tile">${icon('edit')}</span><div><h3>${t('cn.instr')}</h3><p>${t('cn.instrT')}</p></div></div>
          <textarea class="input big" id="cn-instr" spellcheck="false">${esc(m.instructions || '')}</textarea>
          <div class="row" style="margin-top:14px"><button class="btn primary" id="cn-save">${t('save')}</button><button class="btn" id="cn-default">${t('cn.default')}</button></div></div>
      </div>
    </div>
    <div class="cx-pane" data-pane="log" hidden>
      <div class="panel cx-card" data-spot><div class="cx-card-head"><span class="cx-tile">${icon('clock')}</span><div><h3>${t('act.title')}</h3><p>${t('cx.logText')}</p></div><span class="live"><span class="pulse"></span>${t('act.live')}</span></div>
        <div id="cn-log">${activityList(m.log || [])}</div></div>
    </div>`;
  cxBindCopy(view);
  CX_SHOW = cxTabs($('#cx-tabbar'), 'connect', CX_TAB, (id) => { CX_TAB = id; });
  cxBindHero();
  loadClaudeApps();
  loadDiag();
  $$('[data-tool]').forEach((i) => i.onchange = async () => {
    await api('/mcp', { method: 'PUT', body: { tools: { [i.dataset.tool]: i.checked } } });
    toast(t('toast.saved'));
  });
  const save = $('#cn-save');
  if (save) save.onclick = async () => { await api('/mcp', { method: 'PUT', body: { instructions: $('#cn-instr').value } }); toast(t('toast.saved')); };
  const def = $('#cn-default');
  if (def) def.onclick = () => {
    $('#cn-instr').value = m.defaultInstructions;
    $('#cn-instr').animate([{ background: 'rgba(124,58,237,.25)' }, { background: 'transparent' }], { duration: 700 });
  };
  $('#cx-test').onsubmit = async (e) => {
    e.preventDefault();
    const b = $('#cn-test');
    const out = $('#cn-out');
    b.disabled = true;
    out.innerHTML = '<div class="skel" style="min-height:90px"></div>';
    try {
      const r = await api('/mcp/test', { method: 'POST', body: { query: $('#cn-q').value } });
      const rows = [...r.examples.map((x) => ['examples', t('term.example') + ' · ' + statusLabel(x.status), x.title]), ...r.results.map((x) => ['library', typeLabel(x.type), x.title])];
      out.innerHTML = rows.length
        ? `<p class="cx-test-n">${t('cx.testN', { n: rows.length })}</p>` + rows.map(([ico, a, b2], i) => `<div class="cx-res" style="--i:${i}"><span class="cx-res-ico">${icon(ico)}</span><b>${esc(b2)}</b><small>${esc(a)}</small></div>`).join('')
        : `<p class="cx-note">${icon('info')}<span><b>${t('yt.none')}.</b> ${t('cx.testEmpty')}</span></p>`;
    } catch (err) { out.innerHTML = ''; toast(err.message, true); }
    b.disabled = false;
  };
}

// Diagnostic de la connexion : un point par maillon (vert / orange / rouge) avec quoi faire, et un bouton qui répare ce qui peut l'être.
async function loadDiag() {
  const box = $('#cn-diag');
  if (!box) return;
  let r;
  try { r = await api('/claude/diagnose'); CX_DIAG = r; }
  catch (e) {
    box.innerHTML = uiEmpty({ ico: 'alert', title: t('cx.diagErr'), text: esc(e.message), action: `<button class="btn" id="dg-run">${icon('refresh')}<span>${t('cn.diagRun')}</span></button>` });
    $('#dg-run', box).onclick = () => { box.innerHTML = '<div class="skel" style="min-height:260px"></div>'; loadDiag(); };
    return;
  }
  // Claude Code installé suffit : Claude Desktop absent n'est alors qu'un avertissement,
  // et ses deux points suivants attendent (rien à réparer tant qu'il n'est pas installé).
  const byId = (id) => r.checks.find((x) => x.id === id);
  const codeOk = (byId('codeInstalled') || {}).ok === true;
  const deskOk = (byId('desktopInstalled') || {}).ok === true;
  const level = (x) => {
    if (x.ok === true) return 'ok';
    if (!deskOk && (x.id === 'desktopLinked' || x.id === 'desktopActive')) return 'wait';
    if (x.id === 'desktopInstalled' && codeOk) return 'warn';
    return x.ok === 'warn' || x.optional ? 'warn' : 'ko';
  };
  const ICO = { ok: 'check', warn: 'alert', ko: 'x', wait: 'clock' };
  const bad = r.checks.filter((x) => level(x) === 'ko');
  // La jauge ne compte que les points requis (ok / ko) : optionnels et « en attente » à part.
  const counted = r.checks.filter((x) => ['ok', 'ko'].includes(level(x)));
  const okN = counted.filter((x) => level(x) === 'ok').length;
  const optN = r.checks.length - counted.length;
  const pct = counted.length ? Math.round((okN / counted.length) * 100) : 0;
  // Les points rangés par maillon : Rovex, Claude Desktop, Claude Code (dans l'ordre : installé → ajouté → lancé).
  const GROUPS = [['Rovex Hub', 'connect', ['server', 'bridge', 'lastCall']], ['Claude Desktop', 'monitor', ['desktopInstalled', 'desktopLinked', 'desktopActive']], ['Claude Code', 'terminal', ['codeInstalled', 'codeLinked', 'codeActive']]];
  const placed = new Set(GROUPS.flatMap((g) => g[2]));
  const groups = GROUPS.map(([name, ico, ids]) => [name, ico, ids.map((id) => r.checks.find((x) => x.id === id)).filter(Boolean)]);
  const rest = r.checks.filter((x) => !placed.has(x.id));
  if (rest.length) groups[0][2].push(...rest);
  box.innerHTML = `
    <div class="cx-diag-head">
      <div><h3>${t('cn.diagTitle')}</h3><p>${t('cn.diagText')}</p></div>
      ${bad.length ? uiChip(t('cn.diagIssues', { n: bad.length }), 'warn', 'alert') : uiChip(t('cx.diagOk'), 'ok', 'check')}
    </div>
    <div class="cx-diag-meter"><div class="cx-meter"><i style="--w:${pct}%"></i></div><span>${t('cx.checksReq', { n: okN, total: counted.length })}${optN ? ` <small class="cx-diag-opt">· ${t(optN === 1 ? 'cx.checksOpt_one' : 'cx.checksOpt', { n: optN })}</small>` : ''}</span></div>
    <div class="cx-groups">${groups.map(([name, ico, list], gi) => {
      const okG = list.filter((x) => level(x) === 'ok').length;
      return `<div class="cx-group" style="--i:${gi}">
        <div class="cx-group-head"><span class="cx-group-ico">${icon(ico)}</span><b>${name}</b>${uiChip(`${okG}/${list.length}`, okG === list.length ? 'ok' : list.some((x) => level(x) === 'ko') ? 'err' : okG ? 'warn' : 'muted')}</div>
        ${list.map((x, i) => {
          const l = level(x);
          const sub = l === 'wait' ? '' : x.when ? t('cl.lastSeen', { when: ago(x.when) }) : x.detail ? cxShortPath(x.detail) : '';
          return `<div class="cx-check ${l}" style="--i:${gi * 3 + i}"><span class="cx-check-ico">${icon(ICO[l])}</span><div class="cx-check-body">
            <b>${t(l !== 'ok' && l !== 'wait' && t('dg.no.' + x.id) !== 'dg.no.' + x.id ? 'dg.no.' + x.id : 'dg.' + x.id)}${x.optional && l !== 'ok' ? ` ${uiChip(t('dg.optional'), 'muted')}` : ''}</b>
            ${sub ? `<small class="mono"${x.detail && !x.when ? ` title="${esc(x.detail)}"` : ''}>${esc(sub)}</small>` : ''}
            ${l === 'wait' ? `<p>${t('cx.dgWaitDesktop')}</p>` : l !== 'ok' ? `<p>${t('dg.fix.' + x.id)}</p>` : ''}
            ${x.id === 'desktopInstalled' && l !== 'ok' ? `<a class="btn small" href="https://claude.ai/download" target="_blank" rel="noopener">${icon('download')}<span>${t('cl.download')}</span></a>` : ''}</div></div>`;
        }).join('')}</div>`;
    }).join('')}</div>
    ${r.others.length ? `<p class="cx-note">${icon('info')}<span>${t('cn.othersSeen', { list: esc(r.others.map((o) => o.name).join(', ')) })}</span></p>` : ''}
    <div class="cx-diag-foot">${r.fixable ? `<button class="btn" id="dg-fix">${icon('wrench')}<span>${t('cn.diagFix')}</span></button>` : ''}<button class="btn" id="dg-run">${icon('refresh')}<span>${t('cn.diagRun')}</span></button></div>`;
  $('#dg-run', box).onclick = () => { box.innerHTML = '<div class="skel" style="min-height:260px"></div>'; loadDiag(); };
  const fix = $('#dg-fix', box);
  if (fix) fix.onclick = async () => {
    fix.disabled = true;
    try {
      for (const x of r.checks.filter((c) => c.fix)) await api('/claude/' + x.fix, { method: 'POST' });
      toast(t('toast.saved'));
    } catch (e) { toast(e.message, true); }
    loadDiag(); loadClaudeApps(); refreshMcp();
  };
}

// Claude Desktop / Claude Code détectés sur ce PC.
async function loadClaudeApps() {
  const box = $('#claude-apps');
  if (!box) return;
  let st;
  try { st = await api('/claude'); } catch (e) { box.innerHTML = uiEmpty({ ico: 'alert', title: t('cx.appsErr'), text: esc(e.message) }); return; }
  const d = st.desktop;
  const c = st.code;
  // « Ajouté » = la config contient Rovex ; « Actif » = Claude a vraiment lancé Rovex (poignée de main MCP).
  const seen = (cl) => (cl ? ' · ' + t('cl.lastSeen', { when: ago(cl.lastSeen) }) : '');
  const dOn = d.linked && d.client && d.client.alive;
  const cOn = c.linked && c.client && c.client.alive;
  const dChip = !d.installed ? uiChip(t('cl.notFound'), 'muted') : d.outdated ? uiChip(t('cl.broken'), 'warn') : dOn ? uiChip(t('cl.active') + seen(d.client), 'ok') : d.linked ? uiChip(t('cl.added'), 'warn') : uiChip(t('cl.notLinked'), 'muted');
  const cChip = !c.installed ? uiChip(t('cl.notFound'), 'muted') : c.outdated ? uiChip(t('cl.broken'), 'warn') : cOn ? uiChip(t('cl.active') + seen(c.client), 'ok') : c.linked ? uiChip(t('cl.addedCode'), 'warn') : uiChip(t('cl.notLinked'), 'muted');
  box.innerHTML = `
    <div class="panel cx-app ${dOn ? 'on' : ''}" data-spot>
      <div class="cx-app-top"><span class="cx-app-ico">${icon('monitor')}</span><div><h3>Claude Desktop</h3>${dChip}</div></div>
      <p>${!d.installed ? t('cl.desktopMissing') : d.outdated ? t('cl.brokenText') : dOn ? t('cl.activeText') : d.linked ? t('cl.restart') : t('cl.desktopFound')}</p>
      ${d.linked && !dOn ? `<p class="cx-hint">${icon('info')}<span>${t('cl.logs')}</span></p>` : ''}
      <div class="cx-app-act">${d.installed ? (d.linked ? `<button class="btn" id="cl-unlink">${t('cl.unlink')}</button>` : `<button class="btn primary" id="cl-link">${icon('connect')}<span>${t('cl.link')}</span></button>`) : `<a class="btn primary" href="https://claude.ai/download" target="_blank">${icon('download')}<span>${t('cl.download')}</span></a>`}
        ${d.linked && (!dOn || d.outdated) ? `<button class="btn ${d.outdated ? 'primary' : ''}" id="cl-repair">${icon('wrench')}<span>${t('cl.repair')}</span></button><button class="btn" id="cl-recheck">${icon('refresh')}<span>${t('cl.recheck')}</span></button>` : ''}</div>
    </div>
    <div class="panel cx-app ${cOn ? 'on' : ''}" data-spot>
      <div class="cx-app-top"><span class="cx-app-ico">${icon('terminal')}</span><div><h3>Claude Code${c.version ? ` <small class="mono">${esc(String(c.version).split(' ')[0])}</small>` : ''}</h3>${cChip}</div></div>
      <p>${!c.installed ? t('cl.codeMissing') : c.outdated ? t('cl.codeBroken') : c.linked ? t('cl.codeOk') : t('cl.codeFound')}</p>
      <div class="cx-app-act">${c.installed && (!c.linked || c.outdated) ? `<button class="btn primary" id="cl-code">${icon(c.outdated ? 'wrench' : 'connect')}<span>${c.outdated ? t('cl.repair') : t('cl.link')}</span></button>` : ''}
        <button class="btn ${c.installed ? '' : 'primary'}" id="cl-guide">${icon('learn')}<span>${t('cg.open')}</span></button>
        ${c.linked && !c.outdated ? `<button class="btn" id="cl-code-off">${t('cl.unlink')}</button>` : ''}
        ${!cOn ? `<button class="btn" id="cl-recheck2">${icon('refresh')}<span>${t('cl.recheck')}</span></button>` : ''}</div>
    </div>
    ${cxCodexCard(st.codex)}`;
  stagger(box); box.classList.add('stagger');
  const act = (id, fn) => { const b = $('#' + id); if (b) b.onclick = async () => { b.disabled = true; try { await fn(); toast(t('toast.saved')); } catch (e) { toast(e.message, true); } loadClaudeApps(); refreshMcp(); }; };
  act('cl-link', () => api('/claude/desktop', { method: 'POST' }));
  act('cl-unlink', () => api('/claude/desktop', { method: 'DELETE' }));
  act('cl-repair', () => api('/claude/desktop', { method: 'POST' }));
  act('cl-code', () => api('/claude/code', { method: 'POST' }));
  act('cl-code-off', () => api('/claude/code', { method: 'DELETE' }));
  act('cl-codex', () => api('/claude/codex', { method: 'POST' }));
  act('cl-codex-off', () => api('/claude/codex', { method: 'DELETE' }));
  if ($('#cl-codex-copy')) $('#cl-codex-copy').onclick = async () => { await copyText(st.codex.block); toast(t('cx.codexCopied')); };
  for (const id of ['cl-recheck', 'cl-recheck2']) if ($('#' + id)) $('#' + id).onclick = () => { loadClaudeApps(); refreshMcp(); };
  if ($('#cl-guide')) $('#cl-guide').onclick = () => codeGuide(c);
}

// Guide pas à pas : installer Claude Code sur Windows, le brancher à Rovex, vérifier, s'en servir.
function codeGuide(c) {
  const box = (code) => `<div class="codebox"><code>${esc(code)}</code><button class="btn small" data-copy="${esc(code)}">${t('copy')}</button></div>`;
  const step = (n, title, body) => `<div class="cg-step"><span class="num">${n}</span><div><h3>${title}</h3>${body}</div></div>`;
  openModal(`<div class="cg">
    <h2 class="cx-modal-title"><span class="cx-tile">${icon('terminal')}</span>${t('cg.title')}</h2>
    <p class="sub">${t('cg.intro')}</p>
    ${step(1, t('cg.s1'), `<p>${t('cg.s1t')}</p>`)}
    ${step(2, t('cg.s2'), `<p>${t('cg.s2t')}</p>${box('irm https://claude.ai/install.ps1 | iex')}
      <p class="sub">${t('cg.s2cmd')}</p>${box('curl -fsSL https://claude.ai/install.cmd -o install.cmd && install.cmd && del install.cmd')}
      <p>${t('cg.s2check')}</p>${box('claude --version')}<p class="sub">${t('cg.s2alt')}</p>`)}
    ${step(3, t('cg.s3'), `<p>${t('cg.s3t')}</p>${box('claude')}`)}
    ${step(4, t('cg.s4'), `<p>${t('cg.s4t')}</p>${c.installed ? `<button class="btn primary" id="cg-link">${c.linked && !c.outdated ? icon('check') + `<span>${t('cl.addedCode')}</span>` : t('cl.link')}</button>` : `<p class="sub">${t('cg.s4wait')}</p>`}`)}
    ${step(5, t('cg.s5'), `<p>${t('cg.s5t')}</p>${box('/mcp')}<p class="sub">${t('cg.s5cli')}</p>${box('claude mcp list')}`)}
    ${step(6, t('cg.s6'), `<p>${t('cg.s6t')}</p>${box(t('cg.s6ex'))}`)}
    <details class="cg-more"><summary>${t('cg.manual')}</summary><p>${t('cg.manualT')}</p>${box(c.command || '')}</details>
    <details class="cg-more"><summary>${t('cg.trouble')}</summary><ul>${['cg.t1', 'cg.t2', 'cg.t3', 'cg.t4'].map((k) => `<li>${t(k)}</li>`).join('')}</ul></details>
  </div>`);
  bindCopy($('#modal'));
  const b = $('#cg-link');
  if (b) b.onclick = async () => {
    b.disabled = true;
    try { await api('/claude/code', { method: 'POST' }); b.innerHTML = icon('check') + `<span>${t('cl.addedCode')}</span>`; toast(t('toast.saved')); loadClaudeApps(); }
    catch (e) { b.disabled = false; toast(e.message, true); }
  };
}

// ---------- Skills : ce que Claude apprend avant de travailler ----------
async function renderSkills() {
  const data = await api('/skills');
  const total = data.skills.length;
  const on = data.skills.filter((x) => x.enabled).length;
  const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
  view.innerHTML = `
    ${pageHead(t('navsec.claude'), t('sk.title'), t('cx.skSub'), `<button class="btn primary admin-only" id="sk-code">${icon(data.codeInstalled ? 'refresh' : 'download')}<span>${data.codeInstalled ? t('sk.codeUpdate') : t('sk.codeInstall')}</span></button>`)}
    <div class="cx-skbar">
      <div class="cx-how">${[['target', 'sk.f1'], ['download', 'sk.f2'], ['library', 'sk.f3'], ['sliders', 'sk.f4']].map(([ico, k], i) => `<div class="cx-how-step" style="--i:${i}"><span>${icon(ico)}</span><div><b>${t(k + 't')}</b><small>${t(k)}</small></div></div>`).join('')}</div>
    </div>
    <button type="button" class="cx-core" data-sk="core" data-spot>
      <span class="cx-core-ico">${icon('layers')}</span>
      <span class="cx-core-body"><span class="cx-core-top"><b>${t('sk.core')}</b><code>${esc(data.core.name)}</code>${uiChip(t('cx.coreTag'), 'accent')}${data.core.custom ? uiChip(t('sk.custom'), 'info') : ''}</span>
        <small>${t('sk.coreDesc')}</small></span>
      <span class="cx-core-side"><small>${t('cx.words', { n: num(words(data.core.instructions)) })}</small><span class="btn small">${icon('eye')}<span>${t('cx.seeText')}</span></span></span>
    </button>
    <div class="section-head cx-head2"><div><h2>${t('cx.skList')}</h2><p class="sub">${t('cx.skListT')}</p></div>
      <div class="row">${uiChip(`${on}/${total} ${t('cx.skActive')}`, on ? 'ok' : 'muted', 'check')}${isAdmin() ? uiChip(`${data.codeInstalled}/${total} ${t('cx.skInCode')}`, data.codeInstalled ? 'accent' : 'muted', 'terminal') : ''}</div></div>
    <div class="cx-sk-grid">${data.skills.map((x, i) => {
      const c = cat(x.id);
      return `<article class="cx-sk ${x.enabled ? '' : 'off'}" style="--c:${c.color};--i:${i}" data-sk="${x.id}" data-spot tabindex="0">
        <div class="cx-sk-top"><span class="cx-sk-ico">${icon(cxCatIco(x.id))}</span><div><h3>${esc(c.label)}</h3><code>${esc(x.name)}</code></div>
          ${x.enabled ? uiChip(t('cx.on'), 'ok') : uiChip(t('sk.disabled'), 'muted')}</div>
        <p class="cx-sk-learn"><span>${t('cx.learns')}</span>${esc(c.desc)}</p>
        <div class="cx-sk-stats">
          <span title="${t('cx.nEx', { n: x.totals.examples })}"><b>${icon('examples')}${num(x.totals.examples)}</b><small>${t('cx.ex', { n: x.totals.examples })}</small></span>
          <span title="${t('cx.nRes', { n: num(x.totals.resources) })}"><b>${icon('library')}${num(x.totals.resources)}</b><small>${t('cx.res', { n: x.totals.resources })}</small></span>
          <span title="${t('cx.nOs', { n: num(x.totals.opensource) })}"><b>${icon('opensource')}${num(x.totals.opensource)}</b><small>${t('cx.os')}</small></span>
        </div>
        <div class="cx-sk-foot"><small>${icon('changelog')}${t('cx.words', { n: num(words(x.instructions)) })}${x.custom ? ' · ' + t('sk.custom') : ''}</small><span class="btn small">${icon('eye')}<span>${t('cx.seeText')}</span></span></div>
      </article>`;
    }).join('')}</div>
    <div class="cx-grid2">
      <div class="panel cx-card" data-spot><div class="cx-card-head"><span class="cx-tile">${icon('monitor')}</span><div><h3>Claude Desktop</h3><p>${t('sk.desktop')}</p></div></div></div>
      <div class="panel cx-card" data-spot><div class="cx-card-head"><span class="cx-tile">${icon('terminal')}</span><div><h3>Claude Code</h3><p>${data.codeInstalled ? t('sk.code', { dir: `<code title="${esc(data.codeDir)}">${esc(cxShortPath(data.codeDir))}</code>` }) : t(isAdmin() ? 'sk.codeNone' : 'sk.codeMember')}</p></div></div></div>
    </div>`;
  $$('[data-sk]').forEach((b) => {
    b.onclick = () => openSkill(b.dataset.sk);
    b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSkill(b.dataset.sk); } };
  });
  const btn = $('#sk-code');
  if (btn) btn.onclick = async () => {
    btn.disabled = true;
    try { const r = await api('/skills/install-code', { method: 'POST' }); toast(t('sk.codeDone', { n: r.installed.length })); transition(renderSkills); }
    catch (e) { toast(e.message, true); btn.disabled = false; }
  };
}

async function openCore() {
  const sk = await api('/skills/core');
  openModal(`
    <div class="card-cat"><span class="dot" style="background:#a970ff"></span><span class="mono">${esc(sk.name)}</span></div>
    <h2 class="detail-title" style="margin-top:8px">${t('sk.core')}</h2>
    <p class="sub" style="margin-bottom:18px">${t('sk.coreDesc')}</p>
    <div class="field"><label>${t('sk.instr')}</label><textarea id="sk-instr" style="min-height:420px" spellcheck="false" ${isAdmin() ? '' : 'readonly'}>${esc(sk.instructions)}</textarea></div>
    <div class="row admin-only">
      <button class="btn primary" id="sk-save">${t('save')}</button>
      <button class="btn" id="sk-reset">${t('cn.default')}</button>
    </div>`);
  if (!isAdmin()) return;
  $('#sk-save').onclick = async () => { await api('/skills/core', { method: 'PUT', body: { instructions: $('#sk-instr').value } }); toast(t('toast.saved')); closeModal(); transition(renderSkills); };
  $('#sk-reset').onclick = () => {
    $('#sk-instr').value = sk.defaultInstructions;
    $('#sk-instr').animate([{ background: 'rgba(124,58,237,.25)' }, { background: 'transparent' }], { duration: 700 });
  };
}

async function openSkill(id) {
  if (id === 'core') return openCore();
  const sk = await api('/skills/' + id);
  const c = cat(id);
  const ctx = sk.context;
  const list = (items, fmt) => items.length ? `<ul class="sk-list">${items.map(fmt).join('')}</ul>` : `<p class="sub" style="font-size:13px">${t('sk.empty')}</p>`;
  openModal(`
    <div class="cx-modal-head"><span class="cx-sk-ico" style="--c:${c.color}">${icon(cxCatIco(id))}</span><div>
      <div class="card-cat"><span class="dot" style="background:${c.color}"></span>${esc(c.label)} · <span class="mono">${esc(sk.name)}</span></div>
      <h2 class="detail-title" style="margin-top:4px">${t('sk.skillOf', { cat: esc(c.label) })}</h2></div></div>
    <p class="sub" style="margin-bottom:6px">${esc(c.desc)}</p>
    <p class="sub" style="margin-bottom:18px">${t('sk.modalSub')}</p>
    <div class="row admin-only" style="margin-bottom:18px">
      <label class="switch"><input type="checkbox" id="sk-on" ${sk.enabled ? 'checked' : ''}><span></span></label><span>${t('sk.enabled')}</span>
    </div>
    <div class="field"><label>${t('sk.instr')}</label><textarea id="sk-instr" style="min-height:320px" spellcheck="false" ${isAdmin() ? '' : 'readonly'}>${esc(sk.instructions)}</textarea></div>
    <div class="field" ${id === 'audio' ? 'hidden' : ''}><label>${t('sk.art')}</label><textarea id="sk-art" style="min-height:80px" spellcheck="false" ${isAdmin() ? '' : 'readonly'}>${esc(sk.art || '')}</textarea></div>
    <div class="row admin-only" style="margin-bottom:22px">
      <button class="btn primary" id="sk-save">${t('save')}</button>
      <button class="btn" id="sk-reset">${t('cn.default')}</button>
      <a class="btn" href="/api/skills/${id}/zip" download>${icon('download')}<span>${t('sk.zip')}</span></a>
    </div>
    <p class="label">${t('sk.reads')}</p>
    <div class="two">
      <div><b class="cx-lbl">${icon('examples')}${t('sk.examples', { n: ctx.totals.examples })}</b>${list(ctx.examples, (e) => `<li>${esc(e.title)} <span class="mono">${esc(e.file)}</span></li>`)}</div>
      <div><b class="cx-lbl">${icon('opensource')}${t('sk.os', { n: num(ctx.totals.opensource) })}</b>${list(ctx.opensource, (r) => `<li>${esc(r.title)}${r.stars ? ` <span class="mono">★ ${r.stars}</span>` : ''}</li>`)}</div>
    </div>
    <b class="cx-lbl" style="margin-top:14px">${icon('library')}${t('sk.res', { n: num(ctx.totals.resources) })}</b>
    ${list(ctx.resources.slice(0, 12), (r) => `<li>${esc(r.title)} <span class="mono">${esc(typeLabel(r.type))}</span>${r.notes ? ` ${icon('edit')}` : ''}</li>`)}
    <p class="label">SKILL.md</p>
    <div class="code"><pre>${esc(sk.skillMd)}</pre></div>`);
  if (!isAdmin()) return;
  $('#sk-on').onchange = async (e) => { await api('/skills/' + id, { method: 'PUT', body: { enabled: e.target.checked } }); toast(t('toast.saved')); };
  $('#sk-save').onclick = async () => { await api('/skills/' + id, { method: 'PUT', body: { instructions: $('#sk-instr').value, art: $('#sk-art').value } }); toast(t('toast.saved')); closeModal(); transition(renderSkills); };
  $('#sk-reset').onclick = () => {
    $('#sk-instr').value = sk.defaultInstructions;
    $('#sk-art').value = sk.defaultArt || '';
    $('#sk-instr').animate([{ background: 'rgba(124,58,237,.25)' }, { background: 'transparent' }], { duration: 700 });
  };
}

// ---------- Prompts : modèles prêts (public/prompts.js + modèles perso) et Prompt Booster ----------
// prompts.js n'est pas chargé par index.html : on le charge une fois, à la première visite.
function cxLoadPrompts() {
  if (typeof PROMPT_TEMPLATES !== 'undefined') return Promise.resolve(true);
  if (cxLoadPrompts.p) return cxLoadPrompts.p;
  cxLoadPrompts.p = new Promise((ok) => {
    const s = document.createElement('script');
    s.src = 'prompts.js';
    s.onload = () => ok(true);
    s.onerror = () => { cxLoadPrompts.p = null; s.remove(); ok(false); };
    document.head.append(s);
  });
  return cxLoadPrompts.p;
}
const CX_KINDS = [['create', 'spark'], ['fix', 'wrench'], ['learn', 'learn'], ['find', 'search'], ['library', 'library'], ['custom', 'user']];
const CX_PICO = { system: 'layers', save: 'download', vfx: 'spark', anim: 'play', gui: 'grid', gfx: 'image', model: 'cube', map: 'pin', sound: 'mic', design: 'gamepad', plugin: 'wrench', fix: 'alert', review: 'admin', upgrade: 'trending', explain: 'learn', path: 'target', example: 'examples', best: 'search', opensource: 'opensource', explore: 'explore', import: 'link' };
let CX_PTAB = 'models';
const CX_PF = { kind: '', q: '' };

// Les modèles à afficher, dans la langue de l'interface.
function cxPromptList(custom) {
  const base = typeof PROMPT_TEMPLATES === 'undefined' ? [] : PROMPT_TEMPLATES.filter((p) => !p.admin || isAdmin()).map((p) => ({
    id: p.id, kind: p.kind, cat: p.cat, ico: CX_PICO[p.id] || cxCatIco(p.cat),
    title: p.title[LANG] || p.title.en, text: p.text[LANG] || p.text.en,
  }));
  const mine = (custom || []).map((p) => ({ id: 'c-' + p.id, raw: p.id, kind: 'custom', cat: p.cat || '', ico: 'user', title: p.title, text: p.text, custom: true }));
  return [...mine, ...base];
}
const cxSlotLabel = (s) => (typeof PROMPT_SLOTS !== 'undefined' && PROMPT_SLOTS[s] && (PROMPT_SLOTS[s][LANG] || PROMPT_SLOTS[s].en)) || s;
const cxSlots = (text) => [...new Set([...String(text).matchAll(/\[\[([^\]\n]{1,40})\]\]/g)].map((x) => x[1]))];
// Texte final : les trous non remplis restent visibles entre crochets, et Claude est invité à charger le bon skill.
const cxFill = (p, vals = {}) => (typeof fillPrompt === 'function' ? fillPrompt(p.text, vals, { lang: LANG, cat: p.cat, remind: !p.custom }) : p.text);
// Aperçu d'une carte : les trous en surbrillance.
const cxPreviewHtml = (text) => esc(text).replace(/\[\[([^\]\n]{1,40})\]\]/g, (_, s) => `<mark>${esc(cxSlotLabel(s))}</mark>`).replace(/\n/g, '<br>');
// Aperçu des cartes seulement : sans la formule d'ouverture commune (« En utilisant Rovex Hub, ») et sur une ligne.
const cxCardPreview = (text) => {
  const s = String(text || '').replace(/^\s*(En utilisant|Using|Usando( o)?) Rovex Hub,\s*/i, '').replace(/```[\w-]*\s*/g, '');
  return cxPreviewHtml(s.charAt(0).toUpperCase() + s.slice(1)).replace(/(<br>)+/g, ' ');
};

// Envoi au Chat Claude : on ouvre le chat et on pose le prompt dans la zone de saisie (l'utilisateur relit puis envoie).
function cxToChat(text) {
  location.hash = '#/chat';
  let n = 0;
  const fill = () => {
    const ta = $('#chat-text');
    if (!ta) { if (++n < 60) setTimeout(fill, 120); return; }
    ta.value = text;
    ta.dispatchEvent(new Event('input'));
    ta.focus();
    toast(t('cx.chatFilled'));
  };
  setTimeout(fill, 160);
}

function boostResult(b) {
  return `<div class="panel boost-out cx-boost-out" data-spot id="pb-result">
    <div class="section-head" style="margin-bottom:12px"><h3 style="margin:0" class="cx-lbl">${icon('rocket')}${t('pb.result')}</h3>
      <div class="row"><button class="btn primary" data-send="desktop">${icon('external')}<span>${t('pb.send')}</span></button><button class="btn" id="pb-copy">${t('pb.copy')}</button><button class="btn" id="pb-again">${icon('refresh')}<span>${t('pb.again')}</span></button></div></div>
    <p class="sub" style="font-size:13px;margin:0 0 10px">${t('pb.from')} « ${esc(b.input.length > 140 ? b.input.slice(0, 137) + '…' : b.input)} »</p>
    <textarea class="input boost-text" id="pb-out" spellcheck="false">${esc(b.output)}</textarea>
    <div class="row pb-send-row"><span class="sub" style="font-size:13px">${t('pb.sendOther')}</span><button class="btn small" id="pb-chat">${icon('chat')}<span>${t('cx.toChat')}</span></button><button class="btn small" data-send="code">${icon('terminal')}<span>Claude Code</span></button><button class="btn small" data-send="web">${icon('globe')}<span>claude.ai</span></button></div>
    <p class="sub" style="font-size:13px;margin:10px 0 0">${t('pb.paste')}</p>
  </div>`;
}

async function renderPrompts() {
  const [g, custom, loaded] = await Promise.all([api('/gen/boost'), api('/prompts').catch(() => []), cxLoadPrompts()]);
  CX_PTAB = cxWantTab(['models', 'boost'], CX_PTAB);
  const q = g.quota;
  const left = q && q.ok ? (q.unlimited ? t('st.unlimited') : t('st.left', { n: Math.max(0, q.limit - q.used), limit: q.limit })) : '';
  const all = cxPromptList(custom);
  const kinds = CX_KINDS.filter(([k]) => all.some((p) => p.kind === k));
  if (CX_PF.kind && !kinds.some(([k]) => k === CX_PF.kind)) CX_PF.kind = '';
  view.innerHTML = `
    ${pageHead(t('navsec.claude'), t('cx.pHead'), t('cx.pSub'), isAdmin() ? `<button class="btn" id="cx-pnew">${icon('plus')}<span>${t('cx.pNew')}</span></button>` : '')}
    <div class="cx-tabbar" id="cx-ptabs">${uiTabs([['models', t('cx.pModels'), 'prompts'], ['boost', t('cx.pBoost'), 'wand']], CX_PTAB, 'cx-tabs')}</div>
    <div class="cx-pane" data-pane="models">
      ${loaded && all.length ? `<div class="cx-ptools">
        <label class="cx-search">${icon('search')}<input id="cx-pq" type="search" placeholder="${t('cx.pSearch')}" value="${esc(CX_PF.q)}" autocomplete="off"></label>
        <div class="cx-chips" id="cx-pk"><button type="button" class="cx-pchip ${CX_PF.kind ? '' : 'on'}" data-k="">${t('cx.all')}<em>${all.length}</em></button>${kinds.map(([k, ico]) => `<button type="button" class="cx-pchip ${CX_PF.kind === k ? 'on' : ''}" data-k="${k}">${icon(ico)}${t('cx.k.' + k)}<em>${all.filter((p) => p.kind === k).length}</em></button>`).join('')}</div>
      </div>
      <div class="cx-pgrid" id="cx-pgrid"></div>` : uiEmpty({ ico: 'alert', title: t('cx.pLoadErr'), text: t('err.retry') })}
    </div>
    <div class="cx-pane" data-pane="boost" hidden>
      <div class="cx-how cx-how3">${[['edit', 'pb.f1'], ['studio', 'pb.f2'], ['rocket', 'pb.f3']].map(([ico, k], i) => `<div class="cx-how-step" style="--i:${i}"><span>${icon(ico)}</span><div><b>${t(k + 't')}</b><small>${t(k)}</small></div></div>`).join('')}</div>
      <div class="panel cx-card" data-spot>
        <div class="cx-card-head"><span class="cx-tile">${icon('wand')}</span><div><h3>${t('pb.boxTitle')}</h3></div>
          <div class="row">${g.available ? `${uiChip(t('st.ready'), 'ok')}${left ? uiChip(esc(left), 'info') : ''}` : uiChip(t('st.off'), 'muted')}</div></div>
        ${g.available ? `<form id="pb-form">
          <textarea class="input boost-in" id="pb-in" required placeholder="${t('pb.ph')}"></textarea>
          ${dirBar()}
          <div class="row" style="margin-top:12px">
            <select class="select" id="pb-cat" style="padding:11px 14px"><option value="">${t('pb.autoCat')}</option>${catOptions('')}</select>
            <button class="btn primary" id="pb-go">${icon('wand')}<span>${t('pb.go')}</span></button>
            <span class="sub" style="font-size:13px">${t('pb.hint')}</span>
          </div>
        </form>` : `<p>${t(isAdmin() ? 'pb.setup' : 'st.soon')}</p>`}
      </div>
      <div id="pb-slot">${BOOST ? boostResult(BOOST) : ''}</div>
      ${isAdmin() && g.available ? `<div class="panel cx-card" data-spot><div class="cx-card-head"><span class="cx-tile">${icon('admin')}</span><div><h3>${t('pb.limTitle')}</h3><p>${t('pb.limText')}</p></div></div>
        <div class="row"><label class="lim">${t('pb.limLbl')} <input class="input" id="pb-lim" type="number" min="0" max="1000" value="${q && q.limit != null ? q.limit : 50}"></label>
        <button class="btn primary" id="pb-lim-save">${t('save')}</button></div></div>` : ''}
      ${g.history.length ? `<div class="section-head"><h2>${t('pb.history')}</h2></div>
        <div class="boost-list">${g.history.map((h, i) => `<button class="boost-item" data-boost="${i}" style="--i:${i}"><b>${esc(h.input)}</b><small>${h.category ? esc(cat(h.category).label) + ' · ' : ''}${ago(h.at)}</small></button>`).join('')}</div>` : ''}
    </div>`;
  stagger($('.boost-list') || view);
  cxTabs($('#cx-ptabs'), 'prompts', CX_PTAB, (id) => { CX_PTAB = id; });

  // Modèles : filtre par type + recherche, puis cartes.
  const byId = (id) => all.find((p) => p.id === id);
  const drawGrid = () => {
    const gridEl = $('#cx-pgrid');
    if (!gridEl) return;
    const qq = CX_PF.q.trim().toLowerCase();
    const list = all.filter((p) => (!CX_PF.kind || p.kind === CX_PF.kind) && (!qq || (p.title + ' ' + p.text + ' ' + (p.cat ? cat(p.cat).label : '')).toLowerCase().includes(qq)));
    gridEl.innerHTML = list.length ? list.map((p, i) => {
      const c = p.cat ? cat(p.cat) : null;
      return `<article class="cx-pr" data-pid="${esc(p.id)}" style="--i:${Math.min(i, 14)};--c:${c ? c.color : '#A78BFA'}" tabindex="0">
        <div class="cx-pr-top"><span class="cx-pr-ico">${icon(p.ico)}</span><div><h3>${esc(p.title)}</h3><small>${t('cx.k.' + p.kind)}${c ? ' · ' + esc(c.label) : ''}</small></div>
          ${p.custom && isAdmin() ? `<button type="button" class="cx-mini cx-pdel" data-pdel="${esc(p.raw)}" title="${t('delete')}">${icon('trash')}</button>` : ''}</div>
        <p class="cx-pr-text">${cxCardPreview(p.text)}</p>
        <div class="cx-pr-foot">
          <button type="button" class="btn small cx-soft" data-pfill="${esc(p.id)}">${icon('edit')}<span>${t('cx.fill')}</span></button>
          <button type="button" class="cx-mini" data-pcopy="${esc(p.id)}" title="${esc(t('copy'))}" aria-label="${esc(t('copy'))}">${icon('copy')}</button>
          <button type="button" class="cx-mini" data-pchat="${esc(p.id)}" title="${esc(t('cx.toChat'))}" aria-label="${esc(t('cx.toChat'))}">${icon('chat')}</button>
        </div>
      </article>`;
    }).join('') : uiEmpty({ ico: 'search', title: t('cx.pNone'), text: t('cx.pNoneT') });
    gridEl.classList.remove('cx-in'); void gridEl.offsetWidth; gridEl.classList.add('cx-in');
    $$('.cx-pr', gridEl).forEach((card) => {
      const p = byId(card.dataset.pid);
      card.onclick = (e) => { if (!e.target.closest('button')) cxPromptModal(p); };
      card.onkeydown = (e) => { if (e.key === 'Enter' && e.target === card) cxPromptModal(p); };
    });
    $$('[data-pfill]', gridEl).forEach((b) => b.onclick = () => cxPromptModal(byId(b.dataset.pfill)));
    $$('[data-pcopy]', gridEl).forEach((b) => b.onclick = async () => {
      if (!(await copyText(cxFill(byId(b.dataset.pcopy))))) return toast(t('toast.copyFail'), true);
      const old = b.innerHTML;
      b.innerHTML = icon('check');
      toast(t('copied'));
      setTimeout(() => (b.innerHTML = old), 1400);
    });
    $$('[data-pchat]', gridEl).forEach((b) => b.onclick = () => cxToChat(cxFill(byId(b.dataset.pchat))));
    $$('[data-pdel]', gridEl).forEach((b) => b.onclick = async () => {
      if (!confirm(t('cx.pDelAsk'))) return;
      try { await api('/prompts/' + b.dataset.pdel, { method: 'DELETE' }); toast(t('toast.saved')); transition(renderPrompts); } catch (e) { toast(e.message, true); }
    });
  };
  const pq = $('#cx-pq');
  if (pq) {
    let timer;
    pq.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { CX_PF.q = pq.value; drawGrid(); }, 140); };
    $$('#cx-pk [data-k]').forEach((b) => b.onclick = () => {
      CX_PF.kind = b.dataset.k;
      $$('#cx-pk [data-k]').forEach((x) => x.classList.toggle('on', x === b));
      drawGrid();
    });
    drawGrid();
  }
  const pnew = $('#cx-pnew');
  if (pnew) pnew.onclick = cxPromptNew;

  // Prompt Booster (inchangé côté logique).
  const bindResult = () => {
    const c = $('#pb-copy');
    if (!c) return;
    c.onclick = async () => {
      const ok = await copyText($('#pb-out').value);
      if (!ok) return toast(t('toast.copyFail'), true);
      c.innerHTML = icon('check') + `<span>${t('copied')}</span>`;
      setTimeout(() => (c.textContent = t('pb.copy')), 1600);
      toast(t('pb.copied'));
    };
    // Envoi à Claude : le prompt est copié, puis Claude s'ouvre avec une nouvelle conversation pré-remplie.
    $$('[data-send]').forEach((b) => b.onclick = async () => {
      const text = $('#pb-out').value;
      await copyText(text);
      try {
        const r = await api('/claude/send', { method: 'POST', body: { text, target: b.dataset.send } });
        if (!r.opened) window.location.href = r.link;
        toast(t(r.plain ? 'pb.sentPaste' : r.truncated ? 'pb.sentLong' : 'pb.sent'));
      } catch (err) { toast(err.message, true); }
    });
    const ch = $('#pb-chat');
    if (ch) ch.onclick = () => cxToChat($('#pb-out').value);
    $('#pb-again').onclick = () => {
      $('#pb-in').value = BOOST.input;
      $('#pb-cat').value = BOOST.category || '';
      $('#pb-form').requestSubmit();
    };
  };
  const show = (b) => {
    BOOST = b;
    $('#pb-slot').innerHTML = boostResult(b);
    bindResult();
    $('#pb-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  bindResult();
  if ($('#pb-in')) bindDirBar($('#pb-form'), $('#pb-in'));
  const form = $('#pb-form');
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#pb-go');
    const input = $('#pb-in').value.trim();
    if (!input) return;
    btn.disabled = true;
    btn.innerHTML = `<i class="spinner"></i><span>${t('pb.working')}</span>`;
    try {
      const out = await api('/gen/enhance', { method: 'POST', body: { text: input, category: $('#pb-cat').value || undefined } });
      BOOST = { input, output: out.text, category: $('#pb-cat').value };
      transition(renderPrompts);
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false;
      btn.innerHTML = `${icon('wand')}<span>${t('pb.go')}</span>`;
    }
  };
  $$('[data-boost]').forEach((b) => b.onclick = () => show(g.history[Number(b.dataset.boost)]));
  const ls = $('#pb-lim-save');
  if (ls) ls.onclick = async () => {
    try { await api('/gen/limits', { method: 'PUT', body: { texts: $('#pb-lim').value } }); toast(t('toast.saved')); }
    catch (e) { toast(e.message, true); }
  };
}

// Aperçu d'un modèle : on remplit les trous, l'aperçu suit, puis copier / envoyer au chat / ouvrir dans Claude Desktop.
function cxPromptModal(p) {
  if (!p) return;
  const slots = cxSlots(p.text);
  const c = p.cat ? cat(p.cat) : null;
  openModal(`<div class="cx-pm" style="--c:${c ? c.color : '#A78BFA'}">
    <div class="cx-modal-head"><span class="cx-pr-ico">${icon(p.ico)}</span><div><small>${t('cx.k.' + p.kind)}${c ? ' · ' + esc(c.label) : ''}</small><h2>${esc(p.title)}</h2></div></div>
    <p class="sub">${t('cx.pmSub')}</p>
    <div class="cx-pm-grid">
      <div class="cx-pm-fields"><p class="label">${t('cx.slots')}</p>${slots.length ? slots.map((s) => `<div class="field"><label>${esc(cxSlotLabel(s))}</label>${['code', 'problem', 'details'].includes(s) ? `<textarea class="input" data-slot="${esc(s)}" rows="3"></textarea>` : `<input class="input" data-slot="${esc(s)}" autocomplete="off">`}</div>`).join('') : `<p class="sub">${t('cx.noSlots')}</p>`}</div>
      <div class="cx-pm-prev"><p class="label">${t('cx.preview')}</p><pre id="cx-pm-out"></pre></div>
    </div>
    <div class="row cx-pm-act"><button class="btn primary" id="cx-pm-chat">${icon('chat')}<span>${t('cx.toChat')}</span></button><button class="btn" id="cx-pm-copy">${icon('copy')}<span>${t('copy')}</span></button><button class="btn" id="cx-pm-desk">${icon('external')}<span>${t('cx.toDesktop')}</span></button></div>
  </div>`);
  const vals = () => Object.fromEntries($$('#modal [data-slot]').map((i) => [i.dataset.slot, i.value]));
  const draw = () => { $('#cx-pm-out').textContent = cxFill(p, vals()); };
  $$('#modal [data-slot]').forEach((i) => i.oninput = draw);
  draw();
  const first = $('#modal [data-slot]');
  if (first) setTimeout(() => first.focus(), 60);
  $('#cx-pm-copy').onclick = async (e) => {
    const b = e.currentTarget;
    if (!(await copyText(cxFill(p, vals())))) return toast(t('toast.copyFail'), true);
    b.innerHTML = `${icon('check')}<span>${t('copied')}</span>`;
    toast(t('pb.copied'));
  };
  $('#cx-pm-chat').onclick = async () => { const text = cxFill(p, vals()); await closeModal(); cxToChat(text); };
  $('#cx-pm-desk').onclick = async () => {
    const text = cxFill(p, vals());
    await copyText(text);
    try {
      const r = await api('/claude/send', { method: 'POST', body: { text, target: 'desktop' } });
      if (!r.opened) window.location.href = r.link;
      toast(t(r.plain ? 'pb.sentPaste' : r.truncated ? 'pb.sentLong' : 'pb.sent'));
    } catch (err) { toast(err.message, true); }
  };
}

// Nouveau modèle perso (admin) : partagé avec les membres comme les autres modèles.
function cxPromptNew() {
  openModal(`<div class="cx-pm">
    <div class="cx-modal-head"><span class="cx-pr-ico">${icon('plus')}</span><div><h2>${t('cx.pNew')}</h2></div></div>
    <form id="cx-pn">
      <div class="field"><label>${t('cx.pTitle')}</label><input class="input" id="cx-pn-title" maxlength="120" required></div>
      <div class="field"><label>${t('cx.pText')}</label><textarea class="input" id="cx-pn-text" rows="8" maxlength="8000" required placeholder="${t('cx.pTextPh')}"></textarea></div>
      <div class="field"><label>${t('cx.pCat')}</label><select class="select" id="cx-pn-cat"><option value="">—</option>${catOptions('')}</select></div>
      <div class="row"><button class="btn primary">${t('save')}</button></div>
    </form></div>`);
  $('#cx-pn').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/prompts', { method: 'POST', body: { title: $('#cx-pn-title').value, text: $('#cx-pn-text').value, cat: $('#cx-pn-cat').value } });
      toast(t('toast.saved'));
      await closeModal();
      CX_PF.kind = 'custom';
      transition(renderPrompts);
    } catch (err) { toast(err.message, true); }
  };
}

// ---------- Niveau de Claude ----------
async function renderLevel() {
  const lv = await api('/level');
  const cats = [...lv.categories].sort((a, b) => b.mastery - a.mastery);
  const done = lv.badges.filter((b) => b.done).length;
  view.innerHTML = `
    ${pageHead(t('navsec.claude'), t('lv.title'), t('lv.sub'))}
    <section class="cx-lv-hero" data-spot>
      <div class="cx-lv-ring">${ring(lv.progress, `<small>${t('lv.level')}</small><b>${lv.level}</b><span>${t('cx.toNext', { n: lv.progress, level: lv.level + 1 })}</span>`)}</div>
      <div class="cx-lv-main">
        ${uiChip(t('lv.understanding', { n: lv.overall }), 'accent', 'spark')}
        <h2>${t('lvt.' + lv.title)}</h2>
        <p>${t('lv.desc', { strong: esc(cat(lv.strongest).label), weak: esc(cat(lv.weakest).label) })}</p>
        <div class="cx-xp"><div class="cx-xp-bar"><i data-w="${lv.progress}"></i></div>
          <div class="cx-xp-meta"><span><b data-count="${lv.xp}">0</b> XP</span><span>${t('lv.next', { n: num(lv.levelNext - lv.xp), level: lv.level + 1 })}</span></div></div>
        <p class="cx-lv-note">${icon('info')}<span>${t('lv.note')}</span></p>
      </div>
    </section>
    <div class="cx-lv-stats">${[['chat', lv.totals.calls, 'lv.calls'], ['examples', lv.totals.examplesUsed, 'lv.examplesUsed'], ['check', lv.totals.validated, 'stat.examples'], ['library', lv.totals.resources, 'stat.resources'], ['target', lv.overall, 'lv.overall']].map(([ico, n, k], i) => `
      <div class="cx-stat" style="--i:${i}"><span class="cx-tile">${icon(ico)}</span><div><b>${k === 'lv.overall' ? `<span data-count="${n}">0</span>\u202f%` : `<span data-count="${n}">0</span>`}</b><small>${t(k)}</small></div></div>`).join('')}</div>
    <div class="panel cx-card" data-spot>
      <div class="cx-card-head"><span class="cx-tile">${icon('level')}</span><div><h3>${t('lv.mastery')}</h3><p>${t('lv.masteryT')}</p></div></div>
      <div class="cx-mastery">${cats.map((c, i) => { const k = cat(c.id); return `
        <div class="cx-mrow" style="--c:${k.color};--i:${i}"><span class="cx-mico">${icon(cxCatIco(c.id))}</span>
          <div class="cx-mbody"><div class="cx-mtop"><b>${esc(k.label)}</b><span>${c.mastery}\u202f%</span></div>
            <div class="cx-mbar"><i data-w="${c.mastery}"></i></div>
            <small>${[t('lv.nEx', { n: c.examples }), t('lv.nRes', { n: c.resources, num: num(c.resources) }), t('lv.nUse', { n: c.uses })].join(' · ')}</small></div></div>`; }).join('')}</div>
    </div>
    <div class="cx-lv-grid">
      <div class="panel cx-card" data-spot><div class="cx-card-head"><span class="cx-tile">${icon('trending')}</span><div><h3>${t('lv.chart')}</h3></div></div>${cxXpChart(lv.history)}</div>
      <div class="panel cx-card" data-spot><div class="cx-card-head"><span class="cx-tile">${icon('rocket')}</span><div><h3>${t('lv.tips')}</h3></div></div>
        <div class="cx-tips">${(isAdmin() ? lv.tips : lv.tips.filter((x) => x.k === 'useMore').concat(lv.tips.some((x) => x.k !== 'useMore') ? [{ k: 'askAdmin', p: (lv.tips.find((x) => x.p) || {}).p }] : [])).map((x) => {
          const label = t('tip.' + x.k, { cat: x.p ? esc(cat(x.p.cat).label) : '' });
          const href = x.k === 'addExamples' ? '#/examples' : x.k === 'explore' ? '#/explore' : '#/connect';
          return isAdmin() ? `<a class="cx-tip" href="${href}">${icon('spark')}<span>${label}</span>${icon('chevron-right')}</a>` : `<div class="cx-tip">${icon('spark')}<span>${label}</span></div>`;
        }).join('') || `<div class="cx-tip">${icon('favorites')}<span>${t('tip.none')}</span></div>`}</div></div>
    </div>
    <div class="panel cx-card" data-spot>
      <div class="cx-card-head"><span class="cx-tile">${icon('favorites')}</span><div><h3>${t('lv.badges')}</h3><p>${t('cx.badgesT')}</p></div>${uiChip(t('lv.badgesT', { n: done, total: lv.badges.length }), done ? 'accent' : 'muted')}</div>
      <div class="cx-badges">${lv.badges.map((b, i) => `<div class="cx-badge ${b.done ? 'done' : ''}" style="--i:${i}" title="${b.done ? t('cx.badgeDone') : t('cx.badgeLocked')}">
        <span class="cx-badge-ico">${icon(BADGE_ICONS[b.id] || 'favorites')}${b.done ? '' : `<i>${icon('lock')}</i>`}</span>
        <b>${t('bdg.' + b.id)}</b><small>${t('bdgd.' + b.id)}</small></div>`).join('')}</div>
    </div>`;
  animateBars(view);
  checkLevelUp(lv);
}

// Courbe d'XP du Niveau : échelle resserrée entre le min et le max, gain en légende, valeurs aux extrémités.
function cxXpChart(history) {
  if (!history || history.length < 2) return `<p class="sub" style="font-size:13.5px">${t('lv.chartEmpty')}</p>`;
  const first = history[0], end = history[history.length - 1];
  const gain = end.xp - first.xp;
  const days = Math.max(1, Math.round((Date.parse(end.d) - Date.parse(first.d)) / 864e5) || history.length - 1);
  if (gain <= 0) return `<p class="sub" style="font-size:13.5px">${t('lv.chartFlat', { n: days })}</p>`;
  const W = 700, H = 170, P = 14;
  const xs = history.map((h) => h.xp);
  const lo = Math.min(...xs), hi = Math.max(...xs);
  const pts = history.map((h, i) => [P + (i * (W - 2 * P)) / (history.length - 1), H - P - ((h.xp - lo) / (hi - lo || 1)) * (H - 2 * P)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const last = pts[pts.length - 1];
  return `<p class="cx-xp-gain"><b>${t('lv.chartGain', { n: num(gain), d: days })}</b></p>
    <svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <defs><linearGradient id="cxchartgrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(167,139,250,.12)"/><stop offset="1" stop-color="rgba(167,139,250,0)"/></linearGradient></defs>
    <path class="area" style="fill:url(#cxchartgrad)" d="${line} L ${last[0]} ${H} L ${pts[0][0]} ${H} Z"/><path class="line" d="${line}"/>
    <circle class="dot" cx="${last[0]}" cy="${last[1]}" r="6"/></svg>
    <div class="xpmeta"><span>${date(first.d)} · <b>${num(first.xp)} XP</b></span><span>${date(end.d)} · <b>${num(end.xp)} XP</b></span></div>`;
}

// ---------- Chat Claude : la hauteur suit la vraie place sous la barre du haut (une ou deux lignes) ----------
function cxFitChat() {
  const c = $('#chat');
  if (!c) return;
  let top = 0;
  for (let el = c; el; el = el.offsetParent) top += el.offsetTop;
  c.style.setProperty('--chat-top', Math.max(56, Math.min(top, innerHeight - 380)) + 'px');
}
window.addEventListener('resize', () => cxFitChat());

// Carte Codex (OpenAI) : Rovex s'ajoute dans ~/.codex/config.toml comme serveur MCP, comme pour Claude Code.
function cxCodexCard(x) {
  if (!x) return '';
  const on = x.linked && x.client && x.client.alive;
  const chip = !x.installed ? uiChip(t('cl.notFound'), 'muted') : x.outdated ? uiChip(t('cl.broken'), 'warn') : on ? uiChip(t('cl.active') + ' · ' + t('cl.lastSeen', { when: ago(x.client.lastSeen) }), 'ok') : x.linked ? uiChip(t('cx.codexAdded'), 'warn') : uiChip(t('cl.notLinked'), 'muted');
  const text = !x.installed ? t('cx.codexMissing') : x.outdated ? t('cx.codexBroken') : on ? t('cx.codexActive') : x.linked ? t('cx.codexRestart') : t('cx.codexFound');
  return `<div class="panel cx-app ${on ? 'on' : ''}" data-spot>
      <div class="cx-app-top"><span class="cx-app-ico">${icon('terminal')}</span><div><h3>Codex${x.version ? ` <small class="mono">${esc(String(x.version).replace(/^codex(-cli)?\s*/i, ''))}</small>` : ''}</h3>${chip}</div></div>
      <p>${text}</p>
      <div class="cx-app-act">${x.installed && (!x.linked || x.outdated) ? `<button class="btn primary" id="cl-codex">${icon(x.outdated ? 'wrench' : 'connect')}<span>${x.outdated ? t('cl.repair') : t('cl.link')}</span></button>` : ''}
        ${x.linked && !x.outdated ? `<button class="btn" id="cl-codex-off">${t('cl.unlink')}</button>` : ''}
        <button class="btn" id="cl-codex-copy">${icon('copy')}<span>${t('cx.codexCopy')}</span></button></div>
    </div>`;
}
