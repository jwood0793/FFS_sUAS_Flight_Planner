import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Feature, FeatureCollection } from 'geojson';
import type { FlightShape, LonLat } from '../geo/shapes';
import type { Geometry } from '../plan';
import type { AirspaceReport } from '../checks';

export type DrawMode = 'none' | 'circle' | 'polygon' | 'corridor' | 'lrz' | 'helo';

const ll = (c: LonLat): L.LatLngExpression => [c[1], c[0]];

const STYLE = {
  flight: { color: '#1d4ed8', weight: 3, fillOpacity: 0.15 },
  buffer: { color: '#ea8a00', weight: 2, dashArray: '6 6', fillOpacity: 0.06 },
  notam: { color: '#c026d3', weight: 2, dashArray: '2 6', fill: false },
  mtr: { color: '#7c4a1e', weight: 1, fillColor: '#b07a43', fillOpacity: 0.18 },
  ring: { color: '#b3261e', weight: 1.5, dashArray: '4 4', fill: false },
  highlight: { color: '#e11d48', weight: 3, fillOpacity: 0.25 },
  draft: { color: '#1d4ed8', weight: 2, dashArray: '4 4' },
};

export class MapView {
  map: L.Map;
  private planLayer = L.layerGroup();
  private draftLayer = L.layerGroup();
  private hazardLayer = L.layerGroup();
  private highlightLayer = L.layerGroup();
  private markLayer = L.layerGroup();
  mode: DrawMode = 'none';
  draft: LonLat[] = [];
  onTap: (at: LonLat) => void = () => {};

