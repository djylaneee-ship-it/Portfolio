import { createCanvas } from './core.js';

// ── Petite programmation créative pour la toile de bienvenue ──────────────
function roundedRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function createSampleLayers(width = 1080, height = 720) {
  const layers = [];

  // 1. Fond · Encre
  {
    const c = createCanvas(width, height);
    const ctx = c.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#121a1f');
    bg.addColorStop(0.55, '#0f1318');
    bg.addColorStop(1, '#191613');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    const glow = ctx.createRadialGradient(820, 250, 40, 820, 250, 520);
    glow.addColorStop(0, 'rgba(43, 155, 148, 0.30)');
    glow.addColorStop(0.55, 'rgba(43, 155, 148, 0.07)');
    glow.addColorStop(1, 'rgba(43, 155, 148, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    // Trame de points discrète
    ctx.fillStyle = 'rgba(243, 234, 216, 0.075)';
    for (let y = 36; y < height; y += 30) {
      for (let x = 36; x < width; x += 30) {
        ctx.beginPath();
        ctx.arc(x, y, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    layers.push({ id: 'sample_fond', name: 'Fond · Encre', canvas: c, visible: true, locked: false, opacity: 1, blendMode: 'source-over' });
  }

  // 2. Formes · Aplat
  {
    const c = createCanvas(width, height);
    const ctx = c.getContext('2d');
    // Disque solaire
    const sun = ctx.createLinearGradient(640, 120, 1010, 600);
    sun.addColorStop(0, '#ffb15c');
    sun.addColorStop(0.48, '#ff8a3d');
    sun.addColorStop(1, '#e55d2b');
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(822, 318, 224, 0, Math.PI * 2);
    ctx.fill();
    // Arc lagune
    ctx.strokeStyle = '#2b9b94';
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(822, 318, 276, Math.PI * 0.08, Math.PI * 0.72);
    ctx.stroke();
    // Bloc lagune incliné
    ctx.save();
    ctx.translate(640, 588);
    ctx.rotate(-0.16);
    roundedRect(ctx, -90, -60, 330, 138, 32);
    ctx.fillStyle = '#1f6f6b';
    ctx.fill();
    ctx.fillStyle = 'rgba(185, 230, 223, 0.9)';
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(-32 + i * 30, -10, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#b9e6df';
    ctx.font = '600 21px "Segoe UI", sans-serif';
    ctx.fillText('sans pub · sans compte', -30, 38);
    ctx.restore();
    // Petits carrés graphiques
    ctx.fillStyle = '#f3ead8';
    ctx.save();
    ctx.translate(962, 78);
    ctx.rotate(0.2);
    ctx.fillRect(-16, -16, 32, 32);
    ctx.restore();
    ctx.fillStyle = '#ff8a3d';
    for (let i = 0; i < 4; i++) roundedRect(ctx, 942 + i * 20, 606, 11, 48 - i * 7, 5), ctx.fill();
    layers.push({ id: 'sample_formes', name: 'Formes · Aplat', canvas: c, visible: true, locked: false, opacity: 1, blendMode: 'source-over' });
  }

  // 3. Papier · Affiche
  {
    const c = createCanvas(width, height);
    const ctx = c.getContext('2d');
    ctx.save();
    ctx.translate(70, 98);
    ctx.rotate(-0.025);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = 42;
    ctx.shadowOffsetY = 22;
    ctx.fillStyle = '#f3ead8';
    ctx.fillRect(0, 0, 556, 520);
    ctx.restore();
    // Ruban adhésif
    ctx.save();
    ctx.translate(582, 86);
    ctx.rotate(0.4);
    ctx.fillStyle = 'rgba(255, 177, 92, 0.85)';
    ctx.fillRect(-58, -17, 116, 34);
    ctx.restore();
    layers.push({ id: 'sample_papier', name: 'Papier · Affiche', canvas: c, visible: true, locked: false, opacity: 1, blendMode: 'source-over' });
  }

  // 4. Texte · Manifeste
  {
    const c = createCanvas(width, height);
    const ctx = c.getContext('2d');
    ctx.save();
    ctx.translate(70, 98);
    ctx.rotate(-0.025);
    const x = 50;
    ctx.fillStyle = '#15171a';
    ctx.font = '600 14px "Segoe UI", sans-serif';
    ctx.letterSpacing = '2px';
    ctx.fillText('ÉDITEUR D’IMAGES  ·  ÉDITION 2026', x, 58);
    ctx.fillStyle = '#ff8a3d';
    ctx.fillRect(x, 76, 42, 4);
    // Titre
    ctx.fillStyle = '#15171a';
    ctx.font = '700 74px Georgia, "Times New Roman", serif';
    ctx.letterSpacing = '-2px';
    ctx.fillText('L’image,', x, 176);
    ctx.fillText('sans détour.', x, 250);
    // Filet
    ctx.letterSpacing = '0px';
    ctx.fillStyle = '#15171a';
    ctx.fillRect(x, 292, 452, 1.5);
    // Paragraphe
    ctx.fillStyle = '#3b3a36';
    ctx.font = '400 21px "Segoe UI", sans-serif';
    ctx.fillText('Retouchez, composez, exportez.', x, 340);
    ctx.fillText('Vos calques restent sur votre machine.', x, 370);
    ctx.fillText('Ajoutez vos propres outils.', x, 400);
    // Pastilles de couleur
    const dots = ['#ff8a3d', '#1f6f6b', '#101318', '#f3ead8'];
    dots.forEach((col, i) => {
      ctx.beginPath();
      ctx.arc(x + 14 + i * 36, 458, 13, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      if (col === '#f3ead8') {
        ctx.strokeStyle = 'rgba(21, 23, 26, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    });
    ctx.fillStyle = '#77736a';
    ctx.font = '600 11px "Segoe UI", sans-serif';
    ctx.letterSpacing = '1.6px';
    ctx.fillText('THE FORGE  /  ROVEX HUB', x, 492);
    ctx.restore();
    layers.push({ id: 'sample_texte', name: 'Texte · Manifeste', canvas: c, visible: true, locked: false, opacity: 1, blendMode: 'source-over' });
  }
  return layers;
}
