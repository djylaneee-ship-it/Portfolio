// @id com.atelier.exemple.filtres
// @name Filtres créatifs
// @version 1.0.0
// @author Atelier
// @description Ajoute deux filtres au menu Filtre : Duotone Atelier et Vintage 78. Idéal pour découvrir api.addFilter.
Atelier.registerPlugin({
  id: 'com.atelier.exemple.filtres',
  name: 'Filtres créatifs',
  version: '1.0.0',
  author: 'Atelier',
  description: 'Ajoute deux filtres au menu Filtre : Duotone Atelier et Vintage 78.',
  setup(api) {
    api.addFilter({
      id: 'duotone-atelier',
      label: 'Duotone Atelier',
      apply(imageData) {
        const d = imageData.data;
        for (let i = 0; i < d.length; i += 4) {
          if (!d[i + 3]) continue;
          // Luminance perceptuelle, puis virage encre → pêche.
          const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
          const t = Math.pow(l, 0.92);
          d[i] = 14 + t * 241;
          d[i + 1] = 19 + t * 198;
          d[i + 2] = 28 + t * 132;
        }
      }
    });

    api.addFilter({
      id: 'vintage-78',
      label: 'Vintage 78',
      apply(imageData) {
        const d = imageData.data;
        for (let i = 0; i < d.length; i += 4) {
          if (!d[i + 3]) continue;
          const r = d[i], g = d[i + 1], b = d[i + 2];
          const gray = 0.299 * r + 0.587 * g + 0.114 * b;
          // Désaturation partielle, noirs délavés et dominante chaude.
          const nr = gray + (r - gray) * 0.72;
          const ng = gray + (g - gray) * 0.66;
          const nb = gray + (b - gray) * 0.55;
          const grain = ((i * 37 + (i >> 3) * 17) % 13) - 6;
          d[i] = Math.max(0, Math.min(255, nr * 0.93 + 22 + grain));
          d[i + 1] = Math.max(0, Math.min(255, ng * 0.9 + 17 + grain));
          d[i + 2] = Math.max(0, Math.min(255, nb * 0.82 + 10 + grain));
        }
      }
    });
  }
});
