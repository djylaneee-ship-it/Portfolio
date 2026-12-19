// Dialogues IA d'Atelier : connexions Claude / ChatGPT et génération d'images ou de textures.
import { openModal, toast, escapeHtml } from '../ui.js';
import { icon } from '../icons.js';
import { createCanvas, sanitizeFilename, downloadBlob } from '../core.js';
import { store } from '../store.js';
import * as actions from '../actions.js';
import {
  AI_PROVIDERS, getAiProvider, normalizeAiSettings, configuredProviders, isProviderConfigured, pickAiProvider, AI_IMAGE_SIZES
} from './core.js';
import { loadAiSettings, saveAiSettings, clearAiSettings, testAiProvider, generateAiImage, canvasToPngBlob } from './client.js';

// Met à jour le bouton « IA » de la barre supérieure (pastille verte si au moins une clé est enregistrée).
export function updateAiIndicator() {
  const btn = document.getElementById('btn-ai');
  const dot = document.getElementById('ai-dot');
  const settings = loadAiSettings();
  const ids = configuredProviders(settings);
  if (dot) dot.classList.toggle('on', ids.length > 0);
  if (btn) {
    const names = ids.map((id) => getAiProvider(id).name).join(' + ');
    btn.title = ids.length
      ? 'IA : ' + names + ' connecté' + (ids.length > 1 ? 's' : '') + ' — modifier les connexions'
      : 'IA : connecter Claude ou ChatGPT';
    btn.setAttribute('aria-label', btn.title);
  }
}

function providerStatusHtml(provider, settings) {
  const on = isProviderConfigured(settings, provider.id);
  return on
    ? '<span class="ai-chip on">' + icon('check', 11) + ' Connecté</span>'
    : '<span class="ai-chip">Non connecté</span>';
}

