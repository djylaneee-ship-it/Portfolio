// Lien avec Rovex Hub quand The Forge est ouverte dans l'app : bouton « retour à Rovex ».
(() => {
  const back = document.getElementById('back-rovex');
  let host = null;
  try { host = window.parent !== window && typeof window.parent.forgeLeave === 'function' ? window.parent : null; } catch { host = null; }
  if (!back || !host) return;
  back.hidden = false;
  back.addEventListener('click', () => host.forgeLeave());
})();
