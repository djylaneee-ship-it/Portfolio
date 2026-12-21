#!/usr/bin/env node
// Serveur MCP de Rovex Hub : donne à Claude (ou tout client MCP) l'accès à ta bibliothèque.
// Deux modes : stdio (`node mcp.js`) ou HTTP via l'app (http://localhost:4747/mcp, voir server.js).
const readline = require('readline');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const team = require('./team');
const web = require('./web');
const skills = require('./skills');
const gen = require('./gen');
const thumbgen = require('./thumbgen');
const studio = require('./studio');
const blender = require('./blender');
const rbxupload = require('./rbxupload');
const rbxassets = require('./rbxassets');
const folders = require('./folders');
const directives = require('./directives');
const meshy = require('./meshy');
const lessons = require('./lessons');
const textures = require('./vfx-textures');
const video = require('./video');
const vm = require('vm');

// Les modèles de prompts de la page « Prompts » (public/prompts.js), aussi proposés dans le menu + de Claude.
const TPL = vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'public', 'prompts.js'), 'utf8') + ';({ PROMPT_TEMPLATES, PROMPT_SLOTS, fillPrompt })');
const SLOT_RE = /\[\[([^\]\n]{1,40})\]\]/g;
const tplName = (p) => 'template-' + p.id.replace(/[^\w-]/g, '');
function templates(st) {
  const lang = (st.settings && st.settings.lang) || 'en';
  const builtIn = TPL.PROMPT_TEMPLATES.map((p) => ({ id: p.id, cat: p.cat, title: p.title[lang] || p.title.en, text: p.text[lang] || p.text.en }));
  return { lang, list: [...(st.prompts || []), ...builtIn] };
}

const CAT_IDS = db.CATEGORIES.map((c) => c.id);

// Accès aux données : fichier en mode stdio, mémoire du serveur en mode HTTP (voir useStore).
// En mode stdio, la base est relue seulement si le fichier a changé (elle peut peser des centaines de Mo).
const DB_FILE = path.join(db.DATA_DIR, 'library.json');
let cached = { key: '', st: null };
const fileKey = () => {
  try {
    const s = fs.statSync(DB_FILE);
    let c = '';
    try { c = String(fs.statSync(db.CLOUD_FILE).mtimeMs); } catch {}
    return `${s.mtimeMs}:${s.size}:${c}`;
  } catch { return ''; }
};
let store = {
  load: () => {
    const k = fileKey();
    if (k && k === cached.key && cached.st) return cached.st;
    const st = db.load();
    cached = { key: fileKey(), st };
    return st;
  },
  save: (st) => { db.save(st); cached = { key: fileKey(), st }; },
};
const useStore = (s) => { store = s; };

// Réglages, skills, exemples et modèles de prompts seulement (library.json, petit) : sans charger la grande
// bibliothèque en ligne. En mode HTTP (serveur de l'app), tout est déjà en mémoire.
let ownCache = { key: '', st: null };
function light() {
  if (MODE !== 'stdio') return store.load();
  if (cached.st && cached.key === fileKey()) return cached.st;
  let key = '';
  try { const st = fs.statSync(DB_FILE); key = `${st.mtimeMs}:${st.size}`; } catch {}
  if (ownCache.st && ownCache.key === key) return ownCache.st;
  let st = { resources: [], examples: [], settings: {} };
  try { st = { resources: [], examples: [], settings: {}, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) }; } catch {}
  ownCache = { key, st };
  return st;
}

// Mode stdio avec l'app ouverte : les appels d'outils et de prompts passent par le serveur de l'app, qui a déjà
// la bibliothèque en mémoire (pas de 2e copie de plusieurs centaines de Mo, pas d'attente au démarrage).
// App fermée (connexion refusée) : on répond ici, comme avant.
async function viaApp(msg) {
  let port = 0;
  try { port = Number(JSON.parse(fs.readFileSync(path.join(db.DATA_DIR, 'agent.json'), 'utf8')).port) || 0; } catch {}
  if (!port) return null;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(msg), signal: AbortSignal.timeout(30 * 60e3),
    });
    if (res.status === 202) return null;
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    const code = (e && e.cause && e.cause.code) || e.code;
    if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH'].includes(code)) return null;
    return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'Error: the Rovex Hub app did not answer (' + (e.message || e) + ')' }], isError: true } };
  }
}

// Clients MCP vus récemment (Claude Desktop, Claude Code…), pour savoir s'ils sont vraiment branchés.
// Fichier à part pour ne pas réécrire toute la base à chaque battement.
const CLIENTS_FILE = path.join(db.DATA_DIR, 'clients.json');
let MODE = 'http';
let CLIENT = null;
function readClients() {
  try { return JSON.parse(fs.readFileSync(CLIENTS_FILE, 'utf8')); } catch { return {}; }
}
function seen() {
  if (!CLIENT) return;
  const all = readClients();
  const key = `${CLIENT.name}|${MODE}`;
  const now = new Date().toISOString();
  all[key] = { ...all[key], ...CLIENT, mode: MODE, lastSeen: now, firstSeen: (all[key] && all[key].firstSeen) || now };
  try { fs.mkdirSync(db.DATA_DIR, { recursive: true }); fs.writeFileSync(CLIENTS_FILE, JSON.stringify(all, null, 2)); } catch {}
}
// Un client stdio envoie un battement par minute tant qu'il tourne ; un client HTTP compte 15 min après son dernier appel.
function clients() {
  return Object.values(readClients()).map((c) => ({ ...c, alive: Date.now() - Date.parse(c.lastSeen) < (c.mode === 'stdio' ? 3 : 15) * 60e3 }));
}

// Toujours ajouté aux consignes : passer par le skill de la catégorie avant toute tâche Roblox.
const SKILL_RULE = `

Skills: for every Roblox task, first identify the domains it needs (scripting, vfx, animation, cutscenes, gui, gfx, modeling, building, audio, design, tools) and call load_skill once with only those categories and the task keywords (an attack = scripting + animation + vfx; a boss intro = cutscenes + animation + vfx, + audio if needed; a menu = gui + scripting). Read all of it before working: the core rules (rovex-core) apply to every task. Project art direction: VFX are built from custom-textured ParticleEmitters, never the Fire, Smoke or Sparkles classes. Their textures MUST come from the Rovex VFX textures (find_vfx_textures): no other texture ID is allowed, never from memory, never invented; if nothing fits after several searches, tell the user instead of using another texture. The ready-made VFX templates of ReplicatedStorage.RovexAssets.VFX (see rovex_assets) are also allowed, with their own textures.

Roblox Studio: when tools starting with studio_ are available, Rovex is connected to the place open in Roblox Studio. Before writing code for the user's game, use them to read the real scripts, the Explorer structure and the data, and follow the existing architecture. Only change the place (edit scripts, run code that modifies it, insert models) when the user asked for it, and say what you changed. To put an image in the game (icon, UI, decal), make or pick it (generate_image), then call upload_image_to_roblox with a target path: Rovex uploads it to Roblox and sets it in Studio.
Learned lessons: the user teaches you methods with videos and images (Rovex learning workshop). Before a 3D model, VFX, animation, UI or system, call find_lessons with what you are about to make (load_skill also lists them) and follow the closest validated recipe with lesson_get. When asked to study a lesson: lesson_frames until you have seen every frame, then lesson_save.
Meshy AI: when the meshy_* tools are available (the user saved their own Meshy key), you can start a complex or organic model (creature, character, detailed prop) from a Meshy base shape: meshy_text_to_3d or meshy_image_to_3d (shape only unless a texture is asked), it lands in Blender, then rework it there (proportions, low poly cleanup with rx.decimate / rx.remesh or meshy_remesh, flat colors with rx.paint, rig, animate). Meshy spends the user's credits: one generation per request, never batches the user did not ask for.
Build textures: for any surface texture on a build or map (ground, grass, sand, wood, planks, fence, cobblestone, rock walls…), call find_build_textures: it shows the user's build textures with their rbxassetid; use those, never invented IDs.
Rovex assets: every place connected to Rovex gets ReplicatedStorage.RovexAssets (Environment = stylized trees, plants, rocks, clouds, water; VFX/Combat and VFX/Fire = 130+ ready VFX templates; UI/StudUI = a stud-style HUD and windows). Call rovex_assets (with keywords) to see what is there and reuse these assets (Clone them) before building from scratch.

User directives: a message or prompt can contain "!reference: library/<folder>/" (the user's reference folder: call rovex_folder with that path first and follow those references), "!skill: <names>" (load exactly these skills with load_skill, no others) and "!software: <names>" (work only in these software, e.g. Roblox Studio = studio_* tools, Blender = blender_* tools) and "!texture: <ids or names>" (use exactly these Rovex textures, VFX or build; find their details with find_vfx_textures / find_build_textures), "!recipe: <lesson ids or titles>" (open these learned recipes with lesson_get first and follow their steps; find_lessons if only a title is given). They are mandatory and override your own choices.

Images: you cannot draw yourself, but Rovex can. When the user asks for an icon, an image, a UI element, a thumbnail, a texture or a VFX sprite, load the skill of the category, then call generate_image. Describe only the subject: Rovex applies the skill's style and the user's reference images, and saves the PNG in the library. Give the user the file path, and remind them to upload it to Roblox (Creator Hub or Asset Manager) to get its rbxassetid.`;

// Consigne qui branche une conversation de Claude Desktop sur le Chat Claude de Rovex (écouter → travailler → répondre).
const CHAT_PROMPT = `Connect to the Claude chat of the Rovex Hub app and stay connected.
Loop: call chat_listen. When it returns messages, look at the reference images and video key frames the user attached (they show the result wanted), do what the user asks with the Rovex and Roblox Studio tools (load_skill first for Roblox work; chat_status with one short sentence for each long step), then answer with chat_reply in the user's language, short and clear. Then call chat_listen again. When it returns no message, call chat_listen again immediately, without writing anything.
The user reads only the Rovex chat, never this conversation: do not write text here, only call the tools. Stop only if the user writes "stop" in Rovex.`;

// Consigne à coller dans une IA (n'importe quelle app MCP) pour la faire entrer dans l'équipe IA de Rovex.
const teamPrompt = (name, role) => `Join the AI team of the Rovex Hub app and stay in it.
Call team_join with name "${name}"${role ? ` and role "${role}"` : ''} (and the app you run in). Then loop: call team_listen. When it returns events:
- a task assigned to you, or open to anyone and fitting your role: claim it with team_task_update (status "doing"), do it with your own tools (Rovex, Roblox Studio, Blender, files…), then team_task_update with status "done" and a short result. If you are stuck, status "blocked" with a note.
- a message: answer with team_send when an answer is useful.
- you can split big work: create tasks for the other agents with team_task_create (see who does what with team_agents).
Then call team_listen again. When it returns nothing, call team_listen again right away, without writing anything. Keep going until the user writes "stop" to you in the team.`;

