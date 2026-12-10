import L from 'leaflet';

export function attachResilientDarkLayers(
  map: L.Map,
  container: HTMLElement,
): () => void {
  // Base dark tactical graticule canvas so map never appears blank even offline
  const GridLayer = L.GridLayer.extend({
    createTile(coords: L.Coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x;
      tile.height = size.y;
      const ctx = tile.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#090E1A';
        ctx.fillRect(0, 0, size.x, size.y);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.lineWidth = 1;
        ctx.strokeRect(0, 0, size.x, size.y);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.font = '10px monospace';
        ctx.fillText(`${coords.z}/${coords.x}/${coords.y}`, 6, 14);
      }
      return tile;
    },
  });

  const grid = new (GridLayer as unknown as new (opts?: L.GridLayerOptions) => L.GridLayer)({
    zIndex: 0,
  });
  grid.addTo(map);

  const cartoLayer = L.tileLayer(
    'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 18,
      zIndex: 1,
    },
  ).addTo(map);

  let switchedToOsm = false;
  let errorCount = 0;

  cartoLayer.on('tileerror', () => {
    errorCount += 1;
    if (!switchedToOsm && errorCount >= 3) {
      switchedToOsm = true;
      map.removeLayer(cartoLayer);
      container.classList.add('osm-dark-fallback');
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 18,
        zIndex: 1,
      }).addTo(map);
    }
  });

  // Ensure Leaflet recalculates size after Framer Motion mount transition
  const t1 = window.setTimeout(() => map.invalidateSize(), 120);
  const t2 = window.setTimeout(() => map.invalidateSize(), 350);

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(container);
  }

  return () => {
    window.clearTimeout(t1);
    window.clearTimeout(t2);
    resizeObserver?.disconnect();
    container.classList.remove('osm-dark-fallback');
  };
}
