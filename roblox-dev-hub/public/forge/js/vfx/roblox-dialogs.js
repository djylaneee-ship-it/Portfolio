// Dialogues VFX Roblox : bibliothèque de textures procédurales prêtes à importer dans Roblox.
import { openModal, toast, escapeHtml } from '../ui.js';
import { icon } from '../icons.js';
import { downloadBlob } from '../core.js';
import { buildZip } from './encode.js';
import { ROBLOX_TEXTURES, getRobloxTexture, renderRobloxTexture, robloxTextureFilename } from './roblox.js';
import { openAiGenerateDialog } from '../ai/dialogs.js';

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Encodage PNG impossible.'))), 'image/png');
  });
}

export function openRobloxTexturesDialog({ onAddToProject = null } = {}) {
  const previews = new Map();
  const previewUrl = (id) => {
    if (!previews.has(id)) previews.set(id, renderRobloxTexture(id, 128).toDataURL('image/png'));
    return previews.get(id);
  };
  const content = `<div class="rbx-tex-modal">
    <div class="ai-security">
      ${icon('info', 15)}
      <p>Textures <strong>blanches sur fond transparent</strong> (256 × 256 px) : teintez-les dans Roblox avec <code>ParticleEmitter.Color</code>, <code>LightEmission</code> et <code>Transparency</code>. « Ajouter au projet » les place comme calque image pour les combiner ou les animer.</p>
    </div>
    <div class="rbx-tex-grid">
      ${ROBLOX_TEXTURES.map((t) => `<article class="rbx-tex-card" data-rbx-tex="${t.id}">
        <div class="rbx-tex-thumb"><img alt="Aperçu : ${escapeHtml(t.name)}" src="${previewUrl(t.id)}"></div>
        <div class="rbx-tex-info"><strong>${escapeHtml(t.name)}</strong><small>${escapeHtml(t.description)}</small></div>
        <div class="rbx-tex-actions">
          <button type="button" class="btn btn-primary btn-small" data-rbx-tex-add="${t.id}" title="Ajouter cette texture comme calque au projet VFX actif">${icon('plus', 13)}<span>Projet</span></button>
          <button type="button" class="btn btn-ghost btn-small" data-rbx-tex-dl="${t.id}" title="Télécharger le PNG 256 × 256">${icon('download', 13)}<span>PNG</span></button>
        </div>
      </article>`).join('')}
    </div>
  </div>`;
  openModal({
    title: 'Textures VFX pour Roblox',
    subtitle: '12 textures procédurales prêtes à téléverser comme images de particules dans Roblox.',
    size: 'lg',
    className: 'modal-rbx-textures',
    content,
    actions: [
      { label: 'Fermer', kind: 'ghost', onClick: (close) => close() },
      { label: 'Générer avec l’IA…', kind: 'ghost', id: 'rbx-textures-ai', icon: 'sparkles', onClick: () => {} },
      { label: 'Tout télécharger (.zip)', kind: 'primary', primary: true, id: 'rbx-textures-zip', icon: 'download', onClick: () => {} }
    ],
    onMount: (dialog) => {
      dialog.addEventListener('click', async (evt) => {
        const addBtn = evt.target.closest('[data-rbx-tex-add]');
        if (addBtn) {
          const tex = getRobloxTexture(addBtn.dataset.rbxTexAdd);
          if (!tex) return;
          if (typeof onAddToProject !== 'function') { toast('Ouvrez un projet VFX pour ajouter la texture.', 'info'); return; }
          try {
            onAddToProject(renderRobloxTexture(tex.id, 256), tex.name);
          } catch (err) {
            toast('Ajout impossible : ' + (err.message || 'erreur inconnue'), 'error');
          }
          return;
        }
        const dlBtn = evt.target.closest('[data-rbx-tex-dl]');
        if (dlBtn) {
          const tex = getRobloxTexture(dlBtn.dataset.rbxTexDl);
          if (!tex) return;
          try {
            const blob = await canvasToBlob(renderRobloxTexture(tex.id, 256));
            downloadBlob(blob, robloxTextureFilename(tex.id));
          } catch (err) {
            toast('Téléchargement impossible : ' + (err.message || 'erreur inconnue'), 'error');
          }
        }
      });
      dialog.querySelector('#rbx-textures-ai')?.addEventListener('click', () => {
        openAiGenerateDialog({
          context: 'roblox',
          onUse: (canvas, meta) => {
            if (typeof onAddToProject !== 'function') throw new Error('Ouvrez un projet VFX (ou créez un flipbook Roblox) pour ajouter la texture.');
            onAddToProject(canvas, meta.name);
          }
        });
      });
      dialog.querySelector('#rbx-textures-zip')?.addEventListener('click', async () => {
        const btn = dialog.querySelector('#rbx-textures-zip');
        if (btn) btn.disabled = true;
        try {
          const files = [];
          for (const tex of ROBLOX_TEXTURES) {
            const blob = await canvasToBlob(renderRobloxTexture(tex.id, 256));
            files.push({ name: robloxTextureFilename(tex.id), data: new Uint8Array(await blob.arrayBuffer()) });
          }
          downloadBlob(new Blob([buildZip(files)], { type: 'application/zip' }), 'atelier-textures-roblox.zip');
          toast('12 textures Roblox exportées en ZIP.', 'success');
        } catch (err) {
          toast('Export ZIP impossible : ' + (err.message || 'erreur inconnue'), 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    }
  });
}