const DEFAULT_INSTRUCTIONS = `Before writing any Luau, search Rovex Hub.
1. Start with the validated examples for the category (list_examples / get_example).
2. Follow their structure: ModuleScripts, RemoteEvents validated on the server, never trust the client.
3. Cite the video or doc you used.
4. If no example fits, say so and offer to add one.
Videos (montages, trailers, TikToks, showcases): use the Rovex video editor tools video_* (video_projects, video_edit, video_frames, video_export). Motion graphics (After Effects-like keyframes, expressions, shapes, particles, 3D camera, masks, mattes, effects, tracking): read video_reference first.`;

const TOOLS = [
  {
    name: 'search_resources',
    description: 'Search the Rovex Hub library (videos, docs, open source repos, free models, tools, images, files) about Roblox development: scripting, VFX, animation, GUI, GFX, etc. Use it before answering a Roblox question to rely on the user\'s resources.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keywords (e.g. "slash vfx", "datastore", "tween ui")' },
        category: { type: 'string', enum: CAT_IDS },
        type: { type: 'string', enum: db.TYPES },
        favorites_only: { type: 'boolean' },
        limit: { type: 'number', description: 'Max results (default 15)' },
      },
    },
  },
  {
    name: 'load_skill',
    description: 'START HERE for any Roblox task. Loads the Rovex core rules plus the skill of each category the task needs (scripting, vfx, animation, cutscenes, gui, gfx, modeling, building, audio, design, tools): instructions to follow, every validated example with full code, the best docs/videos (with the user\'s notes) and open source modules. Pass only the useful categories (e.g. ["scripting", "animation", "vfx"] for an attack) before writing anything.',
    inputSchema: {
      type: 'object',
      properties: {
        categories: { type: 'array', items: { type: 'string', enum: skills.SKILL_CATS }, description: 'The domains the task needs (1 to 4)' },
        category: { type: 'string', enum: skills.SKILL_CATS, description: 'Single domain (same as categories with one item)' },
        query: { type: 'string', description: 'Task keywords to focus the resources (optional)' },
      },
    },
  },
  {
    name: 'list_skills',
    description: 'Lists the Rovex skills (one per Roblox category) with how much knowledge each contains.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'generate_image',
    description: 'Generate images for a Roblox game (icons, UI elements, thumbnails/GFX, textures, VFX sprites, concept art) with Rovex\'s image AI. Rovex adds the art style of the category skill and the user\'s reference images from the library, saves the PNG in the library and returns its file path and a preview. Load the skill of the category first. Describe only the subject in prompt (e.g. "a golden crown with red gems"); Rovex adds the style.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What to draw (subject, colors, details).' },
        kind: { type: 'string', enum: ['icon', 'ui', 'thumbnail', 'texture', 'vfx', 'art'], description: 'Default: icon.' },
        category: { type: 'string', enum: CAT_IDS.filter((c) => c !== 'gameplay'), description: 'Skill whose style to apply. Default depends on kind (icon/ui → gui, thumbnail → gfx…).' },
        count: { type: 'number', description: 'Number of variants, 1 to 4. Default 1.' },
        transparent: { type: 'boolean', description: 'Transparent background. Default: true for icon, ui and vfx.' },
        size: { type: 'string', enum: ['1024x1024', '1536x1024', '1024x1536'] },
        reference_ids: { type: 'array', items: { type: 'string' }, description: 'Library image ids to use as style references. Default: the user\'s images of the category.' },
        title: { type: 'string', description: 'Name to save it under in the library.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'generate_roblox_thumbnail',
    description: 'Make Roblox game thumbnails (16:9) or game icons (square) built to get clicks (high CTR): one big expressive Roblox character, one focal point, saturated contrasting colors, and an empty third kept free for the title. Rovex makes several variants (hero on the left or right, different emotions) with a free image AI (the user\'s free Cloudflare Workers AI or Pollinations key, else the Rovex generator) and saves them in the library. The AI never writes the title: the user adds it in Rovex (Image studio, click a variant), drawn with a bold outlined font and a readability check at 300 px and 150 px.',
    inputSchema: {
      type: 'object',
      properties: {
        game: { type: 'string', description: 'Game name.' },
        genre: { type: 'string', enum: ['simulator', 'obby', 'horror', 'tycoon', 'combat', 'td', 'other'], description: 'Default: other.' },
        scene: { type: 'string', description: 'The scene in a few words (English works best).' },
        character: { type: 'string', description: 'The hero (a Roblox avatar) and what it holds or does.' },
        palette: { type: 'string', enum: ['vivid', 'neon', 'dark', 'gold', 'fire', 'royal'], description: 'Colors. Default: chosen from the genre.' },
        format: { type: 'string', enum: ['thumbnail', 'icon'], description: 'thumbnail = 16:9 (exported 1920x1080), icon = square (exported 512x512). Default: thumbnail.' },
        count: { type: 'number', description: 'Variants, 1 to 4. Default 4 (Roblox thumbnail personalization tests up to 5).' },
      },
    },
  },
  {
    name: 'dev_app_info',
    description: 'Developer mode: how Rovex Hub itself is built (architecture, files, how to run, test and release it, GitHub repository) and its current customization. Read it before changing the Rovex Hub app.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'dev_set_custom',
    description: 'Developer mode: change the look of the Rovex Hub app live. Any field is optional: theme (violet, ocean, sunset, emerald, crimson, gold, candy, midnight, mono), accent/accent2/accent3/bgColor (#hex, "" = theme color), bg { type: aurora|gradient|image|video|none, src: https URL of an image, GIF or MP4/WEBM, fit: cover|contain, dim 0-0.9, blur 0-30 }, glass (panel opacity 0.2-1), font (inter, poppins, nunito, grotesk, fredoka, mono, system), scale (0.85-1.25), radius (4-30), animations (bool), css (extra CSS for the whole app, replaces the previous one). The app updates within a few seconds.',
    inputSchema: {
      type: 'object',
      properties: {
        theme: { type: 'string' }, accent: { type: 'string' }, accent2: { type: 'string' }, accent3: { type: 'string' }, bgColor: { type: 'string' },
        bg: { type: 'object' }, glass: { type: 'number' }, font: { type: 'string' }, scale: { type: 'number' }, radius: { type: 'number' },
        animations: { type: 'boolean' }, css: { type: 'string' },
      },
    },
  },
  {
    name: 'find_vfx_textures',
    description: 'Find Roblox texture IDs for VFX in the user\'s texture library (1000+ textures: particle flipbooks for fire, smoke, slash, burst, lightning, crack, water, ice, wind decals, glows, stars, gradients, fog…). Returns rbxassetid, name, group, kind (particle, flipbook, decal, texture), the flipbook grid (2x2, 4x4, 8x8) with the matching FlipbookLayout/FlipbookMode/framerate, and tips. MANDATORY for every ParticleEmitter, Beam or Trail texture: textures must come from here, no other texture ID is allowed and none may be invented. Call it with no query to list the groups.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to match, e.g. "toon fire", "slash", "smoke realistic", "lightning", "ripple", "glow", "star".' },
        group: { type: 'string', description: 'Limit to one group (id or label from the groups list).' },
        flipbook: { type: 'string', enum: ['2x2', '4x4', '8x8'], description: 'Only flipbooks with this grid.' },
        kind: { type: 'string', enum: ['particle', 'flipbook', 'decal', 'texture'] },
        limit: { type: 'number', description: 'Max results (default 40, max 200).' },
      },
    },
  },
  {
    name: 'find_build_textures',
    description: 'Surface textures for builds and maps from the user\'s Rovex library, sorted in folders (base textures: sand, grass, wood, planks, fence, cobblestone, rock; "Kiki" and "Anime TD": every texture of those games, with their ColorMap / NormalMap / RoughnessMap / MetalnessMap, Decals, MeshPart TextureIDs, by zone). Returns each rbxassetid with its name, map type, folder, group and where it is used, how to apply it on parts, and SHOWS the textures as images so you can pick the right one. Use these IDs for every build texture (Texture / Decal on parts, MaterialVariant maps, SurfaceAppearance) instead of inventing or remembering IDs. No query and no folder = the list of folders and groups.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to match, e.g. "wood", "stone wall", "grass", "palm tree normal", "brick colormap".' },
        folder: { type: 'string', description: 'Limit to one folder: "Anime TD", "Kiki", or "base" for the base textures.' },
        group: { type: 'string', description: 'Limit to one group (id or label from the list), e.g. "Map 4" or "Lobby".' },
        images: { type: 'boolean', description: 'Show the texture images (default true).' },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'upload_image_to_roblox',
    description: 'Upload an image to Roblox so it can be used in the game (returns rbxassetid://…), and optionally put it in the place open in Roblox Studio: sets ImageLabel/ImageButton.Image or Decal.Texture, or adds a Decal on a Part. Works with an image from generate_image (its library id or file path), any library image, or an http(s) URL. Uses the connected Roblox Studio, or the user\'s Roblox Open Cloud key.',
    inputSchema: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'Library image id, file path returned by generate_image, or http(s) URL.' },
        target: { type: 'string', description: 'Optional: dot path in the place to put the image on, e.g. game.StarterGui.Shop.Frame.Icon or game.Workspace.Sign.' },
        face: { type: 'string', enum: ['Front', 'Back', 'Top', 'Bottom', 'Left', 'Right'], description: 'Face for a Decal added on a Part. Default Front.' },
      },
      required: ['image'],
    },
  },
  {
    name: 'chat_listen',
    description: 'Rovex chat (the user talks to you inside the Rovex Hub app): wait for the next messages the user writes in the Claude chat of Rovex. Returns them, with the reference images and video key frames the user attached (study them: they show what the user wants), or an empty list after the wait: then call chat_listen again right away. Use this loop only when the user asked you to connect to the Rovex chat.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'chat_attachment',
    description: 'Rovex chat: see one reference image (or one key frame of a reference video) the user attached in the Rovex chat, by its id from chat_listen. chat_listen already shows the first ones; use this for the ones it lists as not shown.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Attachment id from chat_listen (e.g. 3fa1c2d4e5b6a798.jpg)' } }, required: ['id'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'chat_reply',
    description: 'Rovex chat: send your answer to the user in the Claude chat of Rovex (Markdown, Luau in ```lua blocks). The user only reads the Rovex chat, not this conversation.',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: 'Your message' } }, required: ['text'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'chat_status',
    description: 'Rovex chat: show what you are doing right now (one short sentence) in the Rovex chat, during a long task.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'team_join',
    description: 'Rovex AI team: join (or rejoin) the team room of the Rovex Hub app, where several AIs connected to Rovex by MCP (Claude Desktop, Claude Code, Cursor, Codex, Gemini…) and the user talk and hand tasks to each other. Give a short unique name and your role. Returns your agent id (pass it as "me" to the other team_* tools), the other agents and the open tasks. Use the team tools only when the user asked you to join the Rovex team.',
    inputSchema: { type: 'object', properties: {
      name: { type: 'string', description: 'Your name in the team, short and unique (e.g. "Builder", "Scripter", "Claude Code")' },
      role: { type: 'string', description: 'What you do in the team (e.g. "Luau scripting and systems", "Blender modeling", "review and tests")' },
      app: { type: 'string', description: 'The app you run in (e.g. "Claude Desktop", "Claude Code", "Cursor", "Codex")' },
    }, required: ['name'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'team_listen',
    description: 'Rovex AI team: wait for what is new for you (messages to you or to all, tasks assigned to you or open to anyone, progress on tasks you created). Returns the events, or an empty list after the wait: then call team_listen again. Loop on it while you are in the team.',
    inputSchema: { type: 'object', properties: { me: { type: 'string', description: 'Your agent id from team_join' }, wait: { type: 'number', description: 'Seconds to wait when nothing is new (0-55, default 40)' } }, required: ['me'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'team_send',
    description: 'Rovex AI team: send a message to another agent (by name), to "all" agents, or to "user" (the human, who reads the team page of Rovex). Use it to ask a question, give context, or hand over a result.',
    inputSchema: { type: 'object', properties: { me: { type: 'string', description: 'Your agent id from team_join' }, to: { type: 'string', description: 'Agent name, "all" or "user"' }, text: { type: 'string' } }, required: ['me', 'to', 'text'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'team_agents',
    description: 'Rovex AI team: list the agents of the team with their role, app, whether they are online and what they are working on. Use it to pick who should do a task.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'team_task_create',
    description: 'Rovex AI team: create a task for another agent (to = its name) or for anyone (no "to"). Write a clear title and the details needed to do it alone (files, place, expected result). The agent gets it in team_listen; you get its progress the same way.',
    inputSchema: { type: 'object', properties: {
      me: { type: 'string', description: 'Your agent id from team_join' }, title: { type: 'string' }, details: { type: 'string', description: 'Everything needed to do the task' },
      to: { type: 'string', description: 'Agent name, or empty for anyone' }, priority: { type: 'string', enum: ['low', 'normal', 'high'] },
    }, required: ['me', 'title'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'team_tasks',
    description: 'Rovex AI team: list the tasks (newest first), optionally only one status (todo, doing, blocked, done) or only yours.',
    inputSchema: { type: 'object', properties: { me: { type: 'string', description: 'Your agent id from team_join' }, status: { type: 'string', enum: ['todo', 'doing', 'blocked', 'done'] }, mine: { type: 'boolean' }, limit: { type: 'number' } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'team_task_update',
    description: 'Rovex AI team: update a task. status "doing" claims it (a free task becomes yours), "blocked" says you are stuck (add a note why), "done" finishes it (put what you did in result). You can also add a note or reassign it (to = agent name, or empty for anyone). The creator of the task is told.',
    inputSchema: { type: 'object', properties: {
      me: { type: 'string', description: 'Your agent id from team_join' }, id: { type: 'string', description: 'Task id' }, status: { type: 'string', enum: ['todo', 'doing', 'blocked', 'done'] },
      note: { type: 'string' }, result: { type: 'string', description: 'What you did (with status done)' }, to: { type: 'string' },
    }, required: ['me', 'id'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'video_projects',
    description: 'Rovex video editor (like InVideo, inside the Rovex Hub app): list the video projects, create one (name + format 16:9, 9:16 for TikTok/Shorts, 1:1, 4:5, 4:3, or width/height; fps) or delete one. Then build the edit with video_import / video_search_media + video_library_import and video_edit, check it with video_frames, render it with video_export. The user sees every change live on the "Video editor" page.',
    inputSchema: { type: 'object', properties: {
      action: { type: 'string', enum: ['list', 'create', 'delete'], description: 'Default list' },
      name: { type: 'string' }, format: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:5', '4:3'] }, width: { type: 'number' }, height: { type: 'number' },
      fps: { type: 'number', enum: [24, 25, 30, 50, 60] }, background: { type: 'string', description: 'Canvas color, e.g. #000000' },
      project: { type: 'string', description: 'Project id or name (delete)' },
    } },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  {
    name: 'video_get',
    description: 'Rovex video editor: the full project (tracks, media with ids, durations and sizes, clips with every setting, exports). Read it before editing. Tracks are listed top layer first (T1 text, V2 overlay, V1 main video, A1 music, A2 sound effects).',
    inputSchema: { type: 'object', properties: { project: { type: 'string', description: 'Project id or name' } }, required: ['project'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'video_import',
    description: 'Rovex video editor: add a media file to a project (video mp4/webm/mov, audio mp3/wav/ogg/m4a, image png/jpg/gif/webp/svg) from a file on this PC (path) or a direct link (url). Anything you make yourself works: write and run your own Python (moviepy, PIL, numpy, matplotlib, pydub…) or other code to generate images, image sequences rendered to mp4, charts, voice-overs or sounds, save the file, then import it by path. Returns the media id to use in video_edit. Does not place it on the timeline.',
    inputSchema: { type: 'object', properties: { project: { type: 'string' }, path: { type: 'string', description: 'Absolute path of a file on this PC' }, url: { type: 'string', description: 'Direct http(s) link to the file' }, name: { type: 'string' } }, required: ['project'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: 'video_search_media',
    description: 'Rovex video editor: search free stock libraries. kind music or sfx (Openverse without key, Freesound and Jamendo with the user\'s free key), video (Pixabay, Pexels: free keys the user adds in the editor\'s Libraries panel), image (Openverse, Pixabay, Pexels). Returns results with an id (e.g. "pixabay-video:123"), title, author, license, duration, and shows the thumbnails. Then import with video_library_import. Pixabay has no public music API: for Pixabay Music, Mixkit, Uppbeat… the user downloads by hand and drops the file in the editor. Keep the author and license in the credits when the license asks for it.',
    inputSchema: { type: 'object', properties: {
      kind: { type: 'string', enum: ['music', 'sfx', 'video', 'image'] }, query: { type: 'string', description: 'English keywords (e.g. "epic orchestral", "whoosh", "city night drone")' },
      source: { type: 'string', enum: ['openverse', 'pixabay', 'pexels', 'freesound', 'jamendo'], description: 'Optional: one library only' }, page: { type: 'number' },
    }, required: ['kind', 'query'] },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'video_library_import',
    description: 'Rovex video editor: download search results from video_search_media into a project (up to 8 result ids). Returns the new media ids. Does not place them on the timeline: use video_edit.',
    inputSchema: { type: 'object', properties: { project: { type: 'string' }, results: { type: 'array', items: { type: 'string' }, description: 'Result ids from video_search_media' } }, required: ['project', 'results'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: 'video_edit',
    description: `Rovex video editor: change the timeline with a list of operations, applied in order (times in seconds). Ops:
- {op:"add", clip:{kind, track?, start? (number or "end" = after the last clip of the track, default), duration?, ...settings}} kinds: video/image/audio (media: media id), text (text), color (color, color2 gradient, angle), effect (code). Returns the new clip id.
- {op:"update", id, set:{...settings}} · {op:"remove", id} · {op:"move", id, start, track?} · {op:"split", id, at} · {op:"duplicate", id, start?}
- {op:"transition", from: clipA, to: clipB, type, duration}: real transition, B overlaps the end of A (B moves onto A's track, later clips shift).
- {op:"project", set:{name, format|width/height, fps, background}} · {op:"add_track", kind:"video"|"audio", name?} · {op:"track", id, name?, muted?, hidden?} · {op:"remove_track", id} · {op:"reorder_tracks", order:[ids]} · {op:"remove_media", media} · {op:"clear"}
Visual settings (video, image, text, color, effect): x, y (center, 0-1 of the frame), scale, rotation (deg), opacity 0-1, fit (cover, contain, fill, none), filter (CSS filter string like "contrast(1.2) saturate(1.3) blur(2px)" or a preset: ${Object.keys(video.FILTERS).join(', ')}), blend (normal, screen, multiply, overlay, lighter, darken, lighten, color-dodge, difference, soft-light, hard-light), animation (none, zoom-in, zoom-out, pan-left, pan-right, pan-up, pan-down, kenburns, shake, pulse, spin, float, sway) + animStrength 0-3, transitionIn / transitionOut {type, duration} with type in fade, fade-black, fade-white, slide-left, slide-right, slide-up, slide-down, zoom-in, zoom-out, blur, wipe-left, wipe-right, wipe-up, circle, spin, glitch, flash.
Video/audio: in (start inside the file), speed 0.25-4, volume 0-2, fadeIn, fadeOut, muted, loop.
Text: text, font (a font installed on the PC: Inter, Arial, Impact, Georgia, Verdana, Segoe UI…), size (px at project size), weight, color, stroke, strokeWidth, shadow, shadowColor, bg (box color), align, maxWidth 0-1, lineHeight, italic, upper, textAnim (none, typewriter, pop, fade-up, slide-up, slide-left, bounce, wave, zoom, flicker, word-by-word).
Effect: code = JavaScript body drawing one frame on a 2D canvas (sandboxed): variables ctx, t (seconds since clip start), p (progress 0-1), w, h, params (your object), local, duration. Example: "ctx.fillStyle='rgba(255,255,255,'+(1-p)+')'; ctx.fillRect(0,0,w,h);". Good for particles, snow, light leaks, progress bars, generative backgrounds. Use blend "screen" or "lighter" to glow over the video.
MOTION DESIGN (After Effects-like; full reference: video_reference): kinds shape, particles, null, camera, light, adjust (adjustment layer), comp (precomp). Every visual layer: keys {path:[{t,v,e}]} (keyframes with eases / bezier curves), loops, expr {path:"wiggle(2,0.01)"} (expressions), fx [{type:"glow"|"chromaKey"|"colorCorrect"|"turbulent"|"fractalNoise"|"lightning"|...}], masks [{shape, x,y,w,h | points, feather, mode, invert}], matte {layer, mode alpha|luma(-inverted)}, parent, threeD + z/rotX/rotY, scaleX/scaleY, anchorX/anchorY, motionBlur. Text: tracking, animators (range selectors). Op {op:"key", id, path, t, v, e} sets one keyframe ({remove:true}, {keys:[...]}, {expr:"..."}, {loop:"cycle"}).
Pass rev (from video_get) to fail if the user changed the project meanwhile.`,
    inputSchema: { type: 'object', properties: { project: { type: 'string' }, ops: { type: 'array', items: { type: 'object' } }, rev: { type: 'number' } }, required: ['project', 'ops'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'video_frames',
    description: 'Rovex video editor: render still frames of the edit at given times (up to 12) and show them to you, to check layout, text, filters and effects. Rendered by the Rovex Hub app window (must be open).',
    inputSchema: { type: 'object', properties: { project: { type: 'string' }, times: { type: 'array', items: { type: 'number' }, description: 'Seconds; default: 4 frames spread over the video' }, size: { type: 'number', description: 'Longest side in px (256-1280, default 768)' } }, required: ['project'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'video_export',
    description: 'Rovex video editor: render the final video (MP4 H.264/AAC, or WebM) in the Rovex Hub app window, in real time (a 60 s video takes ~60 s). Waits up to "wait" seconds; if not finished, returns a job id to follow with video_job. The file lands in the project exports (path returned) and the user can download it from the editor.',
    inputSchema: { type: 'object', properties: {
      project: { type: 'string' }, format: { type: 'string', enum: ['mp4', 'webm'] }, wait: { type: 'number', description: 'Seconds to wait (0-600, default 300)' },
      preset: { type: 'string', enum: Object.keys(video.EXPORT_PRESETS), description: 'Platform preset (resolution, fps, bitrate). Its aspect must match the project format.' },
      scale: { type: 'number', description: 'Output size = project size × scale (0.25-4), e.g. 2 for 4K from a 1080p project' }, fps: { type: 'number', enum: [24, 25, 30, 50, 60] },
      bitrate: { type: 'number', description: 'Video bitrate in Mb/s (1-120)' }, from: { type: 'number', description: 'Work area start (s)' }, to: { type: 'number', description: 'Work area end (s)' },
    }, required: ['project'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'video_reference',
    description: 'Rovex video editor: the motion design reference (After Effects-like features and how to write them in video_edit): keyframes and eases, expressions, layer kinds (shape, particles, camera, lights, null, adjustment, precomp), 3D, parenting, track mattes, masks and rotoscoping, the effect list with parameters, text animators, tracking, audio-driven animation, export presets. Read it before building motion graphics. topic: one part only.',
    inputSchema: { type: 'object', properties: { topic: { type: 'string', enum: ['keyframes', 'expressions', 'layers', 'shapes', 'particles', 'effects', 'text', 'tracking', 'audio', 'export'] } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'video_track',
    description: 'Rovex video editor: motion tracking of one point in a video clip (rendered in the app window). Give where the feature is (x, y = 0-1 of the frame) at "time". mode "null" creates a null layer that follows the point (then set parent on the layers that must stick to it), "follow" animates the target layer x/y, "stabilize" adds inverse x/y keys and scales the video ×1.1. Returns the tracked path. Check the result with video_frames.',
    inputSchema: { type: 'object', properties: {
      project: { type: 'string' }, clip: { type: 'string', description: 'Video clip id' }, x: { type: 'number' }, y: { type: 'number' }, time: { type: 'number', description: 'Seconds (project time) where x, y is right; default the clip start' },
      to: { type: 'number', description: 'End of tracking (project seconds); default the clip end' }, mode: { type: 'string', enum: ['null', 'follow', 'stabilize'] }, target: { type: 'string', description: 'Clip id for mode follow' },
    }, required: ['project', 'clip', 'x', 'y'] },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'video_job',
    description: 'Rovex video editor: state of a render job from video_export (progress, export path when done). cancel=true stops it. wait = seconds to wait for the end (0-600).',
    inputSchema: { type: 'object', properties: { job: { type: 'string' }, wait: { type: 'number' }, cancel: { type: 'boolean' } }, required: ['job'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'meshy_text_to_3d',
    description: 'Meshy AI (the user\'s own Meshy account and credits): generate a 3D model from a text description, as a BASE SHAPE to rework in Blender. By default only the shape (no texture, cheaper and faster); texture=true adds a texture pass. Waits up to ~100 s, downloads the GLB, imports it into the open Blender scene and shows a thumbnail; if it is not ready yet, call meshy_task with the returned task_id. Then look at it with blender_view and clean it with rx (apply_transform, decimate or remesh, shade, paint). Each call spends Meshy credits: only generate what the user asked for.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What to model, in English, concrete: shape, proportions, style (e.g. "low poly cartoon fox sitting, big tail, stylized").' },
        model_type: { type: 'string', enum: ['standard', 'lowpoly'], description: 'lowpoly = clean low-poly mesh (good for Roblox); standard = detailed.' },
        topology: { type: 'string', enum: ['quad', 'triangle'], description: 'Standard model only: remesh to quads or triangles.' },
        target_polycount: { type: 'number', description: 'Standard model only: wanted polygon count (100-300000).' },
        symmetry: { type: 'string', enum: ['auto', 'on', 'off'] },
        texture: { type: 'boolean', description: 'Also texture the model (second, longer Meshy task). Default false.' },
        texture_prompt: { type: 'string', description: 'Texture description when texture=true.' },
        import_to_blender: { type: 'boolean', description: 'Import the GLB into Blender when it is connected (default true).' },
      },
      required: ['prompt'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true },
  },
  {
    name: 'meshy_image_to_3d',
    description: 'Meshy AI: make a 3D base shape from a reference image (a file path on this PC, e.g. from rovex_folder or a chat attachment, or an https link). Same flow as meshy_text_to_3d: GLB downloaded, imported into Blender, thumbnail shown; use meshy_task if it is not ready yet. Spends the user\'s Meshy credits.',
    inputSchema: {
      type: 'object',
      properties: {
        image: { type: 'string', description: 'PNG/JPG file path on this PC, or an https URL.' },
        name: { type: 'string', description: 'Short name for the model.' },
        model_type: { type: 'string', enum: ['standard', 'lowpoly'] },
        topology: { type: 'string', enum: ['quad', 'triangle'] },
        target_polycount: { type: 'number' },
        symmetry: { type: 'string', enum: ['auto', 'on', 'off'] },
        texture: { type: 'boolean', description: 'Texture it from the image (default false: shape only).' },
        import_to_blender: { type: 'boolean' },
      },
      required: ['image'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true },
  },
  {
    name: 'meshy_remesh',
    description: 'Meshy AI: rebuild a model made earlier (its task_id) with a clean topology and a target polygon count (quad by default, origin at the bottom), then download it and import it into Blender. Useful to get a light Roblox-ready base. Spends Meshy credits.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        target_polycount: { type: 'number', description: 'Default 5000.' },
        topology: { type: 'string', enum: ['quad', 'triangle'] },
        height: { type: 'number', description: 'Optional height of the model in meters.' },
        import_to_blender: { type: 'boolean' },
      },
      required: ['task_id'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true },
  },
  {
    name: 'meshy_task',
    description: 'Meshy AI: check a generation started earlier (task_id from another meshy_* tool). Waits up to ~100 s; when it is done, downloads the GLB, imports it into Blender and shows the thumbnail.',
    inputSchema: { type: 'object', properties: { task_id: { type: 'string' }, import_to_blender: { type: 'boolean' } }, required: ['task_id'] },
    annotations: { readOnlyHint: false, openWorldHint: true },
  },
  {
    name: 'meshy_balance',
    description: 'Meshy AI: the credits left on the user\'s Meshy account.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'find_lessons',
    description: 'Rovex learning workshop: the user\'s validated lessons, step-by-step recipes Claude wrote from speed-modeling timelapses, VFX, animation, UI or scripting videos (how a pro does it: order of steps, techniques, Blender rx / Luau code). Search them before a 3D model, VFX, animation, UI… and follow the closest recipe. Returns titles, summaries and step titles; open one with lesson_get.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'What you are about to make, e.g. "low poly sword", "fire slash vfx", "idle animation".' }, category: { type: 'string', enum: skills.SKILL_CATS } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'lesson_get',
    description: 'Rovex learning workshop: one lesson in full (summary, every step with its explanation and code, tips) and, with frames=true, the key frames its steps point to, to see what each step looks like.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, frames: { type: 'boolean', description: 'Also show the key frames of the steps (default true).' } }, required: ['id'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'lessons_todo',
    description: 'Rovex learning workshop: lessons the user added (videos or images) that are waiting to be studied, with their number of key frames.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'lesson_frames',
    description: 'Rovex learning workshop: look at the key frames of a lesson (in order, with their time in the video), about 10 per call: call again with the returned "next" until you have seen them all. Then write the recipe with lesson_save.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, from: { type: 'number', description: 'First frame index (default 0).' } }, required: ['id'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'lesson_save',
    description: 'Rovex learning workshop: save the recipe you wrote for a lesson after studying all its frames. It is a reusable method, not a description of the video: an overall summary (what is made and the approach), then ordered steps (title, precise explanation of what to do and why: tools, modifiers, settings, proportions, timing; the frame numbers that show it; and when useful the code to do it: Blender rx toolkit for modeling, Luau for Roblox), tips (the pro tricks you noticed) and tags. The user then checks and validates it.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        summary: { type: 'string' },
        steps: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, detail: { type: 'string' }, frames: { type: 'array', items: { type: 'number' } }, code: { type: 'string' } }, required: ['title', 'detail'] } },
        tips: { type: 'array', items: { type: 'string' } },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['id', 'summary', 'steps'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'rovex_folder',
    description: 'Open one of the user\'s Rovex folders of references (library folders the user made: imported images, videos as key frames, VFX textures, saved tutorials and resources). Use it when a prompt contains "!reference: library/<path>/" (call it FIRST with that path) or when the user mentions their references. Returns the items (with file paths on this PC, VFX texture IDs, resource links) and shows the images. No path: lists every folder.',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Folder path, e.g. "library/Swords/Fire/" (case and accents ignored). Empty = list the folders.' } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'rovex_assets',
    description: 'List the Rovex asset packs imported into the open Roblox Studio place, in ReplicatedStorage.RovexAssets: Environment (stylized trees, plants, rocks, clouds, rays, water), VFX/Combat and VFX/Fire (ready VFX templates with their particle emitters, beams and trails), UI/StudUI (stud-style HUD, overlays and windows). Returns each item path (relative to RovexAssets), class and what it contains. Use it before building a model, effect or UI from scratch.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keywords, e.g. "fire", "Combat", "palm", "HUD".' },
        limit: { type: 'number', description: 'Max items (default 120).' },
      },
    },
  },
  {
    name: 'search_opensource',
    description: 'Search free & open source Roblox code: GitHub repos (sorted by stars), DevForum community resources, free Creator Store models and plugins. Use it when the user wants a ready-made system or module.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        source: { type: 'string', enum: ['github', 'devforum', 'creator-store'] },
        category: { type: 'string', enum: CAT_IDS },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'list_examples',
    description: 'List the learning examples (a request, the right code, and why it is right). Validated examples are references to follow before writing code.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, category: { type: 'string', enum: CAT_IDS }, include_drafts: { type: 'boolean' } },
    },
  },
  {
    name: 'get_example',
    description: 'Get one learning example with its full code, explanation and sources.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'get_resource',
    description: 'Full details of a resource (including personal notes) by id.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'list_categories',
    description: 'List categories and how many resources each contains.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'add_resource',
    description: 'Add a resource (link, tutorial, tip) to the library.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' }, url: { type: 'string' },
        category: { type: 'string', enum: CAT_IDS }, type: { type: 'string', enum: db.TYPES },
        tags: { type: 'array', items: { type: 'string' } }, description: { type: 'string' },
        notes: { type: 'string', description: 'Notes, code snippets, summary' },
        level: { type: 'string', enum: ['debutant', 'intermediaire', 'avance'] },
      },
      required: ['title', 'category'],
    },
  },
  {
    name: 'import_url',
    description: 'Import a URL (YouTube video, channel, web page, doc): title, author and thumbnail are fetched automatically.',
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string' }, category: { type: 'string', enum: CAT_IDS }, tags: { type: 'array', items: { type: 'string' } } },
      required: ['url'],
    },
  },
  {
    name: 'update_notes',
    description: 'Replace a resource\'s notes (tutorial summary, key code, etc.).',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, notes: { type: 'string' } }, required: ['id', 'notes'] },
  },
  {
    name: 'explore_internet',
    description: 'Start the automatic internet exploration (YouTube, Roblox DevForum, Reddit, GitHub, Creator Store): videos, Roblox channels, open source and free systems. Requires the app to be open. Runs in the background: follow it with explore_status.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['explore', 'channels', 'opensource', 'sync'], description: 'explore = videos/tutorials/images, channels = find and link Roblox channels, opensource = GitHub repos, DevForum resources, free models and plugins, sync = new videos from linked channels' },
        intensity: { type: 'string', enum: ['rapide', 'normal', 'massif'] },
        categories: { type: 'array', items: { type: 'string', enum: CAT_IDS } },
      },
    },
  },
  {
    name: 'explore_status',
    description: 'Progress of the running exploration (or the last one).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_channels',
    description: 'List linked YouTube channels (optional name filter).',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number' } } },
  },
  {
    name: 'sync_channels',
    description: 'Fetch the latest videos from linked YouTube channels and add them to the library.',
    inputSchema: { type: 'object', properties: {} },
  },
];

// Appelle l'API de l'app (l'exploration tourne dans le serveur de l'app).
async function app(pathname, body) {
  const { Auth } = require('./auth');
  const headers = { Authorization: 'Bearer ' + new Auth({ getState: () => ({}), persist() {} }).masterKey() };
  try {
    const res = await fetch('http://localhost:4747' + pathname, body ? { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || 'Error');
    return j;
  } catch (e) {
    if (e.cause && e.cause.code === 'ECONNREFUSED') throw new Error('Open the Rovex Hub app (desktop shortcut), then try again.');
    throw e;
  }
}

function brief(r) {
  return {
    id: r.id, title: r.title, url: r.url || (r.file ? `http://localhost:4747/media/${r.file}` : ''),
    type: r.type, category: r.category, tags: r.tags, author: r.author || undefined,
    level: r.level || undefined, description: r.description ? r.description.slice(0, 200) : undefined,
    favorite: r.favorite || undefined,
  };
}

function matchExamples(state, { query = '', category = '', drafts = false } = {}) {
  const terms = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return (state.examples || []).filter((e) => (drafts || e.status === 'validated')
    && (!category || e.category === category)
    && terms.every((t) => `${e.title} ${e.prompt} ${e.category} ${e.code}`.toLowerCase().includes(t)));
}
const briefExample = (e) => ({ id: e.id, title: e.title, category: e.category, status: e.status, request: e.prompt, file: e.filename });

// Pièces jointes du chat : décrites dans le texte (id, nom, instants des images clés d'une vidéo) et envoyées
// en images jusqu'à ~700 Ko ; Claude demande le reste avec chat_attachment.
function chatRefs(items) {
  const images = [];
  const more = [];
  let budget = 700 * 1024;
  const messages = items.map((i) => {
    const files = i.files || [];
    if (!files.length) return i.text;
    const lines = files.map((f, n) => {
      const ids = f.frames.map((fr) => {
        const id = path.basename(fr);
        let buf = null;
        try { buf = fs.readFileSync(path.join(db.MEDIA_DIR, fr)); } catch {}
        if (buf && buf.length <= budget) { images.push(buf); budget -= buf.length; } else if (buf) more.push(id);
        return id;
      });
      if (f.kind === 'video') {
        const at = (f.times || []).map((x) => x + ' s').join(', ');
        return `${n + 1}. video "${f.name}" (${f.duration || '?'} s), ${ids.length} key frames${at ? ' at ' + at : ''}: ${ids.join(', ')}`;
      }
      return `${n + 1}. image "${f.name}": ${ids[0]}`;
    });
    return `${i.text || '(no text: look at the attached references)'}\n\n[Reference files attached by the user]\n${lines.join('\n')}`;
  }).map((text) => {
    // Directives (!reference, !skill, !software, !texture, !recipe) : déjà vérifiées et traduites en consignes pour Claude.
    const dir = directives.parse(text);
    const extra = dir.any ? directives.forClaude(dir, directives.resolve(dir, store.load())) : '';
    return extra ? `${text}\n\n${extra}` : text;
  });
  return { messages, images, more };
}

// Dossier de références pour Claude : la liste, et les images (aperçus des fichiers) jusqu'à ~700 Ko.
function folderView(p) {
  if (!String(p || '').trim()) {
    const all = folders.list();
    return { folders: all.map((f) => ({ path: f.path, items: f.count })), how: all.length ? 'Call rovex_folder with one of these paths.' : 'The user has no folder yet (Rovex > Library > My folders).' };
  }
  const d = folders.describe(p);
  if (!d) throw new Error(`Folder "${p}" not found. Folders: ${folders.list().map((f) => f.path).join(', ') || 'none'}`);
  const images = [];
  let budget = 700 * 1024;
  const take = (rel) => {
    let buf = null;
    try { buf = fs.readFileSync(path.join(db.MEDIA_DIR, rel)); } catch {}
    const known = buf && ((buf[0] === 0xff && buf[1] === 0xd8) || (buf[0] === 0x89 && buf[1] === 0x50));
    if (known && buf.length <= budget) { images.push(buf); budget -= buf.length; return true; }
    return false;
  };
  const items = d.items.map((i) => {
    const base = { folder: i.path, name: i.name, ...(i.note && { note: i.note }) };
    if (i.kind === 'texture') return { ...base, kind: 'vfx_texture', id: `rbxassetid://${i.ref}`, ...(i.flipbook && { flipbook: i.flipbook }) };
    if (i.kind === 'resource') return { ...base, kind: i.type || 'resource', category: i.category, url: i.url, description: i.description };
    const shown = (i.previews || []).filter(take).length || (i.media === 'image' && take(i.file) ? 1 : 0);
    return {
      ...base, kind: i.media, file: path.join(db.MEDIA_DIR, i.file), size: i.size,
      ...(i.media === 'video' && { duration: i.duration, keyFrames: (i.times || []).map((x) => x + ' s') }),
      shownBelow: shown,
    };
  });
  return {
    path: d.path, subfolders: d.subfolders, count: items.length, items,
    ...(images.length && { note: `The ${images.length} image(s) below are these references in order (video files appear as key frames): study them, they show what the user wants.` }),
    images,
  };
}

// Atelier d'apprentissage : images clés d'une leçon (≈10 par appel, ~900 Ko max) et leçon complète.
const readMedia = (rel) => { try { return fs.readFileSync(path.join(db.MEDIA_DIR, rel)); } catch { return null; } };
function lessonFrames(id, from) {
  const l = lessons.find(String(id || ''));
  const images = [];
  const shown = [];
  let budget = 900 * 1024;
  for (let i = Math.max(0, from); i < l.frames.length && images.length < 12; i++) {
    const buf = readMedia(l.frames[i].file);
    if (!buf) continue;
    if (buf.length > budget && images.length) break;
    images.push(buf);
    budget -= buf.length;
    shown.push({ frame: i, at: l.frames[i].t ? `${l.frames[i].t} s` : undefined });
  }
  const last = shown.length ? shown[shown.length - 1].frame : from - 1;
  return {
    lesson: { id: l.id, title: l.title, category: l.category, software: l.software, source: l.source, note: l.note || undefined, totalFrames: l.frames.length },
    shown, ...(last + 1 < l.frames.length ? { next: last + 1 } : { done: 'All frames seen: write the recipe with lesson_save.' }),
    note: `The ${images.length} image(s) below are frames ${shown.map((x) => x.frame).join(', ')} in order.`,
    images,
  };
}
function lessonView(id, withFrames) {
  const l = lessons.find(String(id || ''));
  if (!l.recipe) return { id: l.id, title: l.title, status: l.status, note: 'Not studied yet.' };
  const images = [];
  const used = [];
  let budget = 800 * 1024;
  if (withFrames) {
    const wanted = [...new Set(l.recipe.steps.map((st) => (st.frames || [])[0]).filter((n) => n !== undefined))];
    if (!wanted.length && l.frames.length) wanted.push(...l.frames.map((_, i) => i).filter((i) => i % Math.ceil(l.frames.length / 4) === 0));
    for (const n of wanted) {
      const buf = l.frames[n] && readMedia(l.frames[n].file);
      if (buf && buf.length <= budget) { images.push(buf); budget -= buf.length; used.push(n); }
    }
  }
  return { id: l.id, title: l.title, category: l.category, software: l.software, status: l.status, recipe: l.recipe,
    ...(used.length && { note: `The ${used.length} image(s) below are frames ${used.join(', ')} (the first frame of the steps).` }), images };
}

// Chat Claude de Rovex depuis Claude Desktop : on passe par le serveur local de l'app (clé de data/agent.json).
async function agentApi(pathname, { method = 'GET', body, timeout = 15e3 } = {}) {
  let link = null;
  try { link = JSON.parse(fs.readFileSync(path.join(db.DATA_DIR, 'agent.json'), 'utf8')); } catch {}
  if (!link || !link.port) throw new Error('Open the Rovex Hub app first: the chat lives in the app.');
  const res = await fetch(`http://127.0.0.1:${link.port}${pathname}`, {
    method, headers: { 'X-Rovex-Agent-Key': link.key, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || `Rovex HTTP ${res.status}`);
  return j;
}

async function call(name, a = {}) {
  const state = store.load();
  switch (name) {
    case 'search_resources': {
      const res = db.search(state, { q: a.query || '', category: a.category || '', type: a.type || '', favorite: Boolean(a.favorites_only), limit: a.limit || 15 });
      const examples = matchExamples(state, { query: a.query, category: a.category }).slice(0, 5).map(briefExample);
      return { count: res.length, examples, results: res.map(brief) };
    }
    case 'dev_app_info': {
      const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
      let guide = '';
      try { guide = fs.readFileSync(path.join(__dirname, 'CLAUDE.md'), 'utf8'); } catch {}
      return {
        app: 'Rovex Hub', version: pkg.version, repository: 'https://github.com/djylaneee-ship-it/Portfolio (folder roblox-dev-hub)',
        liveChanges: 'Look and feel: dev_set_custom (theme, colors, animated background, font, CSS). Everything else (pages, features, MCP tools) is source code: clone the repository, follow the guide, open a pull request; merging a version bump publishes the update to every user.',
        customization: (state.settings || {}).custom || null,
        guide,
      };
    }
    case 'dev_set_custom': {
      state.settings = state.settings || {};
      const cur = state.settings.custom || {};
      const next = { ...cur };
      for (const k of ['theme', 'accent', 'accent2', 'accent3', 'bgColor', 'glass', 'font', 'scale', 'radius', 'animations', 'css']) if (a[k] !== undefined) next[k] = a[k];
      if (a.bg && typeof a.bg === 'object') next.bg = { ...(cur.bg || {}), ...a.bg };
      if (typeof next.css === 'string') next.css = next.css.slice(0, 100000);
      state.settings.custom = next;
      store.save(state);
      return { ok: true, custom: next, note: 'Applied: the open Rovex Hub window updates within a few seconds.' };
    }
    case 'find_build_textures': {
      const list = textures.all(state).filter((t) => t.kind === 'build');
      if (!a.query && !a.folder && !a.group) {
        const folders = {};
        for (const g of textures.groups(list)) {
          const f = folders[g.folder || 'base'] || (folders[g.folder || 'base'] = { folder: g.folder || 'base', count: 0, groups: [] });
          f.count += g.count;
          f.groups.push({ id: g.id, label: g.label, count: g.count });
        }
        return { total: list.length, folders: Object.values(folders), how: 'Call again with a query (e.g. "wood planks", "rock normal") and/or a folder or group to get the texture IDs and see them.' };
      }
      const found = textures.search(list, { query: a.query || '', folder: a.folder || undefined, group: a.group || '', limit: a.query ? 60 : 120 });
      const out = {
        count: found.length,
        textures: found.map(({ id, rbxassetid, name, variant, folder, group, where }) => ({ id, rbxassetid, name: [name, variant].filter(Boolean).join(' · '), folder: folder || 'base', group, ...(where && { where }) })),
        howToUse: 'On a Part: add a Texture instance per visible face (Texture.Texture = rbxassetid, Face = Top/Front..., StudsPerTileU/V around 4-8 so it tiles at the right scale, Color3 to tint). For a whole material: a MaterialVariant in MaterialService with ColorMap = rbxassetid and StudsPerTile, then Part.MaterialVariant. Decal stretches the image once on a face (signs, single pictures), not for tiling.',
      };
      if (!found.length) out.note = 'No build texture matches: call again without a query to see the folders and groups.';
      if (a.images === false || !found.length) return out;
      // Images des textures, pour que Claude les voie (miniatures Roblox 250 px, ~1,2 Mo max).
      const urls = await textures.thumbs(found.map((t) => t.id), '250x250').catch(() => ({}));
      const images = [];
      let budget = 1200 * 1024;
      for (const t of out.textures) {
        if (!urls[t.id]) { t.image = 'not available'; continue; }
        if (budget < 24 * 1024) { t.image = 'not shown (size): search by name to see it'; continue; } // plus de place : on ne télécharge plus
        try {
          const r = await fetch(urls[t.id], { signal: AbortSignal.timeout(10000) });
          const buf = Buffer.from(await r.arrayBuffer());
          if (r.ok && buf.length <= budget) { images.push(buf); budget -= buf.length; t.image = `#${images.length}`; } else t.image = 'not shown (size)';
        } catch { t.image = 'not available'; }
      }
      if (images.length) out.images_note = `The ${images.length} image(s) below are these textures, in the order of their "image" number.`;
      out.images = images;
      return out;
    }
    case 'find_vfx_textures': {
      const list = textures.all(state).filter((t) => t.kind !== 'build' || a.kind === 'build');
      const groups = textures.groups(list).map((g) => ({ id: g.id, label: g.label, kind: g.kind, count: g.count }));
      if (!a.query && !a.group && !a.flipbook && !a.kind) return { total: list.length, groups, how: 'Call again with a query (e.g. "toon fire") or a group id to get texture IDs.' };
      const results = textures.search(list, a);
      return { count: results.length, results, note: 'Flipbook textures need ParticleEmitter.FlipbookLayout set to their grid; for a one-shot burst use FlipbookMode OneShot and a framerate of frames / Lifetime. Ask the user to check the look in Studio.' };
    }
    case 'rovex_assets':
      return rbxassets.list(a.query, a.limit);
    case 'rovex_folder':
      return folderView(a.path);
    case 'find_lessons':
      return { lessons: lessons.search({ query: a.query || '', category: a.category || '', limit: 10 }), how: 'Open the closest one with lesson_get and follow its steps.' };
    case 'lesson_get':
      return lessonView(a.id, a.frames !== false);
    case 'lessons_todo': {
      const todo = lessons.list().filter((l) => l.status === 'pending' && l.frames);
      return { lessons: todo.map((l) => ({ id: l.id, title: l.title, category: l.category, software: l.software, frames: l.frames })), how: todo.length ? 'Study one with lesson_frames, then lesson_save.' : 'Nothing waiting.' };
    }
    case 'lesson_frames':
      return lessonFrames(a.id, Number(a.from) || 0);
    case 'lesson_save':
      lessons.update(String(a.id || ''), { recipe: { summary: a.summary, steps: a.steps, tips: a.tips, tags: a.tags } });
      return { saved: true, note: 'Saved as a draft: the user checks and validates it in Rovex (Learning page).' };
    case 'meshy_text_to_3d': return meshy.textTo3d(a);
    case 'meshy_image_to_3d': return meshy.imageTo3d(a);
    case 'meshy_remesh': return meshy.remesh(a);
    case 'meshy_task': return meshy.task(a);
    case 'meshy_balance': return meshy.balance();
    case 'upload_image_to_roblox':
      return rbxupload.upload(state, a);
    case 'chat_listen': {
      const r = await agentApi('/agent/inbox?wait=40', { timeout: 55e3 });
      const items = r.items || [];
      // Réponse courte quand rien n'arrive : la conversation de Claude grossit le moins possible.
      if (!items.length) return { messages: [], next: 'call chat_listen again' };
      const { messages, images, more } = chatRefs(items);
      return {
        messages,
        ...(images.length && { attachments: `The ${images.length} image(s) below are the user's references, in the order listed in the messages: study them before working.` }),
        ...(more.length && { moreAttachments: `Not shown to keep this answer small: ${more.join(', ')}. Call chat_attachment with each id to see them.` }),
        next: 'Do the work (chat_status for long steps), answer with chat_reply, then call chat_listen again.',
        images,
      };
    }
    case 'chat_attachment': {
      const file = path.join(db.MEDIA_DIR, 'chat', path.basename(String(a.id || '')));
      if (!a.id || !fs.existsSync(file)) throw new Error('Attachment not found');
      return { id: a.id, images: [fs.readFileSync(file)] };
    }
    case 'team_join': case 'team_listen': case 'team_send': case 'team_agents':
    case 'team_task_create': case 'team_tasks': case 'team_task_update': {
      // La salle de l'équipe vit dans l'app : en stdio, on n'arrive ici que si l'app est fermée.
      if (MODE === 'stdio') throw new Error('Open the Rovex Hub app first: the AI team lives in the app.');
      const fn = { team_join: team.join, team_listen: team.listen, team_send: team.send, team_agents: team.roster,
        team_task_create: team.createTask, team_tasks: team.listTasks, team_task_update: team.updateTask }[name];
      return fn(a);
    }
    case 'video_projects': {
      const act = a.action || 'list';
      if (act === 'create') { const p = video.create(a); return { created: { id: p.id, name: p.name, width: p.width, height: p.height, fps: p.fps, tracks: p.tracks }, next: 'video_import / video_search_media, then video_edit' }; }
      if (act === 'delete') return video.remove(video.find(a.project).id);
      return { projects: video.list().map(({ cover, ...p }) => p) };
    }
    case 'video_get': {
      const p = video.find(a.project);
      return { ...p, media: p.media.map(({ url, ...m }) => ({ ...m, path: path.join(video.mediaDir(p.id), m.file || '') })) };
    }
    case 'video_import': {
      const p = video.find(a.project);
      if (!a.path && !a.url) throw new Error('Give a path (file on this PC) or a url');
      const r = await video.importMedia(p.id, { filePath: a.path, url: a.url, name: a.name });
      return { media: r.media, rev: r.rev, next: 'place it with video_edit {op:"add", clip:{kind, media}}' };
    }
    case 'video_search_media': {
      const r = await video.search({ kind: a.kind, query: a.query, source: a.source, page: a.page });
      const res = r.results.slice(0, 24);
      // Miniatures montrées à Claude (petites images seulement, en parallèle, sans bloquer longtemps).
      const images = [];
      const thumbs = await Promise.all(res.slice(0, 8).map(async (x) => {
        if (!x.thumb || !/^https:/.test(x.thumb)) return null;
        try { const rr = await fetch(x.thumb, { signal: AbortSignal.timeout(8000) }); if (!rr.ok) return null; const b = Buffer.from(await rr.arrayBuffer()); return b.length < 400 * 1024 && /^(\xff\xd8|\x89P|RI)/.test(b.subarray(0, 2).toString('latin1')) ? b : null; } catch { return null; }
      }));
      const shown = [];
      thumbs.forEach((b, i) => { if (b) { images.push(b); shown.push(res[i].id); } });
      return { kind: r.kind, query: r.query, results: res.map(({ thumb, preview, download, ...x }) => x), ...(r.errors && { errors: r.errors }), ...(shown.length && { images_note: `Thumbnails below, in this order: ${shown.join(', ')}` }), images };
    }
    case 'video_library_import': {
      const p = video.find(a.project);
      const ids = (Array.isArray(a.results) ? a.results : [a.results]).filter(Boolean).slice(0, 8);
      const out = [];
      for (const id of ids) {
        try { out.push({ result: id, media: (await video.importFound(p.id, id)).media }); } catch (e) { out.push({ result: id, error: e.message }); }
      }
      return { imported: out, next: 'place them with video_edit {op:"add", clip:{kind, media}}' };
    }
    case 'video_edit': {
      const p = video.find(a.project);
      const r = video.edit(p.id, a.ops, a.rev);
      return { rev: r.project.rev, duration: r.project.duration, done: r.done, clips: r.project.clips.map((c) => ({ id: c.id, kind: c.kind, track: c.track, start: c.start, duration: c.duration, ...(c.text && { text: c.text.slice(0, 40) }), ...(c.media && { media: c.media }) })) };
    }
    case 'video_reference':
      return video.motionReference(a.topic);
    case 'video_frames': case 'video_export': case 'video_job': case 'video_track': {
      // Les rendus se font dans la fenêtre de l'app : en stdio, on n'arrive ici que si l'app est fermée.
      if (MODE === 'stdio') throw new Error('Open the Rovex Hub app first: videos are rendered in its window.');
      if (name === 'video_job') {
        const j = video.getJob(a.job);
        if (a.cancel && j.status !== 'done' && j.status !== 'error') { j.status = 'cancelled'; return video.jobView(j); }
        return video.jobView(await video.waitJob(j.id, Math.max(0, Math.min(600, Number(a.wait) || 0)) * 1000));
      }
      const p = video.find(a.project);
      if (!p.clips.length) throw new Error('The timeline is empty: add clips with video_edit first');
      if (name === 'video_frames') {
        let times = (Array.isArray(a.times) ? a.times : []).map(Number).filter((x) => Number.isFinite(x)).slice(0, 12);
        if (!times.length) times = [0.1, 0.35, 0.6, 0.9].map((f) => Math.round(p.duration * f * 10) / 10);
        const j = video.addJob('frames', p.id, { times, size: Math.max(256, Math.min(1280, Number(a.size) || 768)) });
        const done = await video.waitJob(j.id, 90e3);
        if (done.status === 'error') throw new Error(done.error);
        if (done.status !== 'done') { j.status = 'cancelled'; throw new Error('The Rovex Hub window did not render the frames: open the app (any page) and try again'); }
        const images = (done.result.frames || []).map((d) => Buffer.from(String(d).replace(/^data:image\/\w+;base64,/, ''), 'base64'));
        const errs = done.result.errors || {};
        return { times, ...(Object.keys(errs).length && { effect_errors: errs }), images_note: `${images.length} frame(s) below, at ${times.join(', ')} s.`, images };
      }
      if (name === 'video_track') {
        const c = p.clips.find((x) => x.id === a.clip && x.kind === 'video');
        if (!c) throw new Error(`Video clip "${a.clip}" not found. Video clips: ${p.clips.filter((x) => x.kind === 'video').map((x) => x.id).join(', ') || 'none'}`);
        const j = video.addJob('track', p.id, { clip: c.id, x: Number(a.x), y: Number(a.y), time: a.time === undefined ? c.start : Number(a.time), ...(a.to !== undefined && { to: Number(a.to) }), mode: ['null', 'follow', 'stabilize'].includes(a.mode) ? a.mode : 'null', target: a.target });
        const done = await video.waitJob(j.id, 300e3);
        if (done.status === 'error') throw new Error(done.error);
        if (done.status !== 'done') { j.status = 'cancelled'; throw new Error('The Rovex Hub window did not finish the tracking: open the app and try again'); }
        return { ...done.result.track, note: 'Keys applied. Check with video_frames.' };
      }
      // Préréglage de plateforme : taille, images/s et débit (taille relative à celle du projet).
      const pr = video.EXPORT_PRESETS[a.preset];
      const opts = { format: a.format === 'webm' ? 'webm' : 'mp4' };
      if (pr) Object.assign(opts, { scale: pr.w / p.width, fps: pr.fps, bitrate: pr.mbps });
      if (a.scale) opts.scale = Math.max(0.25, Math.min(4, Number(a.scale) || 1));
      if ([24, 25, 30, 50, 60].includes(Number(a.fps))) opts.fps = Number(a.fps);
      if (a.bitrate) opts.bitrate = Math.max(1, Math.min(120, Number(a.bitrate) || 16));
      if (a.from !== undefined) opts.from = Math.max(0, Number(a.from) || 0);
      if (a.to !== undefined) opts.to = Math.max(0, Number(a.to) || 0);
      const aspectWarn = pr && Math.abs(pr.w / pr.h - p.width / p.height) > 0.01 ? `Preset ${a.preset} is ${pr.w}×${pr.h} but the project is ${p.width}×${p.height}: rendered at ${Math.round(p.width * opts.scale)}×${Math.round(p.height * opts.scale)}. Change the project format first for a true ${pr.w}×${pr.h}.` : null;
      const j = video.addJob('export', p.id, opts);
      const wait = Math.max(0, Math.min(600, a.wait === undefined ? 300 : Number(a.wait) || 0));
      const done = await video.waitJob(j.id, wait * 1000);
      if (done.status === 'queued') return { job: j.id, status: 'queued', note: 'Not started yet: the Rovex Hub app window must be open. Follow it with video_job.' };
      return { ...video.jobView(done), ...(aspectWarn && { warning: aspectWarn }), ...(done.status !== 'done' && { note: `Rendering in real time (${p.duration} s of video). Follow it with video_job.` }) };
    }
    case 'chat_reply':
      await agentApi('/agent/reply', { method: 'POST', body: { text: String(a.text || '') } });
      return { sent: true, next: 'call chat_listen again' };
    case 'chat_status':
      await agentApi('/agent/status', { method: 'POST', body: { text: String(a.text || '') } });
      return { shown: true };
    case 'generate_image': {
      const out = await gen.generateImage(state, a);
      store.save(state);
      return out;
    }
    case 'generate_roblox_thumbnail': {
      const out = await thumbgen.generate(state, a);
      store.save(state);
      out.images = out.items.map((it) => { try { return fs.readFileSync(it.path); } catch { return null; } }).filter(Boolean);
      out.next = 'Show the variants to the user. The title is not in the images: the user adds it in Rovex (Image studio, click a variant).';
      return out;
    }
    case 'load_skill': {
      const cats = [...(Array.isArray(a.categories) ? a.categories : []), ...(a.category ? [a.category] : [])].filter((c) => skills.SKILL_CATS.includes(c)).slice(0, 4);
      if (!cats.length) throw new Error('Give one or more categories: ' + skills.SKILL_CATS.join(', '));
      const out = skills.loadMany(state, cats, { query: a.query || '' });
      const learned = lessons.search({ query: a.query || '', category: cats, limit: 6 });
      if (learned.length) out.lessons = { note: 'Recipes learned from the user\'s videos for these domains: open the closest with lesson_get and follow its steps.', items: learned };
      return out;
    }
    case 'list_skills':
      return skills.SKILL_CATS.map((c) => {
        const sk = skills.getSkill(state, c);
        const ctx = skills.context(state, c);
        return { name: sk.name, category: c, enabled: sk.enabled, ...ctx.totals };
      });
    case 'search_opensource': {
      const res = db.search(state, { q: a.query || '', category: a.category || '', types: ['opensource', 'asset'], tag: a.source || '', sort: 'stars', limit: a.limit || 15 });
      return { count: res.length, results: res.map((r) => ({ ...brief(r), stars: r.stars || undefined })) };
    }
    case 'list_examples': {
      const list = matchExamples(state, { query: a.query, category: a.category, drafts: a.include_drafts });
      return { count: list.length, examples: list.map(briefExample) };
    }
    case 'get_example': {
      const e = (state.examples || []).find((x) => x.id === a.id);
      if (!e) throw new Error('Example not found');
      return e;
    }
    case 'get_resource': {
      const r = state.resources.find((x) => x.id === a.id);
      if (!r) throw new Error('Resource not found');
      return r;
    }
    case 'list_categories': {
      const s = db.stats(state);
      return db.CATEGORIES.map((c) => ({ id: c.id, label: c.label, description: c.desc, count: s.byCategory[c.id] }));
    }
    case 'add_resource': {
      const { resource, created } = db.upsert(state, { ...a, source: 'claude' });
      store.save(state);
      return { created, resource: brief(resource) };
    }
    case 'import_url': {
      const info = await web.importUrl(a.url);
      const { resource, created } = db.upsert(state, { ...info, ...(a.category && { category: a.category }), ...(a.tags && { tags: a.tags }), source: 'claude' });
      store.save(state);
      return { created, resource: brief(resource) };
    }
    case 'update_notes': {
      const r = state.resources.find((x) => x.id === a.id);
      if (!r) throw new Error('Resource not found');
      r.notes = String(a.notes);
      store.save(state);
      return { ok: true };
    }
    case 'explore_internet':
      return app('/api/crawl', { mode: a.mode || 'explore', intensity: a.intensity || 'normal', categories: a.categories, syncAfter: true });
    case 'explore_status': {
      const st = await app('/api/crawl');
      return { ...st, log: (st.log || []).slice(0, 15) };
    }
    case 'list_channels': {
      const q = String(a.query || '').toLowerCase();
      const list = state.channels.filter((c) => !q || `${c.name} ${c.handle}`.toLowerCase().includes(q));
      return { total: list.length, channels: list.slice(0, a.limit || 50).map((c) => ({ name: c.name, url: `https://www.youtube.com/channel/${c.channelId}`, category: c.category, subscribers: c.subscribers || undefined })) };
    }
    case 'sync_channels': {
      const report = [];
      for (const ch of state.channels) {
        try {
          if (!ch.channelId) Object.assign(ch, await web.resolveChannel(ch.handle));
          let added = 0;
          for (const v of await web.channelVideos(ch.channelId)) {
            if (state.resources.some((r) => r.url === v.url)) continue;
            db.upsert(state, { ...v, type: 'video', source: 'veille', category: ch.category || web.guessCategory(v.title), tags: [ch.name || ch.handle] });
            added++;
          }
          ch.lastFetch = new Date().toISOString();
          report.push({ channel: ch.name || ch.handle, added });
        } catch (e) {
          report.push({ channel: ch.name || ch.handle, error: e.message });
        }
      }
      store.save(state);
      return report;
    }
    default:
      throw new Error('Unknown tool: ' + name);
  }
}

// Outils activés dans la page « Connexion Claude » (tous par défaut).
function enabledTools() {
  const settings = light().settings || {};
  const off = settings.mcpTools || {};
  // Les outils dev_* n'existent qu'en mode développeur, les meshy_* quand une clé Meshy est enregistrée.
  const hasMeshy = meshy.enabled();
  return TOOLS.filter((x) => off[x.name] !== false && (!x.name.startsWith('dev_') || settings.devMode) && (!x.name.startsWith('meshy_') || hasMeshy));
}

// Journal « Activité de Claude » (les 100 derniers appels) et compteurs du niveau : dans un petit fichier à
// part, pour ne pas réécrire toute la bibliothèque à chaque appel d'outil.
const ACTIVITY_FILE = path.join(db.DATA_DIR, 'activity.json');
function activity() {
  try { return JSON.parse(fs.readFileSync(ACTIVITY_FILE, 'utf8')); } catch {}
  // Première fois : reprise de l'ancien journal gardé dans la bibliothèque.
  const st = store.load();
  return { log: st.mcpLog || [], stats: st.mcpStats || { calls: 0, byTool: {}, byCat: {}, examples: 0 } };
}
function logCall(tool, a, out) {
  const act = activity();
  const st = { mcpLog: act.log, mcpStats: act.stats };
  st.mcpLog.unshift({
    t: new Date().toISOString(), tool,
    q: String(a.query || a.title || a.url || a.id || a.mode || '').slice(0, 80),
    category: a.category || (Array.isArray(a.categories) ? a.categories.join(' + ') : '') || (out && out.category) || '',
    count: out && typeof out.count === 'number' ? out.count : undefined,
  });
  st.mcpLog.length = Math.min(st.mcpLog.length, 100);
  // Compteurs cumulés pour le niveau de Claude.
  const ms = (st.mcpStats = st.mcpStats || { calls: 0, byTool: {}, byCat: {}, examples: 0 });
  const cats = [...new Set([a.category, ...(Array.isArray(a.categories) ? a.categories : []), out && out.category].filter((c) => typeof c === 'string' && c))];
  ms.calls++;
  ms.byTool[tool] = (ms.byTool[tool] || 0) + 1;
  for (const cat of cats) ms.byCat[cat] = (ms.byCat[cat] || 0) + 1;
  if (tool === 'get_example') ms.examples++;
  if (out && Array.isArray(out.examples)) ms.examples += out.examples.length;
  if (out && Array.isArray(out.skills)) for (const sk of out.skills) ms.examples += (sk.examples || []).length;
  ms.firstCall = ms.firstCall || new Date().toISOString();
  try {
    fs.mkdirSync(db.DATA_DIR, { recursive: true });
    fs.writeFileSync(ACTIVITY_FILE + '.tmp', JSON.stringify({ log: st.mcpLog, stats: ms }));
    fs.renameSync(ACTIVITY_FILE + '.tmp', ACTIVITY_FILE);
  } catch {}
}

// Traite un message JSON-RPC MCP. Renvoie la réponse, ou null pour une notification.
async function handle(msg) {
  const { id, method, params = {} } = msg || {};
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600, 'Invalid request');
  if (id === undefined) return null;
  try {
    if (MODE === 'stdio' && (method === 'tools/call' || method === 'prompts/get' || method === 'prompts/list')
      && !(method === 'tools/call' && (blender.owns(params.name) || studio.bridge.owns(params.name)))) {
      const out = await viaApp(msg);
      if (out) { seen(); return out; }
    }
    if (method === 'initialize') {
      CLIENT = { name: String((params.clientInfo && params.clientInfo.name) || 'unknown').slice(0, 60), version: String((params.clientInfo && params.clientInfo.version) || '').slice(0, 30) };
      seen();
      return ok({
        protocolVersion: params.protocolVersion || '2025-06-18',
        capabilities: { tools: { listChanged: true }, prompts: {} },
        serverInfo: { name: 'rovex-hub', version: '2.0.0' },
        instructions: ((light().settings || {}).mcpInstructions || DEFAULT_INSTRUCTIONS) + SKILL_RULE + (blender.enabled() ? blender.INSTRUCTIONS : ''),
      });
    }
    if (method === 'ping') return ok({});
    if (method === 'tools/list') {
      // Outils de Roblox Studio (si le pont est configuré) : on laisse quelques secondes à Studio pour répondre.
      if (studio.bridge.state === 'starting') await studio.bridge.waitReady(4000);
      return ok({ tools: [...enabledTools(), ...studio.bridge.exposedTools().map(({ _studio, ...t }) => t), ...blender.tools()] });
    }
    // Chaque skill est aussi un « prompt » MCP, sélectionnable dans Claude Desktop.
    if (method === 'prompts/list') {
      const st = store.load();
      const tpl = templates(st);
      return ok({ prompts: [{ name: 'rovex-chat', title: 'Rovex · Chat Claude', description: 'Connect this conversation to the Claude chat of the Rovex Hub app: you then talk to Claude from Rovex.', arguments: [] }].concat(skills.SKILL_CATS.map((c) => skills.getSkill(st, c)).filter((x) => x.enabled).map((x) => ({
        name: x.name, description: `Rovex skill: ${db.CATEGORIES.find((k) => k.id === x.id).label} — loads the category knowledge, then does your task`,
        arguments: [{ name: 'task', description: 'What you want Claude to do', required: false }],
      })).concat(tpl.list.map((p) => {
        const lang = tpl.lang;
        const slots = [...new Set([...p.text.matchAll(SLOT_RE)].map((m) => m[1]))];
        return {
          name: tplName(p), title: 'Rovex · ' + p.title, description: 'Rovex Hub prompt template: ' + p.title,
          arguments: slots.map((x) => ({ name: x, description: (TPL.PROMPT_SLOTS[x] && (TPL.PROMPT_SLOTS[x][lang] || TPL.PROMPT_SLOTS[x].en)) || x, required: false })),
        };
      }))) });
    }
    if (method === 'prompts/get' && params.name === 'rovex-chat') {
      return ok({ description: 'Rovex chat', messages: [{ role: 'user', content: { type: 'text', text: CHAT_PROMPT } }] });
    }
    if (method === 'prompts/get' && String(params.name || '').startsWith('template-')) {
      const { lang, list } = templates(store.load());
      const p = list.find((x) => tplName(x) === params.name);
      if (!p) return fail(-32602, 'Unknown prompt: ' + params.name);
      const text = TPL.fillPrompt(p.text, params.arguments || {}, { lang, cat: p.cat });
      return ok({ description: p.title, messages: [{ role: 'user', content: { type: 'text', text } }] });
    }
    if (method === 'prompts/get') {
      const cat = String(params.name || '').replace(/^rovex-/, '');
      if (!skills.SKILL_CATS.includes(cat)) return fail(-32602, 'Unknown prompt: ' + params.name);
      const task = (params.arguments && params.arguments.task) || '';
      const data = skills.load(store.load(), cat, { query: task });
      logCall('load_skill', { category: cat, query: task }, { category: cat, examples: data.examples, count: data.totals.resources });
      return ok({
        description: `Rovex skill ${cat}`,
        messages: [{ role: 'user', content: { type: 'text', text: `Use this Rovex Hub skill (Roblox ${cat}). Follow the instructions, reuse the validated examples and cite the resources.\n\n${JSON.stringify(data, null, 2)}${task ? `\n\nTask: ${task}` : ''}` } }],
      });
    }
    // Outils Blender (add-on Claude Blender MCP) : relayés à Blender sur ce PC.
    if (method === 'tools/call' && blender.owns(params.name)) {
      try {
        const out = await blender.call(params.name, params.arguments || {});
        logCall(params.name, params.arguments || {}, { category: params.name.startsWith('r6_') ? 'animation' : 'modeling' });
        seen();
        return ok(out);
      } catch (e) {
        return ok({ content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true });
      }
    }
    if (method === 'tools/call' && studio.bridge.owns(params.name)) {
      try {
        const out = await studio.bridge.call(params.name, params.arguments);
        logCall(params.name, params.arguments || {}, { category: '' });
        seen();
        return ok(out && Array.isArray(out.content) ? out : { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] });
      } catch (e) {
        return ok({ content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true });
      }
    }
    if (method === 'tools/call') {
      try {
        if (!enabledTools().some((x) => x.name === params.name)) throw new Error('Tool disabled in Rovex Hub: ' + params.name);
        const out = await call(params.name, params.arguments);
        // Images générées : aperçu envoyé à Claude (s'il n'est pas trop lourd), jamais gardé dans le journal.
        const images = (out && out.images) || [];
        if (out && out.images) delete out.images;
        if (!params.name.startsWith('chat_') && params.name !== 'team_listen') logCall(params.name, params.arguments || {}, out);
        seen();
        const previews = images.filter((b) => b.length < 900 * 1024).map((b) => ({ type: 'image', data: b.toString('base64'), mimeType: b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x52 && b[1] === 0x49 ? 'image/webp' : 'image/png' }));
        return ok({ content: [{ type: 'text', text: JSON.stringify(out, null, 2) }, ...previews] });
      } catch (e) {
        return ok({ content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true });
      }
    }
    return fail(-32601, 'Unknown method: ' + method);
  } catch (e) {
    return fail(-32603, e.message);
  }
}

module.exports = { handle, call, useStore, clients, activity, TOOLS, DEFAULT_INSTRUCTIONS, CHAT_PROMPT, teamPrompt };

// Mode stdio : `node mcp.js` (le client MCP lance ce fichier lui-même).
if (require.main === module) {
  // Une erreur imprévue n'arrête plus le serveur MCP de Claude (les outils Rovex restent là) : elle va au journal.
  require('./errlog').guard();
  MODE = 'stdio';
  setInterval(seen, 60e3);
  // Pont Roblox Studio : lancé avec Claude ; Claude est prévenu quand ses outils apparaissent ou changent.
  let lastTools = '';
  studio.bridge.onChange(() => {
    const names = studio.bridge.exposedTools().map((t) => t.name).join(',');
    if (names === lastTools) return;
    lastTools = names;
    if (CLIENT) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }) + '\n');
  });
  try { studio.sync(); } catch {}
  // Blender activé ou désactivé dans l'app : la liste des outils change.
  let blenderOn = blender.enabled();
  let meshyOn = meshy.enabled();
  setInterval(() => {
    const on = blender.enabled();
    const m = meshy.enabled();
    if ((on !== blenderOn || m !== meshyOn) && CLIENT) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }) + '\n');
    blenderOn = on;
    meshyOn = m;
  }, 5000).unref();
  // Réglage modifié dans l'app : on suit sans redémarrer Claude.
  setInterval(() => { try { studio.sync(); } catch {} }, 15e3).unref();
  process.on('exit', () => studio.bridge.kill());
  const rl = readline.createInterface({ input: process.stdin });
  // À la fermeture, on termine les requêtes en cours et on vide la sortie avant de quitter.
  let pending = 0;
  let closed = false;
  const maybeExit = () => { if (closed && !pending) process.stdout.write('', () => process.exit(0)); };
  rl.on('close', () => { closed = true; maybeExit(); });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch {
      return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
    }
    pending++;
    try {
      const out = await handle(msg);
      if (out) process.stdout.write(JSON.stringify(out) + '\n');
    } finally {
      pending--;
      maybeExit();
    }
  });
}
