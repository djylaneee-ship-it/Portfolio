// Refonte 2.43 : page Blender (add-on « Claude Blender MCP », guide d'installation, outils par familles, Meshy AI).
// Chargé après app.js : renderBlender() est appelée par route(). Noms préfixés bx pour ne gêner personne.

// État de la connexion → ton de la pastille et icône.
const BX_LOOK = {
  ready: ['ok', 'check'], old: ['warn', 'alert'], off: ['muted', 'pause'], stopped: ['warn', 'pause'],
  closed: ['err', 'x'], busy: ['warn', 'clock'], dropped: ['err', 'alert'], protocol: ['err', 'alert'], error: ['err', 'alert'],
};
const BX_FAMILY = {
  model: { ico: 'cube', ideas: ['bl.idea1', 'bl.idea5'] },
  material: { ico: 'palette', ideas: ['bl.ideaMat'] },
  anim: { ico: 'film', ideas: ['bl.idea2', 'bl.idea3'] },
  export: { ico: 'robloxstudio', ideas: ['bl.idea4', 'bl.ideaExport'] },
};
let bxTimer = null;
let bxBusy = false;
let bxGuideOpen = null; // null = automatique (ouvert tant que Blender n'est pas connecté)
let bxSig = ''; // dernier état dessiné : on ne redessine (et ne réanime) que si quelque chose a changé
let bxLast = ''; // dernier état affiché (ready, closed…) pour annoncer les changements
let bxGen = 0; // une seule boucle de rafraîchissement à la fois
let bxData = null; // dernier état reçu (rapport à copier)

// État affiché d'après la réponse de Blender : ready, old, closed, stopped, busy, dropped, protocol (error sinon).
function bxState(d) {
  if (d.connected) return d.addonOld ? 'old' : 'ready';
  return BX_LOOK[d.reach] ? d.reach : d.reach ? 'error' : 'closed';
}
const bxFile = (f) => (f ? String(f).split(/[\\/]/).pop() : '');
// Chemin technique raccourci (3 derniers dossiers), complet au survol et dans « Copier ».
function bxPathBox(full) {
  const parts = String(full || '').split(/[\\/]/).filter(Boolean);
  const short = parts.length > 3 ? '…/' + parts.slice(-3).join('/') : String(full || '');
  return `<div class="bx-pathbox"><code class="mono" title="${esc(full)}">${esc(short)}</code><button class="btn small" data-bxcopy="${esc(full)}">${icon('copy')}<span>${t('copy')}</span></button></div>`;
}

// Carte d'état : grand voyant, explication, faits (version, add-on, port, latence), interrupteur et dernière commande.
function bxHero(d) {
  const st = bxState(d);
  const [tone, ico] = BX_LOOK[st];
  const title = !d.enabled && st === 'ready' ? t('bl.st.readyOff') : t('bl.st.' + st);
  const why = !d.enabled && st === 'ready' ? t('bl.why.readyOff') : t('bl.why.' + st, { port: d.port, have: d.addon || '?', need: d.addonVersion });
  const facts = d.connected ? [
    uiChip(esc('Blender ' + (d.blender || '?')), 'muted', 'blender'),
    uiChip(esc(t('bl.fact.addon', { v: d.addon || '?' })), d.addonOld ? 'warn' : 'ok', d.addonOld ? 'alert' : 'check'),
    uiChip(esc(bxFile(d.file) || t('bl.noFile')), 'muted', 'folders'),
    d.latency !== null && d.latency !== undefined ? uiChip(esc(t('bl.ms', { n: d.latency })), 'muted', 'clock') : '',
  ] : [uiChip(esc(`127.0.0.1:${d.port}`), 'muted', 'connect'), uiChip(esc(t('bl.fact.need', { v: d.addonVersion })), 'muted', 'download')];
  const last = d.last;
  return `<section class="bx-hero bx-${st}" data-spot>
    <div class="bx-orb" aria-hidden="true"><span class="bx-ring"></span>${icon('blender')}<i class="bx-badge">${icon(ico)}</i></div>
    <div class="bx-hero-main">
      <div class="bx-hero-top">${uiChip(t('bl.chip.' + st), tone)}${d.enabled ? uiChip(t('bl.toolsOn', { n: d.tools }), 'accent', 'wrench') : uiChip(t('bl.toolsOffChip'), 'muted', 'pause')}</div>
      <h2 class="bx-hero-title">${esc(title)}</h2>
      <p class="bx-hero-why">${esc(why)}</p>
      <div class="bx-facts">${facts.join('')}</div>
    </div>
    <div class="bx-hero-side">
      <label class="bx-toggle"><span><b>${t('bl.toolsSwitch')}</b><small>${d.enabled ? t('bl.toolsOnText') : t('bl.toolsOff')}</small></span>
        <span class="switch"><input type="checkbox" id="bx-on" ${d.enabled ? 'checked' : ''}><span></span></span></label>
      <div class="bx-last">${icon(last ? (last.ok ? 'check' : 'x') : 'terminal')}<span><small>${t('bl.lastCmd')}</small>
        ${last ? `<b class="mono">${esc(last.command)}</b><em>${ago(last.at)} · ${t('bl.ms', { n: last.ms })}</em>` : `<em>${t('bl.noCmd')}</em>`}</span></div>
      ${['closed', 'stopped', 'protocol', 'dropped'].includes(st) ? `<div class="bx-scan"><button class="btn small" id="bx-scan">${icon('search')} ${t('bl.scan')}</button><div id="bx-scan-out"></div></div>` : ''}
    </div>
  </section>`;
}

