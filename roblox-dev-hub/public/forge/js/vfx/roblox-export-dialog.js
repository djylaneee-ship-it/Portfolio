// Dialogue d'export du mode VFX Roblox : flipbook PNG + script Luau pour ParticleEmitter,
// avec les autres formats du VFX Studio (feuille de sprites, GIF, séquence PNG, WebM, image).
import { openModal, toast, escapeHtml } from '../ui.js';
import { icon } from '../icons.js';
import { createCanvas, formatBytes, downloadBlob, sanitizeFilename } from '../core.js';
import { renderProjectToCanvas } from './render.js';
import { exportVfxGif, exportVfxSpriteSheet, exportVfxPngSequence, exportVfxWebm, exportVfxFramePng, exportVfxRobloxFlipbook } from './export.js';
import {
  ROBLOX_GRIDS, ROBLOX_SHEET_SIZES, ROBLOX_FLIPBOOK_MODES,
  planRobloxFlipbook, mapCellToFrame, buildRobloxLuau, getRobloxGrid, getRobloxFlipbookMode, gridForFrameCount
} from './roblox.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function openVfxRobloxExportDialog(project, options = {}) {
  const formats = [
    { id: 'roblox', label: 'Flipbook Roblox', hint: 'PNG + script Luau · ParticleEmitter' },
    { id: 'spritesheet', label: 'Feuille de sprites', hint: 'PNG + JSON · moteurs de jeu' },
    { id: 'gif', label: 'GIF animé', hint: 'Aperçu et partage' },
    { id: 'pngseq', label: 'Séquence PNG', hint: 'Archive ZIP image par image' },
    { id: 'webm', label: 'Vidéo WebM', hint: 'Enregistrement en temps réel' },
    { id: 'frame', label: 'Image actuelle', hint: 'PNG de l’image affichée' }
  ];
  let format = options.format && formats.some((f) => f.id === options.format) ? options.format : 'roblox';
  let scale = 1;
  let columns = 0;
  let loop = true;
  let background = null;
  let bgTouched = false;
  let rbxGrid = options.grid || gridForFrameCount(project.frameCount);
  let rbxSheet = Number(options.sheetSize) || 1024;
  let rbxMode = options.mode || 'oneshot';
  let rbxStartRandom = Boolean(options.startRandom);
  let rbxAsset = options.assetId || '';
  if (!ROBLOX_SHEET_SIZES.includes(rbxSheet)) rbxSheet = 1024;
  if (!ROBLOX_GRIDS.some((g) => g.id === rbxGrid)) rbxGrid = '4x4';
  if (!ROBLOX_FLIPBOOK_MODES.some((m) => m.id === rbxMode)) rbxMode = 'oneshot';
  const baseNameSafe = sanitizeFilename(project.projectName || project.name || 'vfx', 'vfx');
  let previewTimer = 0;
  const stopTimer = () => { if (previewTimer) { clearInterval(previewTimer); previewTimer = 0; } };
  const notes = {
    roblox: 'PNG carré à fond transparent (recommandé) + script Luau. Téléversez l’image dans Roblox (Tableau de bord > Créations > Assets > Importer une image), renseignez son identifiant ci-dessus, puis collez le script sous un Attachment ou un BasePart.',
    spritesheet: 'Le PNG regroupe toutes les images en grille ; un fichier JSON accompagne le téléchargement (positions, taille des images, cadence).',
    gif: 'Le GIF est limité à 256 couleurs par image ; choisissez un fond opaque pour un rendu optimal.',
    pngseq: 'Chaque image est exportée en PNG dans une archive ZIP (nom_001.png, nom_002.png…).',
    webm: 'Le WebM est enregistré en temps réel, à la cadence du projet. Durée : ' + (project.frameCount / project.fps).toFixed(1).replace('.', ',') + ' s.',
    frame: 'Exporte uniquement l’image affichée dans le studio.'
  };
  const content = `
    <div class="export-layout vfx-export-layout">
      <div class="export-preview-wrap"><div class="export-preview" id="vfx-export-preview"></div><p class="form-help" id="vfx-export-dims"></p></div>
      <div class="export-settings">
        <div class="field"><span>Format</span><div class="format-grid vfx-format-grid" id="vfx-export-formats">${formats.map((f) => `<button type="button" class="format-card${f.id === format ? ' active' : ''}" data-vfx-format="${f.id}"><strong>${f.label}</strong><small>${f.hint}</small></button>`).join('')}</div></div>
        <div class="rbx-export-block" id="vfx-rbx-options">
          <div class="vfx-export-row">
            <label class="field"><span>Grille Roblox</span><select id="vfx-rbx-grid">${ROBLOX_GRIDS.map((g) => `<option value="${g.id}"${g.id === rbxGrid ? ' selected' : ''}>Grille ${g.label} · ${g.imagesLabel}</option>`).join('')}</select></label>
            <label class="field"><span>Taille de la feuille</span><select id="vfx-rbx-sheet">${ROBLOX_SHEET_SIZES.map((s) => `<option value="${s}"${s === rbxSheet ? ' selected' : ''}>${s} × ${s} px${s === 1024 ? ' (recommandé)' : ''}</option>`).join('')}</select></label>
          </div>
          <div class="vfx-export-row">
            <label class="field"><span>Mode de lecture Roblox</span><select id="vfx-rbx-mode">${ROBLOX_FLIPBOOK_MODES.map((m) => `<option value="${m.id}"${m.id === rbxMode ? ' selected' : ''}>${m.label} (${m.roblox})</option>`).join('')}</select></label>
            <label class="field"><span>ID de l’image Roblox</span><input type="text" id="vfx-rbx-asset" value="${escapeHtml(rbxAsset)}" placeholder="1234567890 ou rbxassetid://…" autocomplete="off" spellcheck="false"></label>
          </div>
          <label class="opt-check rbx-random-check"><input type="checkbox" id="vfx-rbx-starterandom"${rbxStartRandom ? ' checked' : ''}><span>Démarrage aléatoire (<code>FlipbookStartRandom</code>)</span></label>
          <div class="rbx-luau-head">
            <span class="field-label">Script Luau pour ParticleEmitter</span>
            <button type="button" class="btn btn-ghost btn-small" id="vfx-rbx-copy">${icon('copy', 13)}<span>Copier le code</span></button>
          </div>
          <textarea class="rbx-luau" id="vfx-rbx-luau" rows="13" readonly spellcheck="false" aria-label="Script Luau du flipbook Roblox"></textarea>
          <p class="form-help" id="vfx-rbx-help"></p>
        </div>
        <div class="vfx-export-row">
          <label class="field" id="vfx-export-scale-field"><span>Échelle</span><select id="vfx-export-scale"><option value="0.5">50 %</option><option value="1" selected>100 %</option><option value="2">200 %</option><option value="3">300 %</option></select></label>
          <label class="field" id="vfx-export-cols-field"><span>Colonnes</span><div class="input-unit"><input type="number" id="vfx-export-cols" min="0" max="64" step="1" value="0" title="0 = disposition automatique"><span>auto</span></div></label>
        </div>
        <div class="vfx-export-row">
          <label class="field"><span>Fond</span><select id="vfx-export-bg"><option value="">Transparent</option><option value="#101318">Encre (noir bleuté)</option><option value="#000000">Noir</option><option value="#ffffff">Blanc</option></select></label>
          <label class="opt-check vfx-export-loop" id="vfx-export-loop-field"><input type="checkbox" id="vfx-export-loop" checked><span>Lecture en boucle</span></label>
        </div>
        <div class="export-note" id="vfx-export-note"></div>
      </div>
    </div>`;
  openModal({
    title: 'Exporter le projet VFX',
    subtitle: 'Flipbook Roblox (PNG + Luau), feuille de sprites, GIF animé, séquence PNG, WebM ou image seule.',
    size: 'lg',
    className: 'modal-vfx-export',
    content,
    actions: [
      { label: 'Annuler', kind: 'ghost', onClick: (close) => close() },
      {
        label: 'Exporter', kind: 'primary', primary: true, id: 'vfx-export-confirm', icon: 'download', onClick: async (close) => {
          const btn = document.getElementById('vfx-export-confirm');
          const noteEl = document.getElementById('vfx-export-note');
          if (btn) btn.disabled = true;
          const progress = (done, total) => { if (noteEl) noteEl.textContent = 'Export en cours… ' + done + ' / ' + total + ' images'; };
          try {
            if (format === 'roblox') {
              if (btn) btn.innerHTML = 'Export…';
              const res = await exportVfxRobloxFlipbook(project, { grid: rbxGrid, sheetSize: rbxSheet, mode: rbxMode, fps: project.fps, startRandom: rbxStartRandom, assetId: rbxAsset, background }, progress);
              downloadBlob(res.pngBlob, res.fileName);
              await sleep(400);
              downloadBlob(new Blob([res.luau], { type: 'text/plain;charset=utf-8' }), res.luauName);
              toast('Flipbook Roblox exporté : ' + res.layout.sheetSize + ' × ' + res.layout.sheetSize + ' px, grille ' + res.layout.cols + ' × ' + res.layout.rows + ' + script Luau (' + formatBytes(res.pngBlob.size) + ').', 'success');
            } else if (format === 'spritesheet') {
              if (btn) btn.innerHTML = 'Export…';
              const res = await exportVfxSpriteSheet(project, { scale, columns, background }, progress);
              downloadBlob(res.pngBlob, baseNameSafe + '-spritesheet.png');
              await sleep(400);
              downloadBlob(new Blob([res.jsonText], { type: 'application/json' }), baseNameSafe + '-spritesheet.json');
              toast('Feuille de sprites exportée : ' + res.layout.cols + ' × ' + res.layout.rows + ' cases (' + formatBytes(res.pngBlob.size) + ').', 'success');
            } else if (format === 'gif') {
              const blob = await exportVfxGif(project, { scale, loop, background }, progress);
              downloadBlob(blob, baseNameSafe + '.gif');
              toast('GIF animé exporté (' + formatBytes(blob.size) + ').', 'success');
            } else if (format === 'pngseq') {
              const blob = await exportVfxPngSequence(project, { scale, background }, progress);
              downloadBlob(blob, baseNameSafe + '-images.zip');
              toast('Séquence PNG exportée (' + formatBytes(blob.size) + ').', 'success');
            } else if (format === 'webm') {
              const blob = await exportVfxWebm(project, { scale, background }, progress);
              downloadBlob(blob, baseNameSafe + '.webm');
              toast('Vidéo WebM exportée (' + formatBytes(blob.size) + ').', 'success');
            } else {
              const blob = await exportVfxFramePng(project, project.currentFrame, { scale });
              downloadBlob(blob, baseNameSafe + '-image-' + String(project.currentFrame + 1).padStart(2, '0') + '.png');
              toast('Image ' + (project.currentFrame + 1) + ' exportée en PNG.', 'success');
            }
            close();
          } catch (err) {
            console.error('[VFX] export impossible', err);
            toast('Export impossible : ' + (err.message || 'erreur inconnue'), 'error');
            if (noteEl) noteEl.textContent = 'L’export a échoué.';
            if (btn) { btn.disabled = false; btn.innerHTML = 'Exporter'; }
          }
        }
      }
    ],
    onClose: () => stopTimer(),
    onMount: (dialog) => {
      const preview = dialog.querySelector('#vfx-export-preview');
      const dims = dialog.querySelector('#vfx-export-dims');
      const note = dialog.querySelector('#vfx-export-note');
      const scaleField = dialog.querySelector('#vfx-export-scale-field');
      const scaleEl = dialog.querySelector('#vfx-export-scale');
      const colsField = dialog.querySelector('#vfx-export-cols-field');
      const colsEl = dialog.querySelector('#vfx-export-cols');
      const bgEl = dialog.querySelector('#vfx-export-bg');
      const loopField = dialog.querySelector('#vfx-export-loop-field');
      const loopEl = dialog.querySelector('#vfx-export-loop');
      const rbxBlock = dialog.querySelector('#vfx-rbx-options');
      const rbxGridEl = dialog.querySelector('#vfx-rbx-grid');
      const rbxSheetEl = dialog.querySelector('#vfx-rbx-sheet');
      const rbxModeEl = dialog.querySelector('#vfx-rbx-mode');
      const rbxRandomEl = dialog.querySelector('#vfx-rbx-starterandom');
      const rbxAssetEl = dialog.querySelector('#vfx-rbx-asset');
      const rbxLuauEl = dialog.querySelector('#vfx-rbx-luau');
      const rbxHelpEl = dialog.querySelector('#vfx-rbx-help');

      const updateRobloxCode = () => {
        const plan = planRobloxFlipbook({ grid: rbxGrid, sheetSize: rbxSheet, frameCount: project.frameCount });
        const g = getRobloxGrid(plan.gridId);
        const m = getRobloxFlipbookMode(rbxMode);
        rbxLuauEl.value = buildRobloxLuau({
          projectName: project.projectName || project.name,
          grid: plan.gridId, sheetSize: plan.sheetSize, fps: project.fps,
          mode: rbxMode, startRandom: rbxStartRandom, assetId: rbxAsset
        });
        rbxHelpEl.textContent = plan.cells + ' images · grille ' + g.label + ' (' + g.layout + ') · cases ' + plan.cellWidth + ' × ' + plan.cellHeight + ' px · mode ' + m.label + ' · ' + Math.min(30, project.fps) + ' i/s dans Roblox.';
        return plan;
      };

      const update = () => {
        stopTimer();
        const isRoblox = format === 'roblox';
        rbxBlock.hidden = !isRoblox;
        scaleField.hidden = isRoblox;
        scaleEl.disabled = isRoblox;
        colsField.hidden = format !== 'spritesheet';
        loopField.hidden = format !== 'gif';
        note.textContent = notes[format] || '';
        if (isRoblox) {
          const plan = updateRobloxCode();
          dims.textContent = plan.cells + ' images · grille ' + plan.cols + ' × ' + plan.rows + ' · feuille ' + plan.sheetSize + ' × ' + plan.sheetSize + ' px · cases ' + plan.cellWidth + ' px';
          const pw = 236;
          const ph = Math.max(1, Math.round(pw * project.height / project.width));
          const canvas = createCanvas(pw, ph);
          canvas.style.maxWidth = '100%';
          canvas.style.maxHeight = '100%';
          canvas.style.width = 'auto';
          canvas.style.height = 'auto';
          preview.innerHTML = '';
          preview.append(canvas);
          let cell = 0;
          const cells = plan.cells;
          const draw = () => {
            const frame = mapCellToFrame(cell, cells, project.frameCount);
            const frameCanvas = renderProjectToCanvas(project, frame, { scale: pw / project.width });
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, pw, ph);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(frameCanvas, 0, 0, pw, ph);
            cell = (cell + 1) % cells;
          };
          draw();
          previewTimer = setInterval(draw, Math.max(33, 1000 / Math.min(30, project.fps)));
          return;
        }
        const previewCanvas = renderProjectToCanvas(project, project.currentFrame, { scale: Math.min(1, 320 / Math.max(project.width, project.height)) });
        previewCanvas.style.maxWidth = '100%';
        previewCanvas.style.maxHeight = '100%';
        previewCanvas.style.width = 'auto';
        previewCanvas.style.height = 'auto';
        preview.innerHTML = '';
        preview.append(previewCanvas);
        const outW = Math.round(project.width * scale);
        const outH = Math.round(project.height * scale);
        const dur = (project.frameCount / project.fps).toFixed(1).replace('.', ',');
        dims.textContent = project.frameCount + ' images · ' + project.fps + ' IPS · ' + dur + ' s · ' + outW + ' × ' + outH + ' px';
      };

      dialog.querySelector('#vfx-export-formats').addEventListener('click', (evt) => {
        const card = evt.target.closest('[data-vfx-format]');
        if (!card) return;
        format = card.dataset.vfxFormat;
        dialog.querySelectorAll('[data-vfx-format]').forEach((c) => c.classList.toggle('active', c === card));
        if (!bgTouched) { background = format === 'gif' || format === 'webm' ? '#101318' : null; bgEl.value = background || ''; }
        update();
      });
      scaleEl.addEventListener('change', () => { scale = Number(scaleEl.value); update(); });
      colsEl.addEventListener('input', () => { columns = Math.max(0, Math.round(Number(colsEl.value) || 0)); });
      bgEl.addEventListener('change', () => { bgTouched = true; background = bgEl.value || null; });
      loopEl.addEventListener('change', () => { loop = loopEl.checked; });
      rbxGridEl.addEventListener('change', () => { rbxGrid = rbxGridEl.value; update(); });
      rbxSheetEl.addEventListener('change', () => { rbxSheet = Number(rbxSheetEl.value) || 1024; update(); });
      rbxModeEl.addEventListener('change', () => { rbxMode = rbxModeEl.value; updateRobloxCode(); });
      rbxRandomEl.addEventListener('change', () => { rbxStartRandom = rbxRandomEl.checked; updateRobloxCode(); });
      rbxAssetEl.addEventListener('input', () => { rbxAsset = rbxAssetEl.value; updateRobloxCode(); });
      dialog.querySelector('#vfx-rbx-copy').addEventListener('click', async () => {
        const code = rbxLuauEl.value;
        let copied = false;
        try { await navigator.clipboard.writeText(code); copied = true; } catch { /* presse-papiers refusé */ }
        if (!copied) {
          try { rbxLuauEl.focus(); rbxLuauEl.select(); copied = document.execCommand('copy'); } catch { copied = false; }
        }
        toast(copied ? 'Code Luau copié dans le presse-papiers.' : 'Copie automatique impossible : sélectionnez le code puis Ctrl+C.', copied ? 'success' : 'info');
      });
      update();
    }
  });
}
