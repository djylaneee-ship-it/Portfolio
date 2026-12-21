// Page « Journal des mises à jour » : ce que Rovex consomme sur le PC (en direct) et les nouveautés de chaque version.
let PERF_TIMER = null;
let PERF_HIST = []; // [{ cpu, mem }] des 60 dernières mesures (2 min)

// Nombres au format de la langue (« 39,2 » en français), espace insécable avant l'unité, fine insécable avant %.
const perfNum = (v, d = 1) => Number(v || 0).toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });
function fmtBytes(n) {
  if (!(n >= 0)) return '–';
  const u = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n >= 100 || i === 0 ? Math.round(n) : perfNum(n)}\u00a0${t('perf.unit.' + u[i])}`;
}
function fmtUptime(s) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? t('perf.hm', { h, m }) : t('perf.m', { m: Math.max(1, m) });
}

// Petite courbe des dernières mesures.
function perfSpark(vals, max) {
  if (vals.length < 2) return '';
  const w = 240, h = 46;
  const top = Math.max(max || 0, ...vals, 1e-9);
  const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * w).toFixed(1)},${(h - 2 - (v / top) * (h - 6)).toFixed(1)}`);
  return `<svg class="perf-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="M0,${h} L${pts.join(' L')} L${w},${h}Z" class="a"/><path d="M${pts.join(' L')}" class="l"/></svg>`;
}

// Niveau : calme / normal / élevé, pour colorer les chiffres.
const perfLevel = (v, warn, bad) => (v >= bad ? 'bad' : v >= warn ? 'warn' : 'ok');

function perfCards(p) {
  const memPct = p.system.memTotal ? (p.mem / p.system.memTotal) * 100 : 0;
  const cpuPc = p.cpu / Math.max(1, p.system.cores); // % du PC entier
  const usedPc = p.system.memTotal ? ((p.system.memTotal - p.system.memFree) / p.system.memTotal) * 100 : 0;
  const d = p.disk || {};
  return `
    <div class="perf-card ${perfLevel(cpuPc, 25, 60)}"><small>${t('perf.cpu')}</small><b>${perfNum(cpuPc)}\u202f%</b>
      <span>${t('perf.cpuOf', { n: p.system.cores, pc: p.system.cpu.toFixed(0) })}</span>${perfSpark(PERF_HIST.map((x) => x.cpu), 10)}</div>
    <div class="perf-card ${perfLevel(memPct, 15, 30)}"><small>${t('perf.ram')}</small><b>${fmtBytes(p.mem)}</b>
      <span>${t('perf.ramOf', { pc: perfNum(memPct), used: perfNum(usedPc, 0), total: fmtBytes(p.system.memTotal) })}</span>${perfSpark(PERF_HIST.map((x) => x.mem))}</div>
    <div class="perf-card"><small>${t('perf.disk')}</small><b>${d.rows ? fmtBytes(d.used) : '…'}</b>
      <span>${d.free != null ? t('perf.diskFree', { free: fmtBytes(d.free) }) : t('perf.diskWait')}</span></div>
    <div class="perf-card"><small>${t('perf.uptime')}</small><b>${fmtUptime(p.uptime)}</b><span>v${esc(p.version)} · ${esc(p.system.platform)}</span></div>`;
}

function perfProcs(p) {
  const list = [...p.procs].sort((a, b) => b.mem - a.mem);
  const top = Math.max(...list.map((x) => x.mem), 1);
  return list.map((x) => `<div class="perf-row"><span class="perf-name">${esc(t('perf.proc.' + x.type) === 'perf.proc.' + x.type ? x.type : t('perf.proc.' + x.type))}</span>
    <i class="perf-bar"><i style="width:${((x.mem / top) * 100).toFixed(1)}%"></i></i>
    <span class="perf-num">${fmtBytes(x.mem)}</span><span class="perf-num">${perfNum(x.cpu)}\u202f%</span></div>`).join('');
}

function perfDisk(p) {
  const d = p.disk;
  if (!d || !d.rows) return `<p class="sub">${t('perf.diskWait')}</p>`;
  const top = Math.max(...d.rows.map((r) => r.size), 1);
  return d.rows.filter((r) => r.size > 0).slice(0, 14).map((r) => `<div class="perf-row"><span class="perf-name" title="${esc(r.path)}">${esc(t('perf.dir.' + r.name) === 'perf.dir.' + r.name ? r.name : t('perf.dir.' + r.name))}</span>
    <i class="perf-bar disk"><i style="width:${((r.size / top) * 100).toFixed(1)}%"></i></i>
    <span class="perf-num">${fmtBytes(r.size)}</span><button class="icon-btn perf-open" data-path="${esc(r.path)}" title="${t('perf.show')}" aria-label="${t('perf.show')}">${icon('external')}</button></div>`).join('') || `<p class="sub">${t('perf.diskEmpty')}</p>`;
}