// Diagnostic pas à pas (résultat du bouton « Tester la connexion »).
function bxChecks(d, anim) {
  const rows = (d.checks || []).map((c, i) => {
    const state = c.ok === true ? 'ok' : c.ok === false ? 'bad' : 'skip';
    const detail = c.id === 'port' ? `127.0.0.1:${c.port}`
      : c.id === 'reply' && c.ms !== null && c.ms !== undefined ? t('bl.ms', { n: c.ms })
        : c.id === 'version' && c.have ? t('bl.chkd.version', { have: c.have, need: c.need })
          : c.id === 'commands' && c.ok !== null ? (c.errors && c.errors.length ? t('bl.chkd.cmdErr', { list: c.errors.join(', ') }) : t('bl.chkd.cmds', { n: c.n }))
            : c.id === 'enabled' ? (c.ok ? t('bl.chkd.on') : t('bl.chkd.off'))
              : c.ok === null ? t('bl.chk.skip') : '';
    return `<li class="bx-check ${state}" style="--i:${i}"><span class="bx-check-ico">${icon(state === 'ok' ? 'check' : state === 'bad' ? 'x' : 'minus')}</span>
      <span><b>${t('bl.chk.' + c.id, { port: c.port })}</b>${detail ? `<small>${esc(detail)}</small>` : ''}</span></li>`;
  }).join('');
  return `<ol class="bx-checks ${anim ? 'anim' : ''}">${rows}</ol>`;
}

