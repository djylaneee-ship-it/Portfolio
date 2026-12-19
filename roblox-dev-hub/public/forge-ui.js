// The Forge : éditeur d'images, VFX Studio et flipbooks Roblox (dossier public/forge/), dans son propre espace.
// L'iframe reste ouverte quand on change de page, pour ne pas perdre le travail en cours.
function forgeShow(on) {
  document.body.classList.toggle('forge-on', on);
  const host = document.getElementById('forge-host');
  if (host) host.hidden = !on;
}
// Page d'où l'on vient, pour le bouton « retour à Rovex » de The Forge (plein écran).
let forgeBack = '#/';
window.addEventListener('hashchange', (e) => {
  const old = new URL(e.oldURL).hash;
  if (old && !old.startsWith('#/forge')) forgeBack = old;
});
window.forgeLeave = () => { location.hash = forgeBack && !forgeBack.startsWith('#/forge') ? forgeBack : '#/'; };
async function renderForge() {
  let host = document.getElementById('forge-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'forge-host';
    host.innerHTML = `<iframe id="forge-frame" src="forge/index.html" title="The Forge" allow="clipboard-read; clipboard-write"></iframe>`;
    document.querySelector('.main').appendChild(host);
  }
  view.innerHTML = '';
  forgeShow(true);
  setTimeout(() => { const f = document.getElementById('forge-frame'); if (f) f.focus(); }, 60);
}

// Teaser de The Forge : à chaque ouverture de Rovex tant que la version installée commence par TEASER.version (ex. '2.41.' = toutes les 2.41.x), la vidéo s'affiche en pop-up (fermable).
// Pour une prochaine version : changer la vidéo et la version, ou mettre version: '' pour ne plus rien montrer.
const TEASER = { version: '2.41.', src: 'teaser/the-forge.mp4', route: 'forge' };
async function forgeTeaser() {
  const v = await api('/version').catch(() => null);
  if (!TEASER.version || !v || !String(v.version).startsWith(TEASER.version) || document.getElementById('teaser')) return;
  const box = document.createElement('div');
  box.id = 'teaser';
  box.className = 'teaser';
  box.innerHTML = `<div class="teaser-back"></div>
    <div class="teaser-card" role="dialog" aria-modal="true" aria-label="${esc(t('teaser.title'))}">
      <button class="icon-btn teaser-x" type="button" aria-label="${esc(t('teaser.close'))}" title="${esc(t('teaser.close'))}">✕</button>
      <video src="${TEASER.src}" autoplay muted playsinline controls preload="auto"></video>
      <div class="teaser-bar"><span><b>⚒️ ${esc(t('teaser.title'))}</b>${esc(t('teaser.sub'))}</span>
        <div class="row"><button class="btn" type="button" data-t="close">${esc(t('teaser.close'))}</button><button class="btn primary" type="button" data-t="open">${esc(t('teaser.open'))}</button></div></div>
    </div>`;
  document.body.appendChild(box);
  const close = () => { document.removeEventListener('keydown', onKey, true); const vid = box.querySelector('video'); if (vid) vid.pause(); box.classList.add('out'); setTimeout(() => box.remove(), 220); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  box.querySelector('.teaser-back').onclick = close;
  box.querySelector('.teaser-x').onclick = close;
  box.querySelector('[data-t="close"]').onclick = close;
  box.querySelector('[data-t="open"]').onclick = () => { close(); location.hash = '#/' + TEASER.route; };
}