// ---------------------------------------------------------------------------
// Connexions : clés personnelles OpenAI (ChatGPT) et Anthropic (Claude)
// ---------------------------------------------------------------------------
export function openAiSettingsDialog({ onSaved = null } = {}) {
  const settings = loadAiSettings();
  const cardHtml = (p) => {
    const cfg = settings[p.id];
    return `<section class="ai-settings-card" data-ai-settings-card="${p.id}">
      <header class="ai-settings-head">
        <span class="ai-logo ai-logo-${p.id}">${icon(p.id === 'openai' ? 'sparkles' : 'star', 16)}</span>
        <div class="ai-settings-title"><strong>${escapeHtml(p.name)}</strong><small>${escapeHtml(p.company)} — ${escapeHtml(p.description)}</small></div>
        <span class="ai-state" data-ai-saved-state="${p.id}">${providerStatusHtml(p, settings)}</span>
      </header>
      <div class="form-grid">
        <label class="field field-full"><span>Clé API ${escapeHtml(p.company)}</span>
          <input type="password" id="ai-${p.id}-key" value="${escapeHtml(cfg.apiKey)}" placeholder="${escapeHtml(p.keyHint)}" autocomplete="off" spellcheck="false">
        </label>
        <label class="field field-full"><span>${escapeHtml(p.modelLabel)}</span>
          <input type="text" id="ai-${p.id}-model" value="${escapeHtml(cfg.model)}" placeholder="${escapeHtml(p.defaultModel)}" autocomplete="off" spellcheck="false">
        </label>
      </div>
      <div class="ai-settings-foot">
        <button type="button" class="btn btn-ghost btn-small" data-ai-test="${p.id}">${icon('link', 13)}<span>Tester la connexion</span></button>
        <span class="ai-test-result" id="ai-test-${p.id}" role="status"></span>
        <a class="ai-key-link" href="${escapeHtml(p.keysUrl)}" target="_blank" rel="noopener">Obtenir une clé ↗</a>
      </div>
    </section>`;
  };
  const content = `<div class="ai-settings">
    <div class="ai-security">
      ${icon('info', 15)}
      <p>Les clés sont enregistrées <strong>uniquement dans ce navigateur, sur cet ordinateur</strong> et ne sont jamais envoyées à The Forge : chaque ami qui reçoit l’application saisit les siennes (Claude, ChatGPT, ou les deux). Les appels partent directement vers OpenAI ou Anthropic.</p>
    </div>
    ${AI_PROVIDERS.map(cardHtml).join('')}
    <label class="opt-check ai-reveal"><input type="checkbox" id="ai-reveal"><span>Afficher les clés saisies</span></label>
  </div>`;
  openModal({
    title: 'Connecter Claude & ChatGPT',
    subtitle: 'Chacun connecte son propre compte pour générer des images et des textures VFX.',
    size: 'lg',
    className: 'modal-ai-settings',
    content,
    actions: [
      { label: 'Effacer les clés', kind: 'ghost', id: 'ai-settings-clear', onClick: () => {} },
      { label: 'Fermer', kind: 'ghost', onClick: (close) => close() },
      {
        label: 'Enregistrer', kind: 'primary', primary: true, id: 'ai-settings-save',
        onClick: (close) => {
          const collect = () => {
            const out = { provider: settings.provider };
            for (const p of AI_PROVIDERS) {
              out[p.id] = {
                apiKey: document.getElementById('ai-' + p.id + '-key')?.value || '',
                model: document.getElementById('ai-' + p.id + '-model')?.value || ''
              };
            }
            return normalizeAiSettings(out);
          };
          const saved = saveAiSettings(collect());
          updateAiIndicator();
          toast(configuredProviders(saved).length ? 'Connexions IA enregistrées sur cet ordinateur.' : 'Clés effacées : aucune IA connectée.', 'success');
          close();
          onSaved?.(saved);
        }
      }
    ],
    onMount: (dialog, close) => {
      const collect = () => {
        const out = { provider: settings.provider };
        for (const p of AI_PROVIDERS) {
          out[p.id] = {
            apiKey: dialog.querySelector('#ai-' + p.id + '-key')?.value || '',
            model: dialog.querySelector('#ai-' + p.id + '-model')?.value || ''
          };
        }
        return normalizeAiSettings(out);
      };
      dialog.querySelector('#ai-reveal')?.addEventListener('change', (evt) => {
        for (const p of AI_PROVIDERS) {
          const input = dialog.querySelector('#ai-' + p.id + '-key');
          if (input) input.type = evt.target.checked ? 'text' : 'password';
        }
      });
      dialog.querySelectorAll('[data-ai-test]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const providerId = btn.dataset.aiTest;
          const provider = getAiProvider(providerId);
          const resultEl = dialog.querySelector('#ai-test-' + providerId);
          const current = collect();
          if (!current[providerId].apiKey) {
            resultEl.textContent = 'Saisissez d’abord une clé.';
            resultEl.className = 'ai-test-result err';
            return;
          }
          btn.disabled = true;
          resultEl.textContent = 'Test en cours…';
          resultEl.className = 'ai-test-result';
          try {
            await testAiProvider(providerId, current);
            resultEl.textContent = 'Connexion OK';
            resultEl.className = 'ai-test-result ok';
          } catch (err) {
            resultEl.textContent = err.message || 'Échec du test';
            resultEl.className = 'ai-test-result err';
          } finally {
            btn.disabled = false;
          }
        });
      });
      dialog.querySelector('#ai-settings-clear')?.addEventListener('click', () => {
        clearAiSettings();
        for (const p of AI_PROVIDERS) {
          const keyEl = dialog.querySelector('#ai-' + p.id + '-key');
          const modelEl = dialog.querySelector('#ai-' + p.id + '-model');
          if (keyEl) keyEl.value = '';
          if (modelEl) modelEl.value = p.defaultModel;
          const stateEl = dialog.querySelector('[data-ai-saved-state="' + p.id + '"]');
          if (stateEl) stateEl.innerHTML = providerStatusHtml(p, normalizeAiSettings(null));
        }
        updateAiIndicator();
        toast('Clés IA effacées de cet ordinateur.', 'info');
      });
      // Le bouton « Effacer » ne ferme pas la fenêtre.
      dialog.querySelector('#ai-settings-clear')?.setAttribute('type', 'button');
    }
  });
}

