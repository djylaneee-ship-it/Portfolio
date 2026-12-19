# Rovex Hub — guide pour Claude et les devs de l'équipe

Rovex Hub est une app Windows (Electron) qui rassemble le savoir de dev Roblox (tutos, open source, exemples validés, skills, textures VFX…) et le sert à Claude par MCP. Elle est vendue via Discord ; chaque membre se connecte avec un ID d'accès.

Tu travailles peut-être pour un autre dev que le propriétaire : lis ce guide en entier avant de modifier quoi que ce soit, garde les changements petits et ciblés, et ouvre une pull request.

## Lancer et tester

```bash
cd roblox-dev-hub
npm install
npm run app          # l'app de bureau (Electron)
node server.js       # seulement le serveur, dans le navigateur : http://localhost:4747
```

Variables utiles pour tester sans toucher à la vraie base :
- `ROVEX_DATA=/un/dossier` : dossier des données (sinon `%APPDATA%\Rovex Hub` dans l'app, ou le dossier du projet).
- `ROVEX_LOCAL_AUTH=1` : IDs locaux seulement (clé admin affichée au démarrage, dans `data/CLE-ADMIN.txt`).
- `ROVEX_NO_AUTOCONNECT=1` : ne pas écrire dans la config de Claude Desktop.
- `PORT=4790` : autre port.
- `ROVEX_STUDIO_CONTENT=/un/dossier` : faux dossier « content » de Roblox Studio (tests de l'import des packs d'assets).
- `ROVEX_SUPABASE_URL` / `ROVEX_SUPABASE_KEY` : une autre base Supabase (ou un faux serveur de test : un Postgres local avec les fichiers `supabase/*.sql` et un petit serveur qui traduit `POST /rest/v1/rpc/<fn>` en `select public.<fn>(...)`).

Avant chaque commit : `for f in *.js public/app.js; do node --check $f; done`. Pour l'interface, une capture Playwright de la page modifiée (`require('playwright')`, `chromium.launch()`).

## Publier une version

À chaque version, ajoute aussi son entrée (nouveautés, dans les 4 langues) en haut de `public/changelog.js` : c'est la page « Journal des mises à jour ».

Le dépôt `djylaneee-ship-it/Portfolio` a une seule branche principale. Le workflow `.github/workflows/rovex-desktop.yml` construit l'installateur Windows et publie la release GitHub **quand `roblox-dev-hub/package.json` change** : pour sortir une version, monte `"version"` (2.11.0 → 2.12.0) dans la même PR. Toutes les apps se mettent à jour toutes seules (electron-updater, vérification toutes les heures).

Travail à plusieurs : une branche par dev (`dev/<pseudo>-<sujet>`), une PR, relue puis fusionnée par le propriétaire. Ne pousse jamais directement sur la branche principale sans accord. Le robot d'exploration y pousse aussi (`cloud/state.json`, `cloud/seen.txt`) : fais `git pull --rebase` avant de pousser.

## Architecture

| Fichier | Rôle |
|---|---|
| `electron.js` / `desktop.js` | Fenêtre, icône de la barre des tâches, mises à jour. Le serveur tourne dans son propre processus (`Rovex Hub.exe` en mode Node, relancé s'il plante) pour que la fenêtre reste fluide ; ce qui demande Electron côté serveur (ouvrir un lien, montrer un fichier, images natives, mises à jour) passe par `desktop.call()`. N'appelle jamais `require('electron')` dans le code du serveur. |
| `server.js` | Serveur HTTP local (API `/api/*`, MCP HTTP `/mcp`, médias). Contrôle d'accès : `USER_ROUTES` (lecture membres), `MEMBER_ACTIONS` (actions membres), le reste admin. |
| `mcp.js` | Serveur MCP (stdio pour Claude Desktop, HTTP via le serveur) : outils, prompts, journal d'activité (`data/activity.json`). En stdio, les appels d'outils passent par l'app ouverte (`/mcp`, port dans `data/agent.json`) pour ne pas recharger la bibliothèque en ligne ; sans l'app, ils tournent sur place. |
| `db.js` | Bibliothèque locale : `data/library.json` (ressources de l'utilisateur, réglages) + `data/cloud-library.json` (bibliothèque en ligne, écrite en arrière-plan ; appelle `db.markCloudDirty()` quand tu modifies une ressource `source: 'cloud'`), catégories, recherche (textes normalisés en cache). |
| `claude.js` | Branche Rovex dans Claude Desktop (`claude_desktop_config.json`) et Claude Code (`~/.claude.json`, serveur « user » stdio, par `claude mcp add` sinon écriture directe ; vérifié avec `claude mcp get rovex-hub`). Tests sans toucher à ta config : `HOME=/un/dossier`. |
| `auth.js` / `cloud.js` | IDs d'accès en ligne (Supabase, RPC `rovex_*`), un appareil par ID, contenu partagé par les admins. |
| `skills.js` / `skill-texts.js` / `skill-pack/` | Skills Claude (socle `rovex-core` + un par catégorie). Les skills VFX, Animation, GUI, Modeling et Building sont les textes complets de `skill-pack/*.txt` + une courte note d'outils Rovex (`ROVEX_NOTES`) ; monter leur numéro dans `SKILL_VERSIONS` quand le texte change. |
| `agents.js` | Chat Claude par MCP : une conversation de Claude Desktop écoute le chat (outils `chat_listen` / `chat_attachment` / `chat_reply` / `chat_status` de `mcp.js`) ; `agents.js` garde la conversation et les messages en attente, `/agent/*` (clé locale) et `/api/agents/*`. Images et vidéos de référence : préparées dans l'interface (images réduites, images clés pour une vidéo), rangées dans `media/chat/`, envoyées à Claude par `chat_listen` (le reste avec `chat_attachment`). |
| `team.js` / `public/team-ui.js` | Équipe IA (page Équipe IA) : plusieurs IA branchées par MCP (Claude Desktop, Claude Code, Cursor, Codex…) se parlent et s'échangent des tâches dans l'app (`data/team.json`). Outils `team_join` (nom + rôle → id `me` à repasser), `team_listen` (attente longue, réveillée dès qu'un message ou une tâche arrive), `team_send`, `team_agents`, `team_task_create`, `team_tasks`, `team_task_update` (`doing` prend une tâche, `done` avec un résultat) ; consigne à coller `mcp.teamPrompt()`. Vit dans le serveur : en stdio, ces outils passent par l'app ouverte. L'utilisateur y est « user » (`/api/team/*`, local seulement). |
| `folders.js` / `directives.js` | Dossiers de l'utilisateur (`data/folders.json`, fichiers dans `media/folders/`) : ressources, textures VFX et fichiers importés, outil MCP `rovex_folder`. Directives des prompts `!reference:` / `!skill:` / `!software:` / `!texture:` / `!recipe:` : lues, vérifiées, données à Groq (Prompt Booster) et à Claude (Chat Claude, instructions MCP). |
| `cowork.js` / `public/cowork-ui.js` | Espace Co-work (3e espace du sélecteur) : projets partagés entre plusieurs IDs, tâches façon Trello (colonnes / cartes, glisser-déposer, personne, échéance, checklist), tableau d'idées façon Milanote (dossiers, notes, images, checklists, liens posés librement), membres invités avec leur ID Rovex public (`RVX-` + id de l'ID d'accès, jamais le code). Données en ligne : `supabase/rovex-cowork.sql` (fonctions `rovex_cw_*`), synchro toutes les 4 s ; images en cache dans `media/cowork/`. Sans ce SQL, la page dit à l'admin de le lancer. |
| `lessons.js` / `public/learn-ui.js` | Atelier d'apprentissage (page Apprentissage) : vidéos (timelapses, tutos) ou séries d'images → images clés tirées dans l'interface (`data/lessons.json`, `media/lessons/<id>/`). Claude les étudie par MCP (`lessons_todo`, `lesson_frames`, `lesson_save`), l'utilisateur relit et valide la recette, puis Claude la retrouve avec `find_lessons` / `lesson_get` et dans `load_skill`. Un admin peut partager une leçon validée (contenu partagé « lessons » : texte + 4 miniatures ; `supabase/rovex-lessons.sql`). |
| `video.js` / `public/video-ui.js` / `public/video-engine.js` | Éditeur vidéo façon InVideo (page Éditeur vidéo, espace Créer) : projets `data/video/<id>.json`, médias et exports dans `media/video/<id>/`, timeline en opérations (`video.edit`), banques libres (Openverse sans clé ; Pixabay, Pexels, Freesound, Jamendo avec la clé gratuite de l'utilisateur, `data/video-keys.json`). Rendu sur canvas dans la fenêtre (filtres CSS, transitions, animations, textes animés, effets en JavaScript dans un iframe sandbox + Worker), export temps réel par MediaRecorder (MP4 H.264 dans Electron). Outils MCP `video_*` ; les images fixes et exports demandés par Claude sont des « jobs » pris par la fenêtre ouverte (`/api/video/jobs/*`). |
| `public/motion.js` / `public/motion-gl.js` / `public/motion-ui.js` | Motion design façon After Effects dans l'éditeur vidéo. `motion.js` : images clés (`clip.keys[chemin] = [{t, v, e}]`, courbes de Bézier, boucles), langage d'expressions sans eval (wiggle, loopOut, audio()…), formes vectorielles, particules, éclairs, matrices 3D. `motion-gl.js` : effets GPU (WebGL : correction colorimétrique, incrustation fond vert, déformations, bruit fractal…), caches de piste, calques 3D éclairés. `motion-ui.js` : losanges ◆ de l'inspecteur, éditeur de courbes, expressions, pile d'effets, masques à la plume, suivi de mouvement (job `track`), forme d'onde, préréglages d'export. Les champs acceptés sont validés dans `video.js` (`motionFields`) ; référence pour Claude : outil `video_reference`. |
| `gen.js` | Studio IA (images gratuites : Cloudflare FLUX, sinon Pollinations ; détourage des icônes avec `nativeImage`) et Prompt Booster (texte), par la fonction Supabase `rovex-gen`. |
| `crawler.js` / `cloud-crawl.js` | Exploration (YouTube, DevForum, Bluesky, Reddit, Sketchfab, dev.to, Creator Store, GitHub) ; `cloud-crawl.js` tourne en continu sur GitHub Actions et remplit la bibliothèque en ligne. |
| `studio.js` / `place.js` / `rbxupload.js` | Pont vers le serveur MCP de Roblox Studio, scripts et réglages de la place ouverte, envoi d'images sur Roblox. |
| `rbxassets.js` / `roblox-assets/` | Packs d'assets (.rbxm) importés dans `ReplicatedStorage.RovexAssets` de chaque place ouverte : copie dans le dossier `content/rovex` de Studio puis `game:GetObjects("rbxasset://rovex/…")` par `execute_luau` ; résumé pour l'outil MCP `rovex_assets` (`data/rovex-assets.json`). Monter `VERSION` quand un pack change. Depuis Studio 0.746, le Luau lancé par le MCP de Studio ne peut plus ranger de scripts ni appeler HttpService : les scripts des packs sont retirés si Studio les refuse, et `place.js` écrit ses entrées en Luau direct et son JSON à la main (testable avec l'interpréteur `luau`). |
| `blender.js` / `blender/` | Pont vers Blender : add-on Claude Blender MCP (source `blender/addon/`, boîte à outils `addon/rx.py`, vue multi-angles `addon/commands/modeling.py` ; TCP 127.0.0.1:9876, une ligne JSON par commande), schémas des 27 outils dans `blender/tools.json`, réglage `data/blender.json`. Après une modif de l'add-on : monter `version` dans `addon/blender_manifest.toml` et `ADDON_VERSION` dans `blender.js`, puis `python3 blender/build_addon.py`. Tests possibles sans Blender installé : `pip install bpy` (Python 3.13 pour Blender 5.2). |
| `meshy.js` | Meshy AI avec la clé de chaque utilisateur (gardée sur son PC, `data/meshy.json`, panneau sur la page Blender) : outils MCP `meshy_text_to_3d`, `meshy_image_to_3d`, `meshy_remesh`, `meshy_task`, `meshy_balance` (listés seulement quand une clé est enregistrée). Attend ~100 s par appel, télécharge le GLB (et FBX) dans `<données>/meshy/`, l'importe dans Blender par `blender.run()` (sommets ressoudés) et montre la miniature. `ROVEX_MESHY_URL` : autre adresse (faux serveur de test). |
| `vfx-textures.js` | Bibliothèque de textures VFX (IDs Roblox, grilles de flipbook, outil `find_vfx_textures`) et textures de build (section « Build Textures », kind `build`, outil `find_build_textures` qui montre leurs images à Claude) rangées en dossiers (`folder` : de base, « Kiki · … » dans `RAW`, et les relevés de jeux `build-textures/*.txt` lus par `parseTable`, ex. Anime TD) ; miniatures Roblox (`thumbs`). |
| `perf.js` / `errlog.js` / `public/updates-ui.js` / `public/changelog.js` | Page « Journal des mises à jour » : nouveautés de chaque version (`changelog.js`), conso de Rovex en direct (`perf.js` : processeur et mémoire du serveur et des processus de la fenêtre par `desktop.call('metrics')`, place sur le disque par dossier ; `/api/perf`), journal des erreurs (`errlog.js`, `data/errors.json` : erreurs imprévues du serveur, du MCP stdio et des pages ; `/api/errors`). `errlog.guard()` empêche une erreur imprévue d'arrêter le serveur. |
| `public/shell.js` | Cadre de l'interface : menu en sections pliables (`.nav-sec`, état dans `localStorage` `rovex-shell`), mode icônes seules (`body.rail`), barre du haut en verre au défilement, palette Ctrl+K (pages du menu + recherche dans la bibliothèque ; « / » donne le champ de recherche). Une nouvelle page = un lien dans `#nav` de `index.html`, sous le bon `.nav-sec`. |
| `public/forge/` / `public/forge-ui.js` | The Forge (4e espace du sélecteur, en plein écran par-dessus Rovex ; bouton ← de sa barre = `forgeLeave()` par `forge/rovex-bridge.js`, retour à la page d'avant ; habillage Rovex dans `forge/rovex-skin.css`, chargé après `styles.css` d'origine) : éditeur d'images (calques, filtres, styles, PSD, extensions), VFX Studio et VFX Roblox (flipbooks + Luau), IA en option avec la clé de chaque utilisateur (`localStorage` `atelier.ai.v1`). Application à part (modules ES, en français) chargée dans une iframe gardée ouverte quand on change de page ; extensions servies par `/forge/api/extensions`. Pas de service worker : il prendrait toute l'app. Pour cacher une nouveauté aux membres : `admin-only` sur le bouton et le lien, la route dans `ADMIN_PAGES`, entrée du journal `admin: true`. `forge-ui.js` a aussi le pop-up vidéo de lancement (`TEASER` : vidéo dans `public/teaser/`, montrée à chaque ouverture de Rovex tant que la version installée commence par `TEASER.version`, ex. `'2.41.'`). |
| `public/` | Interface : `index.html`, `app.js` (pages), `i18n.js` (textes en/fr/es/pt), `custom.js` (thèmes et fonds), `style.css`. |
| `supabase/` | SQL à lancer dans Supabase (SQL Editor) et la fonction Edge `rovex-gen`. |

Les pages de l'interface sont des fonctions `renderXxx()` dans `public/app.js`, branchées dans l'objet `pages` de `route()`. Quatre espaces (sélecteur en haut) : `SPACES.create`, `SPACES.resources`, `SPACES.cowork` et `SPACES.forge`.

## Règles

- **Textes de l'interface** : toujours par `t('cle')`, avec la clé ajoutée dans les **4 langues** de `public/i18n.js` (en, fr, es, pt).
- **Commentaires** en français, courts, comme le code existant. Pas de dépendance npm sans vraie raison.
- **Secrets** : aucune clé d'API dans le code ni dans les messages. Les clés partagées vivent dans les secrets Supabase (fonction `rovex-gen`) ou GitHub (`ROVEX_CRAWLER_KEY`).
- **Base Supabase** : le propriétaire lance lui-même les fichiers SQL. Une modif de base = un nouveau fichier `supabase/*.sql` qu'on peut relancer sans risque, et des fonctions de l'app qui marchent encore tant qu'il n'est pas lancé.
- **Sécurité** : les membres ne doivent jamais pouvoir faire une action d'admin ; vérifie `USER_ROUTES` / `MEMBER_ACTIONS` pour toute nouvelle route.
- **VFX** (direction artistique) : ParticleEmitter texturés, jamais Fire / Smoke / Sparkles.

## Changer l'apparence sans toucher au code

En mode développeur (Réglages → Mode développeur), Claude Desktop a l'outil `dev_set_custom` (thème, couleurs, fond animé image/GIF/vidéo, police, CSS libre) : l'app se met à jour en quelques secondes. `dev_app_info` renvoie ce guide et la personnalisation actuelle.