// Guide d'installation : 6 étapes, cochées toutes seules quand Blender répond.
function bxGuide(d) {
  const reach = d.connected && !d.addonOld;
  const steps = [
    ['download', 'bl.g1', 'bl.g1t', reach, `<button class="btn primary small" id="bx-addon">${icon('download')} ${t('bl.download')}</button>`],
    ['sliders', 'bl.g2', 'bl.g2t', reach, `<span class="bx-path">${['Edit', 'Preferences', 'Add-ons'].map((x) => `<kbd>${x}</kbd>`).join(icon('chevron-right'))}</span>`],
    ['upload', 'bl.g3', 'bl.g3t', reach, `<span class="bx-path"><kbd>${icon('chevron-down')}</kbd>${icon('chevron-right')}<kbd>Install from Disk…</kbd></span>`],
    ['target', 'bl.g4', 'bl.g4t', reach, `<span class="bx-path"><kbd>${icon('check')} Claude Blender MCP</kbd></span>`],
    ['play', 'bl.g5', 'bl.g5t', reach, `<span class="bx-path"><kbd>N</kbd>${icon('chevron-right')}<kbd>Claude</kbd>${icon('chevron-right')}<kbd>Start Server</kbd></span>`],
    ['connect', 'bl.g6', 'bl.g6t', d.enabled, ''],
  ];
  const done = steps.filter((s) => s[3]).length;
  const open = bxGuideOpen === null ? done < steps.length : bxGuideOpen;
  // Étape à faire maintenant, d'après la panne : add-on ancien → 1, serveur arrêté → 5, outils coupés → 6.
  const st = bxState(d);
  const now = st === 'old' ? 0 : st === 'stopped' ? 4 : reach && !d.enabled ? 5 : -1;
  return `<section class="bx-sec bx-guide ${open ? 'open' : ''}" id="bx-guide">
    <button class="bx-sec-head" id="bx-guide-toggle" aria-expanded="${open}">
      <span class="bx-sec-ico">${icon('download')}</span>
      <span class="bx-sec-text"><b>${t('bl.guide')}</b><small>${done === steps.length ? t('bl.guideDone') : done ? t('bl.guideSub', { n: done, total: steps.length }) : t('bl.guideSub0', { total: steps.length })}</small></span>
      <span class="bx-progress" style="--p:${Math.round((done / steps.length) * 100)}%"><i></i></span>
      ${icon('chevron-down', 'bx-caret')}
    </button>
    <div class="bx-sec-body"><div class="bx-sec-inner"><ol class="bx-steps">${steps.map(([ico, k, kt, ok, extra], i) => `
      <li class="bx-step ${ok ? 'done' : ''} ${i === now ? 'now' : ''}" style="--i:${i}">
        <span class="bx-step-ico">${icon(ok ? 'check' : ico)}<em>${i + 1}</em></span>
        <div class="bx-step-body"><b>${t(k)}${i === now ? ` <span class="bx-now">${t('bl.now')}</span>` : ''}</b><p>${t(kt)}</p>${extra ? `<div class="bx-step-extra">${extra}</div>` : ''}${i === 0 ? '<div id="bx-addon-out"></div>' : ''}</div>
      </li>`).join('')}</ol>
      <p class="bx-note">${icon('info')} ${st === 'old' ? esc(t('bl.old', { v: d.addon || '?', n: d.addonVersion })) : t('bl.guideNote')}</p></div></div>
  </section>`;
}

// Outils rangés par familles, avec un exemple à copier.
function bxFamilies(d) {
  const fams = d.families || [];
  return `<section class="bx-sec-plain">
    <div class="bx-h"><h3>${t('bl.fam')}</h3><p>${t('bl.famSub')}</p></div>
    <div class="bx-fams">${fams.map((f, i) => {
      const meta = BX_FAMILY[f.id] || { ico: 'wrench', ideas: [] };
      return `<article class="bx-fam" style="--i:${i}" data-spot>
        <div class="bx-fam-top"><span class="bx-fam-ico">${icon(meta.ico)}</span>${uiChip(t('bl.nTools', { n: f.tools.length }), 'muted')}</div>
        <b>${t('bl.fam.' + f.id)}</b><p>${t('bl.fam.' + f.id + 'T')}</p>
        <div class="bx-ideas">${meta.ideas.map((k) => `<button class="bx-idea" data-bxcopy="${esc(t(k))}" title="${esc(t('bl.copyIdea'))}">${icon('copy')}<span>${esc(t(k))}</span></button>`).join('')}</div>
        <details class="bx-tools"><summary>${t('bl.seeTools')}</summary><div>${f.tools.map((n) => `<code>${esc(n)}</code>`).join('')}</div></details>
      </article>`;
    }).join('')}</div>
  </section>`;
}

// Activité récente : les dernières commandes envoyées à Blender.
function bxHistory(d) {
  const hist = d.history || [];
  return hist.length ? `<ul class="bx-hist">${hist.map((h, i) => `<li class="${h.ok ? 'ok' : 'bad'}" style="--i:${i}">${icon(h.ok ? 'check' : 'x')}
        <span><b class="mono">${esc(h.command)}</b>${h.ok ? '' : `<small>${esc(h.error)}</small>`}</span><em>${ago(h.at)} · ${t('bl.ms', { n: h.ms })}</em></li>`).join('')}</ul>`
    : uiEmpty({ ico: 'terminal', title: t('bl.histEmpty'), text: t('bl.histEmptyT') });
}

