// ---------- Équipe IA : le fil des échanges entre les IA branchées à Rovex par MCP ----------
// Données dans le serveur (team.js). Ici, juste un fil en direct : qui parle à qui, ce qu'elles se disent et se passent
// (messages et tâches), relu toutes les 3 s tant que la page est ouverte. Tu peux écrire dans le fil. Utilise les outils de app.js.
const TM_APPS = ['Claude Desktop', 'Claude Code', 'Codex', 'Cursor', 'Gemini CLI', 'Windsurf', 'VS Code (Copilot)'];
const TM_COLS = ['todo', 'doing', 'blocked', 'done'];
let TM = null;
let TM_TIMER = null;
let TM_LAST = 0;

function tmStop() { clearInterval(TM_TIMER); TM_TIMER = null; }

const tmWho = (name) => `<span class="tm-who" style="--h:${cwHue(name || '?')}">${esc(name === 'user' ? t('tm.you') : name || '?')}</span>`;
const tmAgentOpts = (sel, withAll) => `${withAll ? `<option value="">${t(withAll)}</option>` : ''}${TM.agents.map((a) => `<option value="${esc(a.id)}" ${sel === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}`;
const tmAv = (name) => `<span class="tm-av" style="--h:${cwHue(name || '?')}">${name === 'user' ? icon('user') : esc(cwInitials(name || '?'))}</span>`;
const tmText = (x) => esc(x).replace(/\n/g, '<br>');

// Bandeau des IA présentes : pastille d'état, appli, ce qu'elle fait.
function tmAgents() {
  if (!TM.agents.length) return `<p class="muted small tm-noag">${icon('info')} ${t('tm.noAgents2')}</p>`;
  return TM.agents.map((a) => {
    const st = a.listening ? 'on' : a.online ? 'busy' : 'off';
    return `<div class="tm-pill ${st}" title="${esc(t('tm.st.' + st) + (a.working_on ? ' · ' + a.working_on : '') + ' · ' + t('tm.seen', { when: ago(a.lastSeen) }))}">
      ${tmAv(a.name)}<div><b>${esc(a.name)}</b><small>${esc(a.app || a.role || t('tm.st.' + st))}</small></div><i class="tm-dot"></i>
      <button class="tm-kick" data-kick="${esc(a.id)}" title="${t('tm.remove')}" aria-label="${t('tm.remove')}">${icon('x')}</button></div>`;
  }).join('');
}

// Le fil : du plus ancien au plus récent, comme une conversation.
function tmFeed() {
  if (!TM.events.length) return uiEmpty({ ico: 'team', title: t('tm.feedEmptyT'), text: t('tm.feedEmptyX') });
  return TM.events.map((e) => {
    const me = e.from === 'user';
    if (e.kind === 'join') return `<div class="tm-sys">${tmWho(e.from)} ${esc(t('tm.joined'))} · ${ago(e.t)}</div>`;
    const to = e.to === 'all' ? `<span class="tm-who" style="--h:265">${t('tm.all')}</span>` : e.to ? tmWho(e.to) : '';
    let body;
    if (e.kind === 'msg') body = `<div class="tm-bubble">${tmText(e.text || '')}</div>`;
    else {
      const x = (TM.tasks || []).find((k) => e.task && k.id === e.task.id);
      const st = x ? x.status : '';
      body = `<button class="tm-taskev" data-task="${esc(e.task.id)}">${icon(e.action === 'done' ? 'check' : 'layers')}
        <span><small>${esc(t('tm.ev.' + e.action))}</small><b>${esc(e.task.title || '…')}</b></span>${st ? uiChip(t('tm.col.' + st), st === 'done' ? 'ok' : st === 'blocked' ? 'err' : st === 'doing' ? 'accent' : 'muted') : ''}</button>
        ${e.text ? `<div class="tm-bubble">${tmText(e.text)}</div>` : ''}`;
    }
    return `<div class="tm-msgrow ${me ? 'me' : ''}">${tmAv(e.from)}<div class="tm-msgbox">
      <div class="tm-meta">${tmWho(e.from)}${to ? ` ${icon('arrow-right')} ${to}` : ''}<small>${ago(e.t)}</small></div>${body}</div></div>`;
  }).join('');
}

function tmDraw() {
  const a = $('#tm-agents-box');
  if (!a) return tmStop();
  a.innerHTML = tmAgents();
  const feed = $('#tm-feed');
  const near = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120;
  const n = TM.events.length;
  // Redessine le fil seulement s'il a changé (pas de clignotement toutes les 3 s).
  const sig = JSON.stringify([TM.events.length, TM.events.length && TM.events[TM.events.length - 1].t, (TM.tasks || []).map((k) => k.status).join()]);
  if (feed.dataset.sig !== sig) { feed.dataset.sig = sig; feed.innerHTML = tmFeed(); }
  if (near || n !== TM_LAST) feed.scrollTop = feed.scrollHeight;
  TM_LAST = n;
  $('#tm-count').textContent = t('tm.count', { n: TM.agents.length });
  const to = $('#tm-to');
  const cur = to.value;
  to.innerHTML = `<option value="all">${t('tm.all')}</option>${tmAgentOpts(cur)}`;
  to.value = [...to.options].some((o) => o.value === cur) ? cur : 'all';
  $$('[data-kick]', view).forEach((b) => b.onclick = async () => {
    if (!confirm(t('tm.removeAsk'))) return;
    await api('/team/agents/' + b.dataset.kick, { method: 'DELETE' }).catch((e) => toast(e.message, true));
    tmRefresh();
  });
  $$('[data-task]', view).forEach((b) => b.onclick = (e) => { e.preventDefault(); tmOpenTask(b.dataset.task); });
}

async function tmRefresh() {
  try { TM = await api('/team'); tmDraw(); } catch {}
}

// Détail d'une tâche : notes, résultat, état, personne, suppression.
function tmOpenTask(id) {
  const x = TM.tasks.find((k) => k.id === id);
  if (!x) return;
  openModal(`<h2>${esc(x.title)}</h2>
    <p class="muted small">${tmWho(x.fromName)} → ${x.to ? tmWho(x.toName) : t('tm.anyone')} · ${t('tm.prio.' + x.priority)} · ${ago(x.updatedAt)}</p>
    ${x.details ? `<div class="md tm-details">${md(x.details)}</div>` : ''}
    ${x.result ? `<h4>${t('tm.result')}</h4><div class="md tm-details">${md(x.result)}</div>` : ''}
    ${x.notes.length ? `<h4>${t('tm.notes')}</h4>${x.notes.map((n) => `<div class="tm-ev">${tmWho(n.by === 'user' ? 'user' : (TM.agents.find((a) => a.id === n.by) || {}).name || n.by)}<div class="tm-msg">${esc(n.text).replace(/\n/g, '<br>')}</div><small>${ago(n.t)}</small></div>`).join('')}` : ''}
    <div class="row tm-actions">
      <select class="select" id="tmt-status">${TM_COLS.map((c) => `<option value="${c}" ${x.status === c ? 'selected' : ''}>${t('tm.col.' + c)}</option>`).join('')}</select>
      <select class="select" id="tmt-to">${tmAgentOpts(x.to, 'tm.anyone')}</select>
    </div>
    <textarea class="input" id="tmt-note" rows="2" placeholder="${t('tm.notePh')}"></textarea>
    <div class="row" style="margin-top:12px"><button class="btn primary" id="tmt-save">${t('save')}</button><span style="flex:1"></span><button class="btn danger" id="tmt-del">${t('tm.delete')}</button></div>`);
  $('#tmt-save').onclick = async () => {
    const body = { note: $('#tmt-note').value };
    if ($('#tmt-status').value !== x.status) body.status = $('#tmt-status').value;
    if ($('#tmt-to').value !== x.to) body.to = $('#tmt-to').value;
    try { await api('/team/tasks/' + x.id, { method: 'PUT', body }); closeModal(); tmRefresh(); } catch (e) { toast(e.message, true); }
  };
  $('#tmt-del').onclick = async () => {
    if (!confirm(t('tm.deleteAsk'))) return;
    await api('/team/tasks/' + x.id, { method: 'DELETE' }).catch((e) => toast(e.message, true));
    closeModal();
    tmRefresh();
  };
}

// Ajouter une IA : la consigne à coller, ou l'adresse MCP pour une autre appli.
function tmAddModal() {
  const cfg = JSON.stringify({ mcpServers: { 'rovex-hub': { command: TM.stdio.command, args: TM.stdio.args, ...(TM.stdio.env && { env: TM.stdio.env }) } } }, null, 2);
  openModal(`<h2>${t('tm.addTitle')}</h2><p class="muted">${t('tm.joinText')}</p>
    <form class="tm-form" id="tm-join">
      <div class="row"><input class="input" id="tm-name" placeholder="${t('tm.namePh')}" required>
        <select class="select" id="tm-app">${TM_APPS.map((a) => `<option>${esc(a)}</option>`).join('')}</select></div>
      <input class="input" id="tm-role" placeholder="${t('tm.rolePh')}">
      <button class="btn primary">${icon('copy')}<span>${t('tm.copyPrompt')}</span></button>
    </form>
    <details class="tm-cfg"><summary>${t('tm.otherTitle')}</summary><p class="muted small">${t('tm.otherText')}</p>
      <p class="sub" style="font-size:13px">${t('tm.httpUrl')}</p>${codeBox(TM.mcpUrl)}
      <p class="sub" style="font-size:13px">${t('tm.stdioCfg')}</p>${codeBox(cfg)}</details>`);
  bindCopy($('#modal'));
  $('#tm-join').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('#tm-name').value.trim() || $('#tm-app').value;
    const { text } = await api('/team/prompt', { method: 'POST', body: { name, role: $('#tm-role').value } });
    await copyText(text);
    toast(t('tm.copied', { app: $('#tm-app').value }));
    closeModal();
  };
  setTimeout(() => $('#tm-name').focus(), 50);
}

async function renderTeam() {
  TM = await api('/team');
  TM_LAST = -1;
  view.innerHTML = `
    ${pageHead(t('navsec.claude'), t('tm.title'), t('tm.sub2'), `<button class="btn" id="tm-clear">${icon('trash')}<span>${t('tm.clear')}</span></button><button class="btn primary" id="tm-add">${icon('plus')}<span>${t('tm.addAi')}</span></button>`)}
    <div class="panel tm-room" data-spot>
      <div class="tm-roomhead"><div class="tm-live"><i></i>${t('tm.live')}</div><span class="muted small" id="tm-count"></span></div>
      <div class="tm-agents-strip" id="tm-agents-box"></div>
      <div class="tm-feed2" id="tm-feed"></div>
      <form class="tm-composer" id="tm-send"><select class="select" id="tm-to" aria-label="${t('tm.to')}"></select>
        <input class="input" id="tm-text" placeholder="${t('tm.sendPh')}" autocomplete="off"><button class="btn primary" aria-label="${t('ag.send')}">${icon('arrow-right')}</button></form>
    </div>`;
  tmDraw();
  $('#tm-send').onsubmit = async (e) => {
    e.preventDefault();
    const text = $('#tm-text').value.trim();
    if (!text) return;
    try {
      await api('/team/send', { method: 'POST', body: { to: $('#tm-to').value, text } });
      $('#tm-text').value = '';
      tmRefresh();
    } catch (er) { toast(er.message, true); }
  };
  $('#tm-add').onclick = tmAddModal;
  $('#tm-clear').onclick = async () => {
    if (!confirm(t('tm.clearAsk'))) return;
    await api('/team/clear', { method: 'POST' }).catch((er) => toast(er.message, true));
    tmRefresh();
  };
  tmStop();
  TM_TIMER = setInterval(tmRefresh, 3000);
}
