// IA d'Atelier : stockage local des clés, appels réseau (OpenAI / Anthropic) et rasterisation.
import { createCanvas, loadImageFromUrl, clamp } from '../core.js';
import {
  AI_STORAGE_KEY, normalizeAiSettings, getAiProvider, enhanceImagePrompt,
  buildOpenAiImageRequest, parseOpenAiImageResponse, buildAnthropicHeaders, buildAnthropicRequest,
  parseAnthropicText, extractSvgFromReply, applyBlackKeyToRgba
} from './core.js';

export function loadAiSettings() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(AI_STORAGE_KEY) : null;
    return normalizeAiSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeAiSettings(null);
  }
}

export function saveAiSettings(settings) {
  const normalized = normalizeAiSettings(settings);
  try { localStorage.setItem(AI_STORAGE_KEY, JSON.stringify(normalized)); } catch { /* stockage indisponible */ }
  return normalized;
}

export function clearAiSettings() {
  try { localStorage.removeItem(AI_STORAGE_KEY); } catch { /* stockage indisponible */ }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readProviderError(res, providerName) {
  let detail = '';
  try {
    const json = await res.json();
    detail = json?.error?.message || json?.message || '';
  } catch { /* corps illisible */ }
  if (res.status === 401) return new Error(providerName + ' a refusé la clé API (401). Vérifiez la clé saisie dans « Connecter Claude / ChatGPT ».');
  if (res.status === 403) return new Error(providerName + ' a refusé la requête (403) : ' + (detail || 'clé sans accès au modèle choisi.'));
  if (res.status === 429) return new Error(providerName + ' : quota ou limite de débit atteint (429). ' + (detail || 'Réessayez dans un instant.'));
  return new Error(providerName + ' a renvoyé une erreur ' + res.status + (detail ? ' : ' + detail : '.'));
}

function networkError(err, providerName) {
  if (err && err.name === 'AbortError') return new Error(providerName + ' n’a pas répondu à temps. Réessayez.');
  return new Error('Connexion à ' + providerName + ' impossible. Vérifiez votre accès Internet puis réessayez.');
}

// Vérifie une clé sans consommer de crédit (liste des modèles).
export async function testAiProvider(providerId, settings) {
  const s = normalizeAiSettings(settings);
  const cfg = s[providerId];
  const provider = getAiProvider(providerId);
  if (!cfg.apiKey) throw new Error('Saisissez d’abord une clé ' + provider.company + '.');
  try {
    let res;
    if (providerId === 'anthropic') {
      res = await fetchWithTimeout('https://api.anthropic.com/v1/models?limit=1', {
        headers: buildAnthropicHeaders(cfg.apiKey)
      });
    } else {
      res = await fetchWithTimeout('https://api.openai.com/v1/models', {
        headers: { Authorization: 'Bearer ' + cfg.apiKey }
      });
    }
    if (!res.ok) throw await readProviderError(res, provider.company);
    const json = await res.json().catch(() => ({}));
    return { ok: true, models: Array.isArray(json.data) ? json.data.length : 0 };
  } catch (err) {
    if (err && (err.name === 'AbortError' || err instanceof TypeError)) throw networkError(err, provider.company);
    throw err;
  }
}

function fitImageToSquare(img, width, height, size, background = null) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, size, size); }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const srcRatio = width / Math.max(1, height);
  if (Math.abs(srcRatio - 1) < 0.01) {
    ctx.drawImage(img, 0, 0, size, size);
  } else if (srcRatio > 1) {
    const dw = size * srcRatio;
    ctx.drawImage(img, (size - dw) / 2, 0, dw, size);
  } else {
    const dh = size / srcRatio;
    ctx.drawImage(img, 0, (size - dh) / 2, size, dh);
  }
  return canvas;
}

export async function generateAiImage({ provider = 'openai', settings = null, prompt = '', size = 512, context = 'vfx', keyBlack = false } = {}) {
  const providerId = provider === 'anthropic' ? 'anthropic' : 'openai';
  const s = normalizeAiSettings(settings || loadAiSettings());
  const cfg = s[providerId];
  const info = getAiProvider(providerId);
  if (!cfg.apiKey) throw new Error('Aucune clé ' + info.company + ' configurée. Ouvrez « Connecter Claude / ChatGPT » pour ajouter la vôtre.');
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) throw new Error('Décrivez l’image à générer.');
  const targetSize = clamp(Math.round(Number(size) || 512), 128, 1024);
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let canvas;
  try {
    if (providerId === 'openai') {
      const res = await fetchWithTimeout('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + cfg.apiKey },
        body: JSON.stringify(buildOpenAiImageRequest({ model: cfg.model, prompt: enhanceImagePrompt({ prompt: cleanPrompt, context }) }))
      }, 180000);
      if (!res.ok) throw await readProviderError(res, info.company);
      const parsed = parseOpenAiImageResponse(await res.json());
      let src = parsed.dataUrl;
      let objectUrl = null;
      if (!src && parsed.url) {
        const imgRes = await fetchWithTimeout(parsed.url, {}, 60000);
        if (!imgRes.ok) throw new Error('Téléchargement de l’image OpenAI impossible (' + imgRes.status + ').');
        objectUrl = URL.createObjectURL(await imgRes.blob());
        src = objectUrl;
      }
      let img;
      try { img = await loadImageFromUrl(src); } finally { if (objectUrl) URL.revokeObjectURL(objectUrl); }
      canvas = fitImageToSquare(img, img.naturalWidth || img.width, img.naturalHeight || img.height, targetSize);
    } else {
      const res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: buildAnthropicHeaders(cfg.apiKey),
        body: JSON.stringify(buildAnthropicRequest({ model: cfg.model, prompt: cleanPrompt, context }))
      }, 180000);
      if (!res.ok) throw await readProviderError(res, info.company);
      const svg = extractSvgFromReply(parseAnthropicText(await res.json()));
      const svgUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      let img;
      try { img = await loadImageFromUrl(svgUrl); } finally { URL.revokeObjectURL(svgUrl); }
      canvas = fitImageToSquare(img, img.naturalWidth || img.width, img.naturalHeight || img.height, targetSize);
    }
  } catch (err) {
    if (err && (err.name === 'AbortError' || err instanceof TypeError)) throw networkError(err, info.company);
    throw err;
  }
  if (keyBlack) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    applyBlackKeyToRgba(image.data);
    ctx.putImageData(image, 0, 0);
  }
  const elapsed = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started);
  return { canvas, provider: providerId, model: cfg.model, ms: elapsed, prompt: cleanPrompt };
}

export function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Encodage PNG impossible.'))), 'image/png');
  });
}