// ---------------------------------------------------------------------------
// Génération d'image / de texture VFX
// ---------------------------------------------------------------------------
function addCanvasToImageEditor(canvas, name) {
  const doc = store.doc;
  if (!doc) {
    const blank = actions.createBlankDocument({ name: name + '.atelier', width: canvas.width, height: canvas.height, background: null });
    blank.layers[0].canvas = canvas;
    blank.layers[0].name = name;
    blank.activeLayerId = blank.layers[0].id;
    store.addDoc(blank);
    blank.commit('IA : ' + name);
    return blank;
  }
  const scale = Math.min(1, doc.width / canvas.width, doc.height / canvas.height);
  const dw = canvas.width * scale;
  const dh = canvas.height * scale;
  const c = createCanvas(doc.width, doc.height);
  c.getContext('2d').drawImage(canvas, (doc.width - dw) / 2, (doc.height - dh) / 2, dw, dh);
  const layer = actions.makeLayer({ name, canvas: c });
  actions.insertAboveActive(doc, layer);
  doc.activeLayerId = layer.id;
  doc.commit('IA : ' + name);
  store.refresh('ai');
  return doc;
}

const PROMPT_CHIPS = {
  image: ['Paysage montagneux au lever du soleil', 'Portrait stylisé cyberpunk', 'Affiche abstraite géométrique'],
  vfx: ['Explosion d’énergie violette et cyan', 'Volute de fumée douce', 'Éclair bleu électrique', 'Slash néon rose', 'Étoile scintillante dorée', 'Cercle magique arcanique']
};

function providerPickHtml(provider, settings, selected) {
  const on = isProviderConfigured(settings, provider.id);
  const cfg = settings[provider.id];
  return `<button type="button" class="ai-provider-pick${selected ? ' active' : ''}${on ? '' : ' off'}" data-ai-provider="${provider.id}" aria-pressed="${selected}">
    <span class="ai-logo ai-logo-${provider.id}">${icon(provider.id === 'openai' ? 'sparkles' : 'star', 15)}</span>
    <span class="ai-provider-pick-text">
      <strong>${escapeHtml(provider.name)}</strong>
      <small>${on ? escapeHtml(cfg.model) : 'Non connecté — cliquez pour configurer'}</small>
    </span>
    ${on ? '<span class="ai-chip on">' + icon('check', 11) + ' Connecté</span>' : '<span class="ai-chip">Configurer</span>'}
  </button>`;
}