// Réglages : port, dossier d'export, fichier de l'add-on, activité récente.
function bxSettings(d) {
  return `<div class="bx-grid2">
    <section class="bx-card" data-spot>
      <div class="bx-h"><h3>${icon('sliders')} ${t('bl.cfgTitle')}</h3><p>${t('bl.cfgText')}</p></div>
      <form class="bx-port" id="bx-cfg"><label class="field"><span>${t('bl.port')}</span>
        <input class="input mono" id="bx-port" inputmode="numeric" maxlength="5" value="${esc(d.port)}" aria-describedby="bx-port-help"></label>
        <button class="btn">${t('save')}</button></form>
      <small class="bx-help" id="bx-port-help">${t('bl.portHelp')}</small>
      <div class="bx-paths">
        <div><small>${t('bl.exports')}</small>${bxPathBox(d.exportDir)}</div>
        <div><small>${t('bl.addonFile')}</small>${bxPathBox(d.addonZip)}</div>
      </div>
    </section>
    <section class="bx-card" data-spot>
      <div class="bx-h"><h3>${icon('clock')} ${t('bl.history')}</h3><p>${t('bl.historySub')}</p></div>
      <div id="bx-hist-slot">${bxHistory(d)}</div>
    </section>
  </div>`;
}

// ---------- Meshy AI : clé de chaque membre (gardée sur son PC), crédits, dernières tâches ----------
const BX_MESHY_ERR = ['meshyKey', 'meshyCredits', 'meshyDown', 'meshyBusy'];
function bxMeshy(m) {
  const errKey = m.error ? (BX_MESHY_ERR.includes(m.errorKey) ? m.errorKey : 'meshyError') : '';
  const chip = !m.hasKey ? uiChip(t('my.noKey'), 'muted', 'key') : m.error ? uiChip(t('my.keyProblem'), 'err', 'alert') : uiChip(t('my.connected'), 'ok', 'check');
  const tasks = m.tasks || [];
  const kindLabel = (k) => (['text', 'image', 'remesh', 'refine'].includes(k) ? t('bl.myKind.' + k) : k || '');
  const stOf = (s) => (s === 'SUCCEEDED' ? ['ok', 'bl.mySt.done'] : ['FAILED', 'CANCELED', 'EXPIRED'].includes(s) ? ['err', 'bl.mySt.failed'] : ['info', 'bl.mySt.running']);
  const links = `<div class="bx-links">
      <a class="btn small" href="https://www.meshy.ai/settings/api" target="_blank" rel="noopener">${icon('key')} ${t('bl.myGetKey')}</a></div>`;
  return `<section class="bx-card bx-meshy" data-spot>
    <div class="bx-meshy-head">
      <span class="bx-fam-ico">${icon('wand')}</span>
      <div class="bx-h"><h3>Meshy AI ${chip}</h3><p>${t('my.text')}</p></div>
    </div>
    ${m.hasKey ? `<div class="bx-meshy-key">
        <div class="bx-stat"><small>${t('bl.myKey')}</small><code class="mono">${esc(m.keyHint)}</code></div>
        <div class="bx-stat"><small>${t('bl.myBalance')}</small><b>${m.balance !== undefined ? esc(num(m.balance)) : '—'}</b></div>
        <div class="bx-meshy-actions"><button class="btn small" id="my-check">${icon('refresh')} ${t('bl.myCheck')}</button><button class="btn small danger" id="my-del">${icon('trash')} ${t('my.remove')}</button></div>
      </div>
      ${errKey ? `<div class="bx-alert">${icon('alert')}<span><b>${t('bl.myErr.' + errKey)}</b><small>${t('bl.myErrDo.' + errKey)}</small></span></div>` : ''}`
      : `<ol class="bx-mini-steps"><li>${t('bl.myStep1')}</li><li>${t('bl.myStep2')}</li><li>${t('bl.myStep3')}</li></ol>
      <form class="bx-meshy-form" id="my-form"><input class="input mono" id="my-key" type="password" placeholder="msy_…" autocomplete="off" aria-label="${esc(t('bl.myKey'))}">
        <button class="btn primary">${t('save')}</button></form>
      <small class="bx-help">${t('bl.myRestart')}</small>`}
    ${links}
    <div class="bx-h bx-h-sub"><h4>${t('bl.myTasks')}</h4></div>
    ${tasks.length ? `<div class="bx-tasks">${tasks.map((x, i) => {
      const [tone, k] = stOf(x.status);
      return `<div class="bx-task" style="--i:${i}">
        ${x.hasThumb ? `<img src="/api/meshy/thumb/${esc(x.id)}" alt="" loading="lazy">` : `<span class="bx-noimg">${icon('cube')}</span>`}
        <div><b title="${esc(x.name || x.id)}">${esc(x.name || x.id)}</b><small>${esc(kindLabel(x.kind))} · ${ago(x.at)}</small>
        ${uiChip(esc(t(k, { p: Number(x.progress) || 0 })), tone)}</div></div>`;
    }).join('')}</div><p class="bx-help">${t('my.folder')}</p>${bxPathBox(m.outDir)}`
      : uiEmpty({ ico: 'cube', title: t('bl.myEmpty'), text: t('bl.myEmptyT'), action: `<div class="bx-ideas center">${['my.idea1', 'my.idea2'].map((k) => `<button class="bx-idea" data-bxcopy="${esc(t(k))}">${icon('copy')}<span>${esc(t(k))}</span></button>`).join('')}</div>` })}
  </section>`;
}

