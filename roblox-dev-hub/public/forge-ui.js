// The Forge : éditeur d'images, VFX Studio et flipbooks Roblox (dossier public/forge/), dans son propre espace.
// L'iframe reste ouverte quand on change de page, pour ne pas perdre le travail en cours.
function forgeShow(on) {
  document.body.classList.toggle('forge-on', on);
  const host = document.getElementById('forge-host');
  if (host) host.hidden = !on;
}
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