export function openAiGenerateDialog({ context = 'image', onUse = null, initialPrompt = '' } = {}) {
  const textureContext = context !== 'image';
  const chips = PROMPT_CHIPS[textureContext ? 'vfx' : 'image'];
  const content = `<div class="ai-gen">
    <div class="ai-provider-grid" id="ai-gen-providers"></div>
    <div class="ai-gen-row">
      <label class="field field-full"><span>Description de l’image</span>
        <textarea id="ai-prompt" rows="3" maxlength="1200" placeholder="Décrivez l’image à générer…" data-autofocus>${escapeHtml(initialPrompt)}</textarea>
      </label>
    </div>
    <div class="ai-chips" id="ai-chips">${chips.map((c) => `<button type="button" class="ai-chip-btn" data-ai-chip="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('')}</div>
    <div class="ai-gen-options">
      <label class="field"><span>Taille (côté carré)</span><select id="ai-size">${AI_IMAGE_SIZES.map((s) => `<option value="${s}"${s === 512 ? ' selected' : ''}>${s} × ${s} px</option>`).join('')}</select></label>
      <label class="opt-check ai-keyblack" title="Transforme le fond noir en transparence : utile si le modèle ne produit pas de fond transparent."><input type="checkbox" id="ai-keyblack"><span>Détourer un fond noir</span></label>
    </div>
    <p class="form-help">${textureContext
      ? 'Pour une texture VFX (particule ou flipbook Roblox), décrivez un élément unique et centré. ChatGPT produit un PNG (fond transparent avec les modèles gpt-image) ; Claude rédige un SVG qu’The Forge transforme en PNG transparent.'
      : 'ChatGPT produit un PNG (fond transparent avec les modèles gpt-image) ; Claude rédige un SVG transformé en PNG par The Forge.'}</p>
    <div class="ai-busy" id="ai-busy" hidden>${icon('refresh', 14)}<span id="ai-busy-text">Génération en cours…</span></div>
    <div class="ai-error" id="ai-error" hidden></div>
    <div class="ai-result" id="ai-result" hidden>
      <div class="ai-result-preview"><canvas id="ai-preview" width="256" height="256"></canvas></div>
      <div class="ai-result-side">
        <strong>Image prête</strong>
        <p class="ai-result-meta" id="ai-result-meta"></p>
        <p class="ai-result-prompt" id="ai-result-prompt"></p>
        <div class="ai-result-actions">
          <button type="button" class="btn btn-primary btn-small" id="ai-use">${icon('plus', 14)}<span>${textureContext ? 'Ajouter au projet' : 'Ajouter comme calque'}</span></button>
          <button type="button" class="btn btn-ghost btn-small" id="ai-download">${icon('download', 14)}<span>Télécharger PNG</span></button>
        </div>
      </div>
    </div>
  </div>`;
  openModal({
    title: textureContext ? 'Générer une texture VFX avec l’IA' : 'Générer une image avec l’IA',
    subtitle: 'Choisissez votre fournisseur : chaque clé reste sur cet ordinateur.',
    size: 'lg',
    className: 'modal-ai-gen',
    content,
    actions: [
      { label: 'Fermer', kind: 'ghost', onClick: (close) => close() },
      { label: 'Générer l’image', kind: 'primary', primary: true, id: 'ai-generate', icon: 'sparkles', onClick: () => {} }
    ],
    onMount: (dialog, close) => {
      let settings = loadAiSettings();
      let selectedProvider = pickAiProvider(settings, context === 'image' ? null : 'openai');
      let generated = null;
      const providersEl = dialog.querySelector('#ai-gen-providers');
      const promptEl = dialog.querySelector('#ai-prompt');
      const sizeEl = dialog.querySelector('#ai-size');
      const keyBlackEl = dialog.querySelector('#ai-keyblack');
      const busyEl = dialog.querySelector('#ai-busy');
      const busyText = dialog.querySelector('#ai-busy-text');
      const errorEl = dialog.querySelector('#ai-error');
      const resultEl = dialog.querySelector('#ai-result');
      const previewCanvas = dialog.querySelector('#ai-preview');
      const metaEl = dialog.querySelector('#ai-result-meta');
      const promptOutEl = dialog.querySelector('#ai-result-prompt');
      const generateBtn = dialog.querySelector('#ai-generate');
      const useBtn = dialog.querySelector('#ai-use');
      const downloadBtn = dialog.querySelector('#ai-download');

      const showError = (message) => { errorEl.textContent = message; errorEl.hidden = false; };
      const hideError = () => { errorEl.hidden = true; errorEl.textContent = ''; };

      const renderProviders = () => {
        providersEl.innerHTML = AI_PROVIDERS.map((p) => providerPickHtml(p, settings, p.id === selectedProvider)).join('');
        const notice = dialog.querySelector('#ai-gen-notice');
        if (notice) notice.remove();
        if (!configuredProviders(settings).length) {
          const box = document.createElement('div');
          box.className = 'ai-gen-notice';
          box.id = 'ai-gen-notice';
          box.innerHTML = '<span>Aucune IA connectée pour l’instant. Ajoutez une clé ChatGPT ou Claude : elle reste sur cet ordinateur.</span><button type="button" class="btn btn-ghost btn-small" data-ai-open-settings>' + icon('link', 13) + '<span>Connecter une IA…</span></button>';
          providersEl.after(box);
        }
      };
      const refreshAfterSettings = (preferred = null) => {
        settings = loadAiSettings();
        if (preferred && isProviderConfigured(settings, preferred)) selectedProvider = preferred;
        else selectedProvider = pickAiProvider(settings, selectedProvider);
        renderProviders();
      };
      renderProviders();

      providersEl.addEventListener('click', (evt) => {
        const card = evt.target.closest('[data-ai-provider]');
        if (!card) return;
        const id = card.dataset.aiProvider;
        if (isProviderConfigured(settings, id)) {
          selectedProvider = id;
          hideError();
          renderProviders();
        } else {
          openAiSettingsDialog({ onSaved: () => refreshAfterSettings(id) });
        }
      });
      dialog.addEventListener('click', (evt) => {
        if (evt.target.closest('[data-ai-open-settings]')) openAiSettingsDialog({ onSaved: () => refreshAfterSettings(selectedProvider) });
        const chip = evt.target.closest('[data-ai-chip]');
        if (chip) { promptEl.value = chip.dataset.aiChip; promptEl.focus(); }
      });

      const busy = (on) => {
        busyEl.hidden = !on;
        generateBtn.disabled = on;
        if (on) {
          const p = getAiProvider(selectedProvider);
          const s = normalizeAiSettings(settings);
          busyText.textContent = 'Génération avec ' + p.name + ' (' + s[selectedProvider].model + ')…';
        }
      };

      const drawPreview = (source) => {
        const ctx = previewCanvas.getContext('2d');
        ctx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, 0, 0, previewCanvas.width, previewCanvas.height);
      };

      const runGenerate = async () => {
        hideError();
        const prompt = promptEl.value.trim();
        if (!prompt) { showError('Décrivez l’image à générer.'); promptEl.focus(); return; }
        settings = loadAiSettings();
        if (!isProviderConfigured(settings, selectedProvider)) { showError('Ce fournisseur n’est pas connecté : ajoutez une clé.'); return; }
        busy(true);
        try {
          const res = await generateAiImage({
            provider: selectedProvider, settings, prompt,
            size: Number(sizeEl.value) || 512, context, keyBlack: keyBlackEl.checked
          });
          generated = res;
          drawPreview(res.canvas);
          const info = getAiProvider(res.provider);
          const seconds = Math.max(0.1, res.ms / 1000).toFixed(1).replace('.', ',');
          metaEl.textContent = info.name + ' · ' + res.model + ' · ' + res.canvas.width + ' × ' + res.canvas.height + ' px · ' + seconds + ' s';
          promptOutEl.textContent = '« ' + res.prompt + ' »';
          resultEl.hidden = false;
        } catch (err) {
          console.error('[The Forge] génération IA impossible', err);
          showError(err.message || 'Génération impossible.');
        } finally {
          busy(false);
        }
      };

      generateBtn.addEventListener('click', runGenerate);
      promptEl.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter' && (evt.ctrlKey || evt.metaKey)) { evt.preventDefault(); runGenerate(); }
      });

      const fileNameFor = () => {
        const source = generated?.prompt || 'image-ia';
        const short = source.length > 40 ? source.slice(0, 40) : source;
        return 'atelier-ia-' + sanitizeFilename(short, 'image');
      };

      useBtn.addEventListener('click', () => {
        if (!generated) return;
        const prompt = generated.prompt || 'image IA';
        const short = prompt.length > 26 ? prompt.slice(0, 26).trimEnd() + '…' : prompt;
        const name = 'IA · ' + short;
        try {
          if (typeof onUse === 'function') onUse(generated.canvas, { name, prompt, provider: generated.provider });
          else { addCanvasToImageEditor(generated.canvas, name); toast('Image ajoutée comme calque.', 'success'); }
          close();
        } catch (err) {
          showError(err.message || 'Ajout impossible.');
        }
      });

      downloadBtn.addEventListener('click', async () => {
        if (!generated) return;
        try {
          const blob = await canvasToPngBlob(generated.canvas);
          downloadBlob(blob, fileNameFor() + '.png');
        } catch (err) {
          showError(err.message || 'Téléchargement impossible.');
        }
      });
    }
  });
}