// Met à jour la carte d'état, le diagnostic et le guide sans redessiner toute la page.
function bxPaint(d, anim = false) {
  const hero = $('#bx-hero-slot');
  if (!hero) return;
  const sig = JSON.stringify([d.reach, d.connected, d.enabled, d.port, d.addon, d.blender, d.file, d.last, d.history, d.checks]);
  if (!anim && sig === bxSig) return;
  bxSig = sig;
  bxData = d;
  const st = bxState(d);
  const changed = bxLast && bxLast !== st;
  bxLast = st;
  hero.innerHTML = bxHero(d);
  if (changed) {
    hero.firstElementChild.classList.add('bx-changed');
    if (st === 'ready') toast(t('bl.nowReady'));
    else if (['closed', 'stopped', 'dropped'].includes(st)) toast(t('bl.st.' + st), true);
  }
  $('#bx-checks-slot').innerHTML = bxChecks(d, anim);
  const hs = $('#bx-hist-slot');
  if (hs) hs.innerHTML = bxHistory(d);
  const g = $('#bx-guide-slot');
  if (g) { g.innerHTML = bxGuide(d); bxBindGuide(); }
  const sc = $('#bx-scan');
  if (sc) sc.onclick = () => bxScan(sc);
  $('#bx-on').onchange = async (e) => {
    e.target.disabled = true;
    try { bxPaint(await api('/blender', { method: 'PUT', body: { enabled: e.target.checked } }), true); toast(e.target.checked ? t('bl.onToast') : t('bl.offToast')); } catch (er) { toast(er.message, true); e.target.checked = !e.target.checked; }
    e.target.disabled = false;
  };
}

function bxBindGuide() {
  const tg = $('#bx-guide-toggle');
  if (tg) tg.onclick = () => { const sec = $('#bx-guide'); bxGuideOpen = !sec.classList.contains('open'); sec.classList.toggle('open', bxGuideOpen); tg.setAttribute('aria-expanded', bxGuideOpen); };
  const b = $('#bx-addon');
  if (b) b.onclick = async () => {
    const r = await api('/blender/addon', { method: 'POST' }).catch((er) => { toast(er.message, true); return null; });
    if (!r) return;
    if (r.shown) { toast(t('bl.addonShown')); return; }
    // Dans le navigateur : vrai téléchargement + chemin du fichier.
    const a = document.createElement('a');
    a.href = '/api/blender/addon'; a.download = String(r.path || '').split(/[\\/]/).pop() || 'claude_blender_mcp.zip';
    document.body.appendChild(a); a.click(); a.remove();
    $('#bx-addon-out').innerHTML = `<small class="bx-help">${t('bl.addonPath')}</small>${bxPathBox(r.path)}`;
    bxBindCopy($('#bx-addon-out'));
  };
}

// Copier (exemples, chemins) en gardant l'icône et la mise en forme du bouton.
function bxBindCopy(root) {
  $$('[data-bxcopy]', root).forEach((b) => b.onclick = async (e) => {
    e.preventDefault();
    try {
      await navigator.clipboard.writeText(b.dataset.bxcopy);
      if (b.classList.contains('copied')) return;
      const html = b.innerHTML;
      b.classList.add('copied');
      b.innerHTML = `${icon('check')}<span>${t('copied')}</span>`;
      setTimeout(() => { b.innerHTML = html; b.classList.remove('copied'); }, 1300);
    } catch { toast(t('toast.copyFail'), true); }
  });
}