  constructor(el: HTMLElement) {
    this.map = L.map(el, { zoomControl: true, attributionControl: true }).setView([29.65, -82.32], 7);
    const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    });
    const imagery = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Imagery &copy; Esri',
    });
    osm.addTo(this.map);
    L.control
      .layers(
        { Streets: osm, Imagery: imagery },
        { 'Airspace hazards': this.hazardLayer, 'Flight area': this.planLayer },
        { position: 'topright' },
      )
      .addTo(this.map);
    this.hazardLayer.addTo(this.map);
    this.planLayer.addTo(this.map);
    this.draftLayer.addTo(this.map);
    this.highlightLayer.addTo(this.map);
    this.markLayer.addTo(this.map);
    L.control.scale({ imperial: true, metric: false }).addTo(this.map);
    this.map.on('click', (e: L.LeafletMouseEvent) => this.onTap([e.latlng.lng, e.latlng.lat]));
  }

  setCursor(mode: DrawMode) {
    this.mode = mode;
    this.map.getContainer().style.cursor = mode === 'none' ? '' : 'crosshair';
  }

  drawDraft(kind: 'polygon' | 'corridor', pts: LonLat[]) {
    this.draftLayer.clearLayers();
    pts.forEach((p) => L.circleMarker(ll(p), { radius: 6, color: '#1d4ed8', fillOpacity: 1 }).addTo(this.draftLayer));
    if (pts.length >= 2) {
      const latlngs = pts.map(ll);
      if (kind === 'polygon') L.polygon(latlngs, STYLE.draft).addTo(this.draftLayer);
      else L.polyline(latlngs, STYLE.draft).addTo(this.draftLayer);
    }
  }

  clearDraft() {
    this.draftLayer.clearLayers();
  }

  drawPlan(
    shape: FlightShape | null,
    geo: Geometry | null,
    lrz: { name: string; at: LonLat }[],
    fit = false,
    helo: { name: string; at: LonLat }[] = [],
    /** Draw the NWCG Fire Traffic Area rings around the flight area (wildland fire incidents). */
    fta = false,
  ) {
    this.planLayer.clearLayers();
    if (geo) {
      L.geoJSON(geo.buffered as never, { style: STYLE.buffer, interactive: false }).addTo(this.planLayer);
      L.geoJSON(geo.flight as never, { style: STYLE.flight, interactive: false }).addTo(this.planLayer);
      if (shape?.kind !== 'circle') {
        L.circle(ll(geo.notam.center), { radius: geo.notam.radiusM, ...STYLE.notam, interactive: false }).addTo(this.planLayer);
      }
      if (shape?.kind === 'corridor') {
        L.polyline(shape.waypoints.map(ll), { color: '#1d4ed8', weight: 1, dashArray: '2 4' }).addTo(this.planLayer);
      }
      if (fit) this.map.fitBounds(L.geoJSON(geo.buffered as never).getBounds(), { padding: [24, 24] });
    }
    for (const p of lrz) {
      L.circleMarker(ll(p.at), { radius: 9, color: '#065f46', weight: 3, fillColor: '#34d399', fillOpacity: 1 })
        .bindTooltip(p.name, { permanent: true, direction: 'top', className: 'lbl', offset: [0, -8] })
        .addTo(this.planLayer);
    }
    if (geo && fta) {
      // NWCG PMS 515 / PMS 520: 12 NM initial contact ring, 7 NM no-communication ring.
      for (const [nm, label] of [[12, 'FTA 12 NM: initial contact'], [7, 'FTA 7 NM: no-comm, hold']] as const) {
        const c = L.circle(ll(geo.center), { radius: nm * 1852, color: '#c2410c', weight: 1.5, dashArray: '8 6', fill: false, interactive: false }).addTo(this.planLayer);
        const north = c.getBounds().getNorth();
        L.circleMarker([north, geo.center[0]], { radius: 0, opacity: 0, fillOpacity: 0, interactive: false })
          .bindTooltip(label, { permanent: true, direction: 'top', className: 'lbl', offset: [0, 0] })
          .addTo(this.planLayer);
      }
    }
    for (const h of helo) {
      // POL V.1.i: 2 NM between the UAS and helicopters.
      L.circle(ll(h.at), { radius: 2 * 1852, color: '#7c3aed', weight: 1.5, dashArray: '3 5', fill: false, interactive: false }).addTo(this.planLayer);
      L.circleMarker(ll(h.at), { radius: 8, color: '#5b21b6', weight: 3, fillColor: '#c4b5fd', fillOpacity: 1 })
        .bindTooltip(h.name, { permanent: true, direction: 'top', className: 'lbl', offset: [0, -8] })
        .addTo(this.planLayer);
    }
  }

  drawReport(report: AirspaceReport | null) {
    this.hazardLayer.clearLayers();
    this.highlightLayer.clearLayers();
    if (!report) return;
    const view = this.map.getBounds().pad(1);
    for (const c of report.corridors) {
      const g = L.geoJSON({ type: 'FeatureCollection', features: c.pieces } as never, { style: STYLE.mtr, interactive: false });
      if (!view.intersects(g.getBounds())) continue;
      g.addTo(this.hazardLayer);
      const mid = c.centerline.geometry && L.geoJSON(c.centerline as never).getBounds().getCenter();
      if (mid) L.tooltip({ permanent: true, className: 'lbl', direction: 'center' }).setLatLng(mid).setContent(c.ident).addTo(this.hazardLayer);
    }
    for (const r of report.rings) {
      const c = r.a.point.geometry.coordinates as LonLat;
      L.circle(ll(c), { radius: r.nm * 1852, ...STYLE.ring, interactive: false }).addTo(this.hazardLayer);
      L.circleMarker(ll(c), { radius: 4, color: '#b3261e', fillOpacity: 1 })
        .bindTooltip(`${r.a.ident} (${r.nm} NM)`, { direction: 'top', className: 'lbl' })
        .addTo(this.hazardLayer);
    }
    for (const check of report.checks) {
      if (check.id === 'mtr' || check.id === 'standoff' || check.id === 'deconfliction' || check.id === 'obstacles') continue;
      for (const f of check.findings) {
        if (!f.shape || f.status === 'clear') continue;
        const color = f.status === 'stop' ? '#b3261e' : '#c27c00';
        L.geoJSON(f.shape as never, { style: { color, weight: 2, fillOpacity: 0.12 }, interactive: false }).addTo(this.hazardLayer);
      }
    }
  }

  /** Marks a typed-in point with a crosshair. With center, also moves the map to it. */
  setMark(at: LonLat | null, label = '', center = false) {
    this.markLayer.clearLayers();
    if (!at) return;
    const svg =
      '<svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">' +
      '<circle cx="20" cy="20" r="9" fill="none" stroke="#fff" stroke-width="5"/>' +
      '<path d="M20 2v10M20 28v10M2 20h10M28 20h10" stroke="#fff" stroke-width="5"/>' +
      '<circle cx="20" cy="20" r="9" fill="none" stroke="#111827" stroke-width="2.5"/>' +
      '<path d="M20 2v10M20 28v10M2 20h10M28 20h10" stroke="#111827" stroke-width="2.5"/>' +
      '<circle cx="20" cy="20" r="2.5" fill="#dc2626"/></svg>';
    // Not interactive, so a tap on it still reaches the map (e.g. to set a circle center).
    L.marker(ll(at), {
      icon: L.divIcon({ html: svg, className: 'mark-icon', iconSize: [40, 40], iconAnchor: [20, 20] }),
      interactive: false,
      keyboard: false,
    })
      .bindTooltip(label, { permanent: true, direction: 'right', className: 'lbl', offset: [16, 0] })
      .addTo(this.markLayer);
    if (center) this.map.setView(ll(at), Math.max(this.map.getZoom(), 13));
  }

  highlight(shape: Feature | FeatureCollection | undefined) {
    this.highlightLayer.clearLayers();
    if (!shape) return;
    const g = L.geoJSON(shape as never, {
      style: STYLE.highlight,
      pointToLayer: (_f, latlng) => L.circleMarker(latlng, { radius: 10, ...STYLE.highlight }),
    }).addTo(this.highlightLayer);
    const b = g.getBounds();
    if (b.isValid()) this.map.fitBounds(b, { padding: [30, 30], maxZoom: 13 });
  }

  locate(): Promise<LonLat> {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('Location not available'));
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const at: LonLat = [p.coords.longitude, p.coords.latitude];
          this.map.setView(ll(at), 14);
          resolve(at);
        },
        (e) => reject(new Error(e.message)),
        { enableHighAccuracy: true, timeout: 15000 },
      );
    });
  }
}
