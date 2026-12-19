// IA d'Atelier : logique pure (sans DOM) pour Claude (Anthropic) et ChatGPT (OpenAI).
// Chaque utilisateur saisit ses propres clés : elles sont stockées dans son navigateur et
// servent uniquement à appeler directement l'API du fournisseur choisi.

export const AI_STORAGE_KEY = 'atelier.ai.v1';
export const ANTHROPIC_VERSION = '2023-06-01';
export const AI_IMAGE_SIZES = [256, 512, 1024];

export const AI_PROVIDERS = [
  {
    id: 'openai', name: 'ChatGPT', company: 'OpenAI', modelLabel: 'Modèle d’images',
    defaultModel: 'gpt-image-2.5-flare', keysUrl: 'https://platform.openai.com/api-keys',
    keyHint: 'sk-…', description: 'Génère des images PNG (fond transparent avec les modèles gpt-image).'
  },
  {
    id: 'anthropic', name: 'Claude', company: 'Anthropic', modelLabel: 'Modèle Claude',
    defaultModel: 'claude-sonnet-5-5', keysUrl: 'https://console.anthropic.com/settings/keys',
    keyHint: 'sk-ant-…', description: 'Rédige une image vectorielle SVG, transformée en PNG transparent par The Forge.'
  }
];

export function getAiProvider(id) {
  return AI_PROVIDERS.find((p) => p.id === id) || AI_PROVIDERS[0];
}

export function normalizeAiSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const openai = src.openai && typeof src.openai === 'object' ? src.openai : {};
  const anthropic = src.anthropic && typeof src.anthropic === 'object' ? src.anthropic : {};
  return {
    provider: src.provider === 'anthropic' ? 'anthropic' : 'openai',
    openai: {
      apiKey: String(openai.apiKey || '').trim(),
      model: String(openai.model || '').trim() || 'gpt-image-2.5-flare'
    },
    anthropic: {
      apiKey: String(anthropic.apiKey || '').trim(),
      model: String(anthropic.model || '').trim() || 'claude-sonnet-5-5'
    }
  };
}

export function isProviderConfigured(settings, provider) {
  const s = normalizeAiSettings(settings);
  return Boolean(s[provider] && s[provider].apiKey);
}

export function configuredProviders(settings) {
  const s = normalizeAiSettings(settings);
  return AI_PROVIDERS.filter((p) => isProviderConfigured(s, p.id)).map((p) => p.id);
}

export function pickAiProvider(settings, preferred = null) {
  const s = normalizeAiSettings(settings);
  if (preferred && isProviderConfigured(s, preferred)) return preferred;
  if (isProviderConfigured(s, s.provider)) return s.provider;
  return configuredProviders(s)[0] || s.provider;
}

// Style ajouté aux invites de textures VFX (particules et flipbooks).
export function enhanceImagePrompt({ prompt, context = 'image' } = {}) {
  const base = String(prompt || '').trim();
  if (context === 'image' || !base || /fond transparent/i.test(base)) return base;
  return base + '. Texture de particule VFX pour jeu vidéo, élément unique centré, fond transparent, lumineux et lisible à petite taille, sans texte ni cadre.';
}

// ---------------------------------------------------------------------------
// OpenAI (ChatGPT) — POST /v1/images/generations
// ---------------------------------------------------------------------------
export function buildOpenAiImageRequest({ model = 'gpt-image-2.5-flare', prompt, size = '1024x1024' } = {}) {
  const body = { model, prompt: String(prompt || '').trim(), n: 1, size };
  if (/^gpt-image/i.test(model)) {
    body.background = 'transparent';
    body.output_format = 'png';
  } else if (/dall-e/i.test(model)) {
    body.response_format = 'b64_json';
  }
  return body;
}

export function parseOpenAiImageResponse(json) {
  if (json && json.error) throw new Error(json.error.message || 'Erreur renvoyée par OpenAI.');
  const item = json && Array.isArray(json.data) ? json.data[0] : null;
  if (!item) throw new Error('Réponse OpenAI sans image.');
  if (item.b64_json) return { dataUrl: 'data:image/png;base64,' + item.b64_json, url: null };
  if (item.url) return { dataUrl: null, url: item.url };
  throw new Error('Réponse OpenAI sans image exploitable.');
}

// ---------------------------------------------------------------------------
// Anthropic (Claude) — POST /v1/messages : Claude rédige un SVG, Atelier le rasterise.
// ---------------------------------------------------------------------------
export function buildAnthropicHeaders(apiKey) {
  return {
    'content-type': 'application/json',
    'x-api-key': String(apiKey || '').trim(),
    'anthropic-version': ANTHROPIC_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true'
  };
}

export function buildAnthropicSvgPrompt({ prompt, context = 'vfx' } = {}) {
  const subject = String(prompt || '').trim();
  const texture = context === 'image'
    ? ''
    : 'La texture est destinée à un effet visuel de jeu vidéo (particule ou flipbook Roblox).';
  return [
    'Tu es illustrateur de textures VFX et d’icônes de jeu vidéo.',
    'Génère une image sous forme d’UN SEUL élément SVG autonome. Réponds uniquement par le code SVG, sans texte autour ni balises Markdown.',
    'Contraintes : racine <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">, fond transparent (aucun rectangle de fond plein), sujet unique centré et occupant environ 85 % du cadre, formes vectorielles nettes, dégradés et lueurs autorisés, pas de texte, pas de filigrane.',
    texture,
    'Sujet : ' + subject
  ].filter(Boolean).join(' ');
}

export function buildAnthropicRequest({ model = 'claude-sonnet-5-5', prompt, context = 'vfx', maxTokens = 8000 } = {}) {
  return {
    model,
    max_tokens: maxTokens,
    messages: [{ role: 'user', content: buildAnthropicSvgPrompt({ prompt, context }) }]
  };
}

export function parseAnthropicText(json) {
  if (json && json.error) throw new Error(json.error.message || 'Erreur renvoyée par Anthropic.');
  const blocks = json && Array.isArray(json.content) ? json.content : [];
  const text = blocks.filter((b) => b && b.type === 'text').map((b) => b.text || '').join('\n').trim();
  if (!text) throw new Error('Réponse Claude vide.');
  return text;
}

export function extractSvgFromReply(text) {
  const raw = String(text || '').replace(/```(?:svg|xml|html)?/gi, '').replace(/```/g, '').trim();
  const start = raw.search(/<svg[\s>]/i);
  const end = raw.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < 0 || end < start) throw new Error('Claude n’a pas renvoyé de SVG exploitable. Reformulez la demande ou réessayez.');
  let svg = raw.slice(start, end + 6);
  if (!/\sxmlns\s*=/.test(svg)) svg = svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/\sviewBox\s*=/.test(svg)) svg = svg.replace(/<svg\b/i, '<svg viewBox="0 0 512 512"');
  if (!/\swidth\s*=/.test(svg) && !/\sheight\s*=/.test(svg)) svg = svg.replace(/<svg\b/i, '<svg width="512" height="512"');
  return svg;
}

// Détoure un fond noir : l'alpha suit la luminosité et la couleur est « démixée » du noir,
// pour éviter les halos sombres une fois la texture teintée dans Roblox.
export function applyBlackKeyToRgba(data) {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const m = Math.max(r, g, b);
    if (m === 0) { data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = 0; continue; }
    data[i] = Math.min(255, Math.round((r * 255) / m));
    data[i + 1] = Math.min(255, Math.round((g * 255) / m));
    data[i + 2] = Math.min(255, Math.round((b * 255) / m));
    data[i + 3] = Math.round((data[i + 3] * m) / 255);
  }
  return data;
}