// Rapport du diagnostic en texte, à coller sur Discord pour demander de l'aide.
function bxReport(d) {
  const st = bxState(d);
  const mark = (ok) => (ok === true ? '✅' : ok === false ? '❌' : '➖');
  const lines = [`Rovex Hub · Blender — ${t('bl.st.' + st)}`,
    `Blender ${d.blender || '?'} · add-on ${d.addon || '?'} (${t('bl.fact.need', { v: d.addonVersion })}) · 127.0.0.1:${d.port} · ${d.enabled ? t('bl.toolsOn', { n: d.tools }) : t('bl.toolsOffChip')}`,
    ...(d.checks || []).map((c) => `${mark(c.ok)} ${t('bl.chk.' + c.id, { port: c.port })}`)];
  if (d.error) lines.push(d.error);
  if (d.last) lines.push(`${t('bl.lastCmd')} : ${d.last.command} (${d.last.ok ? 'OK' : d.last.error})`);
  return lines.join('\n');
}

// « Chercher sur d'autres ports » : l'add-on écoute peut-être sur un autre port que celui réglé ici.
async function bxScan(btn) {
  btn.disabled = true; btn.classList.add('loading');
  const out = $('#bx-scan-out');
  try {
    const r = await api('/blender?scan=1');
    const f = r.found || [];
    if (out) {
      out.innerHTML = f.length ? f.map((x) => `<div class="bx-found">${icon('check')}<span>${esc(t('bl.found', { port: x.port, v: x.addon }))}</span><button class="btn small primary" data-port="${Number(x.port)}">${t('bl.usePort')}</button></div>`).join('')
        : `<small class="bx-help">${esc(t('bl.notFound', { a: (r.scanned || [])[0] || 9876, b: (r.scanned || [])[1] || 9885 }))}</small>`;
      $$('[data-port]', out).forEach((b) => b.onclick = async () => {
        try {
          bxPaint(await api('/blender', { method: 'PUT', body: { port: Number(b.dataset.port) } }), true);
          if ($('#bx-port')) $('#bx-port').value = b.dataset.port;
          toast(t('toast.saved'));
        } catch (er) { toast(er.message, true); }
      });
    }
  } catch (e) { if (out) out.innerHTML = `<small class="bx-help">${esc(e.message)}</small>`; }
  btn.disabled = false; btn.classList.remove('loading');
}

// Bouton « Tester la connexion » : ping, puis résultat lisible (et le diagnostic s'anime).
let bxTesting = false;
async function bxTest(btn) {
  if (bxTesting) return;
  bxTesting = true;
  if (btn) { btn.disabled = true; btn.classList.add('loading'); }
  const out = $('#bx-test-out');
  if (out) { out.className = 'bx-test-out wait'; out.innerHTML = `${icon('refresh', 'bx-spin')} ${t('bl.testing')}`; }
  try {
    // petit délai mini : le résultat ne « clignote » pas quand Blender répond en 20 ms
    const [d] = await Promise.all([api('/blender'), new Promise((r) => setTimeout(r, 450))]);
    bxPaint(d, true);
    const st = bxState(d);
    if (out) {
      out.className = 'bx-test-out ' + (st === 'ready' ? 'ok' : 'bad');
      out.innerHTML = st === 'ready' ? `${icon('check')} ${t('bl.testOk', { ms: d.latency })}` : `${icon('alert')} ${esc(t('bl.testFail', { why: t('bl.st.' + st) }))}`;
    }
  } catch (e) {
    if (out) { out.className = 'bx-test-out bad'; out.innerHTML = `${icon('alert')} ${esc(e.message)}`; }
  }
  if (btn) { btn.disabled = false; btn.classList.remove('loading'); }
  bxTesting = false;
}