function changelogHtml(cur) {
  const lang = I18N[LANG] ? LANG : 'en';
  // Une entrée `admin: true` (fonction encore cachée aux membres) n'est montrée qu'aux admins.
  const list = (window.CHANGELOG || []).filter((e) => !e.admin || isAdmin());
  return list.map((e, i) => {
    const items = e[lang] || e.en || [];
    const [title, ...rest] = items;
    const isCur = e.v === cur;
    return `<article class="cl-item ${isCur ? 'cur' : ''}" ${i > 7 ? 'data-more hidden' : ''}>
      <div class="cl-dot ${e.kind}"></div>
      <div class="cl-body">
        <div class="cl-head"><b>v${esc(e.v)}</b><span class="cl-kind ${e.kind}">${t('cl.kind.' + e.kind)}</span>${isCur ? `<span class="cl-kind cur">${t('cl.yours')}</span>` : ''}<small>${esc(new Date(e.d + 'T12:00:00').toLocaleDateString(LANG, { day: 'numeric', month: 'long', year: 'numeric' }))}</small></div>
        <h3>${esc(title || '')}</h3>
        ${rest.length ? `<ul>${rest.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      </div></article>`;
  }).join('');
}

async function renderChangelog() {
  clearInterval(PERF_TIMER);
  const [ver, p, er] = await Promise.all([api('/version').catch(() => ({})), api('/perf').catch(() => null), api('/errors').catch(() => null)]);
  const errs = (er && er.errors) || [];
  if (p) PERF_HIST = [...PERF_HIST, { cpu: p.cpu, mem: p.mem }].slice(-60);
  view.innerHTML = `
    ${pageHead(t('navsec.app'), t('nav.changelog'), t('cl.sub'))}
    <div class="panel" data-spot>
      <h3>${icon('changelog')} ${t('cl.title')}</h3>
      <div class="cl-list">${changelogHtml(ver.version)}</div>
      ${(window.CHANGELOG || []).length > 8 ? `<div class="row" style="justify-content:center;margin-top:10px"><button class="btn" id="cl-more">${t('cl.more')}</button></div>` : ''}
    </div>
    <div class="panel" data-spot>
      <div class="row" style="justify-content:space-between"><h3 style="margin:0">${icon('monitor')} ${t('perf.title')}</h3><span class="sub perf-live"><i></i>${t('perf.live')}</span></div>
      <p>${t('perf.text')}</p>
      ${p ? `<div class="perf-cards" id="perf-cards">${perfCards(p)}</div>
      <div class="two-col perf-detail">
        <div><h4>${t('perf.procs')}</h4><div id="perf-procs">${perfProcs(p)}</div></div>
        <div><div class="row" style="justify-content:space-between"><h4>${t('perf.diskTitle')}</h4><button class="btn" id="perf-rescan">${t('perf.rescan')}</button></div><div id="perf-disk">${perfDisk(p)}</div></div>
      </div>` : `<p class="sub">${t('err.server')}</p>`}
    </div>
    ${errs.length ? `<div class="panel" data-spot>
      <div class="row" style="justify-content:space-between"><h3 style="margin:0">${icon('alert')} ${t('err.logTitle')}</h3>
        <div class="row"><button class="btn" id="err-copy">${t('err.logCopy')}</button><button class="btn" id="err-clear">${t('err.logClear')}</button></div></div>
      <p>${t('err.logText')}</p>
      <div class="err-list">${errs.slice(0, 12).map((e) => `<details class="err-row"><summary><span class="cl-kind ${e.where === 'server' ? 'fix' : ''}">${t('err.where.' + e.where)}</span><b>${esc(e.message)}</b>${e.count > 1 ? `<small>×${e.count}</small>` : ''}<small>${esc(new Date(e.at).toLocaleString(LANG))} · v${esc(e.version)}${e.page ? ' · ' + esc(e.page) : ''}</small></summary>${e.stack ? `<pre>${esc(e.stack)}</pre>` : ''}</details>`).join('')}</div>
    </div>` : ''}
`;
  if ($('#err-copy')) $('#err-copy').onclick = async () => {
    const txt = `Rovex Hub v${ver.version} · ${navigator.userAgent}\n\n` + errs.map((e) => `[${e.at}] ${e.where} v${e.version} ×${e.count || 1} ${e.page || ''}\n${e.message}\n${e.stack || ''}`).join('\n\n');
    try { await navigator.clipboard.writeText(txt); toast(t('err.logCopied')); } catch { toast(t('err.generic'), true); }
  };
  if ($('#err-clear')) $('#err-clear').onclick = async () => { await api('/errors', { method: 'DELETE' }).catch(() => {}); renderChangelog(); };
  if ($('#cl-more')) $('#cl-more').onclick = (e) => { $$('.cl-item[data-more]').forEach((x) => { x.hidden = false; }); e.currentTarget.remove(); };
  const bindDisk = () => $$('.perf-open').forEach((b) => b.onclick = async () => {
    try { const r = await api('/perf/show', { method: 'POST', body: { path: b.dataset.path } }); if (!r.shown) toast(r.path); } catch (er) { toast(er.message, true); }
  });
  bindDisk();
  if ($('#perf-rescan')) $('#perf-rescan').onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    const q = await api('/perf?force=1').catch(() => null);
    if (q && $('#perf-disk')) { $('#perf-disk').innerHTML = perfDisk(q); bindDisk(); }
    b.disabled = false;
  };
  // Mesure toutes les 2 s tant que la page est ouverte et visible.
  PERF_TIMER = setInterval(async () => {
    if (!$('#perf-cards')) { clearInterval(PERF_TIMER); return; }
    if (document.hidden) return;
    const q = await api('/perf').catch(() => null);
    if (!q || !$('#perf-cards')) return;
    PERF_HIST = [...PERF_HIST, { cpu: q.cpu, mem: q.mem }].slice(-60);
    $('#perf-cards').innerHTML = perfCards(q);
    $('#perf-procs').innerHTML = perfProcs(q);
  }, 2000);
}
