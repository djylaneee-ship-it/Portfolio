// @id com.atelier.exemple.etoile
// @name Tampon étoile
// @version 1.0.0
// @author Atelier
// @description Ajoute un outil de tampon (étoile, cœur, éclat — raccourci J) et un panneau Créatif avec palette et effets rapides.
function drawStar(ctx, x, y, outer, inner, points, rotation) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i * Math.PI) / points;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function drawHeart(ctx, x, y, size) {
  const s = size / 2;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.86);
  ctx.bezierCurveTo(x - s * 1.45, y - s * 0.1, x - s * 0.62, y - s * 1.12, x, y - s * 0.38);
  ctx.bezierCurveTo(x + s * 0.62, y - s * 1.12, x + s * 1.45, y - s * 0.1, x, y + s * 0.86);
  ctx.closePath();
  ctx.fill();
}

function drawSparkle(ctx, x, y, size) {
  const s = size / 2;
  ctx.beginPath();
  ctx.moveTo(x, y - s);
  ctx.quadraticCurveTo(x + s * 0.16, y - s * 0.16, x + s, y);
  ctx.quadraticCurveTo(x + s * 0.16, y + s * 0.16, x, y + s);
  ctx.quadraticCurveTo(x - s * 0.16, y + s * 0.16, x - s, y);
  ctx.quadraticCurveTo(x - s * 0.16, y - s * 0.16, x, y - s);
  ctx.closePath();
  ctx.fill();
}

function stamp(tool, pt, ctx) {
  const size = Number(ctx.options.size) || 44;
  ctx.ctx.save();
  ctx.ctx.fillStyle = ctx.color.fg;
  ctx.ctx.globalAlpha = 0.96;
  if (ctx.options.motif === 'coeur') drawHeart(ctx.ctx, pt.x, pt.y, size);
  else if (ctx.options.motif === 'eclat') drawSparkle(ctx.ctx, pt.x, pt.y, size * 1.15);
  else drawStar(ctx.ctx, pt.x, pt.y, size / 2, size * 0.22, 5, -Math.PI / 2);
  ctx.ctx.restore();
  ctx.markDirty();
  tool._last = pt;
  tool._dirty = true;
}

Atelier.registerPlugin({
  id: 'com.atelier.exemple.etoile',
  name: 'Tampon étoile',
  version: '1.0.0',
  author: 'Atelier',
  description: 'Ajoute un outil de tampon (étoile, cœur, éclat — raccourci J) et un panneau Créatif avec palette et effets rapides.',
  setup(api) {
    api.addTool({
      id: 'tampon-etoile',
      name: 'Tampon étoile',
      shortcut: 'J',
      group: 7,
      cursor: 'crosshair',
      commitLabel: 'Tampon étoile',
      icon: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3.2 2.6 5.4 5.9.8-4.3 4.2 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.2 5.9-.8L12 3.2Z"/></svg>',
      options: [
        { type: 'select', key: 'motif', label: 'Motif', default: 'etoile', choices: [{ value: 'etoile', label: 'Étoile' }, { value: 'coeur', label: 'Cœur' }, { value: 'eclat', label: 'Éclat' }] },
        { type: 'range', key: 'size', label: 'Taille', min: 12, max: 140, step: 2, default: 44, unit: 'px' }
      ],
      onDown(pt, ctx) {
        this._drawing = true;
        this._last = null;
        this._dirty = false;
        stamp(this, pt, ctx);
      },
      onMove(pt, ctx) {
        if (!this._drawing) return;
        const size = Number(ctx.options.size) || 44;
        if (this._last && Math.hypot(pt.x - this._last.x, pt.y - this._last.y) < size * 0.42) return;
        stamp(this, pt, ctx);
      },
      onUp(pt, ctx) {
        this._drawing = false;
        if (this._dirty) ctx.markDirty();
      }
    });

    api.addPanel({
      id: 'creatif',
      title: 'Créatif',
      render(container, panelApi) {
        container.innerHTML = `
          <h4>Palette express</h4>
          <div class="plugin-actions" data-palette>
            <button type="button" class="plugin-btn" data-color="#ff8a3d">Orange</button>
            <button type="button" class="plugin-btn" data-color="#2b9b94">Lagune</button>
            <button type="button" class="plugin-btn" data-color="#f3ead8">Crème</button>
            <button type="button" class="plugin-btn" data-color="#101318">Encre</button>
          </div>
          <h4 style="margin-top:12px">Effets rapides</h4>
          <div class="plugin-actions" data-effects>
            <button type="button" class="plugin-btn" data-act="invert">Inverser</button>
            <button type="button" class="plugin-btn" data-act="sepia">Sépia</button>
            <button type="button" class="plugin-btn" data-act="gray">Niveaux de gris</button>
          </div>
          <p class="plugin-note">Cette extension montre comment ajouter un outil, un panneau et des commandes. Cliquez sur un bouton pour changer la couleur d’avant-plan ou appliquer un effet au calque actif.</p>`;
        container.querySelector('[data-palette]').addEventListener('click', (evt) => {
          const btn = evt.target.closest('[data-color]');
          if (!btn) return;
          panelApi.setForeground(btn.dataset.color);
          panelApi.toast('Couleur d’avant-plan : ' + btn.dataset.color, 'info');
        });
        container.querySelector('[data-effects]').addEventListener('click', (evt) => {
          const btn = evt.target.closest('[data-act]');
          if (!btn) return;
          if (btn.dataset.act === 'invert') panelApi.actions.filterInvert(panelApi.doc);
          else if (btn.dataset.act === 'sepia') panelApi.actions.filterSepia(panelApi.doc);
          else if (btn.dataset.act === 'gray') panelApi.actions.filterGrayscale(panelApi.doc);
        });
      }
    });
  }
});