async function renderBlender() {
  const [d, my] = await Promise.all([api('/blender'), api('/meshy').catch(() => null)]);
  // Blender pas encore branché : le guide d'installation passe juste sous la carte d'état, avant le diagnostic.
  const diag = `<section class="bx-diag" data-spot>
      <div class="bx-diag-head"><b>${icon('target')} ${t('bl.diag')}</b><span class="bx-test-out" id="bx-test-out">${t('bl.diagHint')}</span>
        <button class="btn small bx-report" id="bx-report" title="${esc(t('bl.reportHelp'))}">${icon('copy')} ${t('bl.report')}</button></div>
      <div id="bx-checks-slot"></div>
    </section>`;
  const early = bxState(d) !== 'ready';
  view.innerHTML = `<div class="bx-page" id="bx-root">
    ${pageHead(t('bl.eyebrow'), 'Blender', t('bl.lead'), `<button class="btn" id="bx-test">${icon('refresh')} ${t('bl.test')}</button>`)}
    <div id="bx-hero-slot"></div>
    ${early ? `<div id="bx-guide-slot"></div>${diag}` : `${diag}<div id="bx-guide-slot"></div>`}
    ${bxFamilies(d)}
    ${bxSettings(d)}
    ${my ? bxMeshy(my) : ''}
  </div>`;
  bxSig = '';
  bxLast = '';
  bxPaint(d, true);
  bxBindCopy(view);
  $('#bx-test').onclick = (e) => bxTest(e.currentTarget);
  $('#bx-report').onclick = async () => {
    try { await navigator.clipboard.writeText(bxReport(bxData || d)); toast(t('bl.reportCopied')); } catch { toast(t('toast.copyFail'), true); }
  };
  $('#bx-cfg').onsubmit = async (e) => {
    e.preventDefault();
    const v = Number($('#bx-port').value);
    if (!Number.isInteger(v) || v < 1024 || v > 65535) { toast(t('bl.portBad'), true); $('#bx-port').focus(); return; }
    try { bxPaint(await api('/blender', { method: 'PUT', body: { port: v } }), true); toast(t('toast.saved')); } catch (er) { toast(er.message, true); }
  };
  // Rafraîchit l'état tout seul (Blender ouvert ou fermé entre-temps) tant que la page est affichée.
  clearTimeout(bxTimer);
  const gen = ++bxGen;
  const tick = async () => {
    if (gen !== bxGen || !document.getElementById('bx-root')) return;
    if (!document.hidden && !bxBusy && !bxTesting) {
      bxBusy = true;
      try { const nd = await api('/blender'); if (document.getElementById('bx-root')) bxPaint(nd); } catch {}
      bxBusy = false;
    }
    if (gen === bxGen && document.getElementById('bx-root')) bxTimer = setTimeout(tick, bxLast === 'ready' ? 10000 : 5000);
  };
  bxTimer = setTimeout(tick, bxState(d) === 'ready' ? 10000 : 5000);
  bxBindMeshy();
}

// Meshy : on ne redessine que son panneau (clé enregistrée, retirée, vérifiée).
async function bxRefreshMeshy() {
  const el = $('.bx-meshy');
  if (!el) return;
  const m = await api('/meshy').catch((e) => { toast(e.message, true); return null; });
  if (!m || !document.body.contains(el)) return;
  el.outerHTML = bxMeshy(m);
  bxBindCopy($('.bx-meshy'));
  bxBindMeshy();
}
function bxBindMeshy() {
  const myForm = $('#my-form');
  if (myForm) myForm.onsubmit = async (e) => {
    e.preventDefault();
    const key = $('#my-key').value.trim();
    if (!key) { $('#my-key').focus(); return; }
    const b = myForm.querySelector('button'); b.disabled = true;
    try { await api('/meshy', { method: 'PUT', body: { key } }); toast(t('my.saved')); await bxRefreshMeshy(); } catch (er) { toast(er.message, true); b.disabled = false; }
  };
  const myDel = $('#my-del');
  if (myDel) myDel.onclick = async () => {
    if (!confirm(t('my.confirmRemove'))) return;
    await api('/meshy', { method: 'PUT', body: { key: '' } }).catch((er) => toast(er.message, true));
    await bxRefreshMeshy();
  };
  const myCheck = $('#my-check');
  if (myCheck) myCheck.onclick = async () => { myCheck.disabled = true; myCheck.classList.add('loading'); await bxRefreshMeshy(); };
}
