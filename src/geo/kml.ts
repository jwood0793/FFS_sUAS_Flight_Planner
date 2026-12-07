import * as turf from '@turf/turf';
import type { Area, LonLat } from './shapes';

export interface KmlInput {
  name: string;
  flightGeography: Area;
  buffered: Area;
  notamCircle?: { center: LonLat; radiusM: number };
  lrz: { name: string; at: LonLat }[];
  /** Route centerline waypoints, for a route corridor. */
  route?: LonLat[];
  altitudeFt: number;
  description?: string;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const coord = (c: number[]) => `${c[0].toFixed(7)},${c[1].toFixed(7)},0`;

function polygonsOf(area: Area): number[][][][] {
  return area.geometry.type === 'Polygon' ? [area.geometry.coordinates] : area.geometry.coordinates;
}

function polygonKml(area: Area): string {
  const polys = polygonsOf(area).map((rings) => {
    const [outer, ...holes] = rings;
    return `<Polygon><outerBoundaryIs><LinearRing><coordinates>${outer.map(coord).join(' ')}</coordinates></LinearRing></outerBoundaryIs>${holes
      .map((h) => `<innerBoundaryIs><LinearRing><coordinates>${h.map(coord).join(' ')}</coordinates></LinearRing></innerBoundaryIs>`)
      .join('')}</Polygon>`;
  });
  return polys.length === 1 ? polys[0] : `<MultiGeometry>${polys.join('')}</MultiGeometry>`;
}

export function toKml(input: KmlInput): string {
  const placemarks: string[] = [];
  placemarks.push(
    `<Placemark><name>Flight area</name><styleUrl>#fg</styleUrl><description>${esc(
      `Planned max altitude ${input.altitudeFt} ft AGL`,
    )}</description>${polygonKml(input.flightGeography)}</Placemark>`,
  );
  placemarks.push(
    `<Placemark><name>Buffered operating area</name><styleUrl>#buf</styleUrl><description>Flight area plus contingency margin and ground-risk buffer</description>${polygonKml(
      input.buffered,
    )}</Placemark>`,
  );
  if (input.notamCircle) {
    const circle = turf.circle(input.notamCircle.center, input.notamCircle.radiusM, { units: 'meters', steps: 72 });
    placemarks.push(
      `<Placemark><name>NOTAM point and radius</name><styleUrl>#notam</styleUrl><description>${esc(
        `Center ${input.notamCircle.center[1].toFixed(5)}, ${input.notamCircle.center[0].toFixed(5)}; radius ${(input.notamCircle.radiusM / 1852).toFixed(1)} NM`,
      )}</description>${polygonKml(circle as Area)}</Placemark>`,
    );
  }
  if (input.route && input.route.length >= 2) {
    placemarks.push(
      `<Placemark><name>Route centerline</name><styleUrl>#route</styleUrl><LineString><tessellate>1</tessellate><coordinates>${input.route.map(coord).join(' ')}</coordinates></LineString></Placemark>`,
    );
    input.route.forEach((w, i) => placemarks.push(`<Placemark><name>WP ${i + 1}</name><Point><coordinates>${coord(w)}</coordinates></Point></Placemark>`));
  }
  for (const p of input.lrz) {
    placemarks.push(`<Placemark><name>${esc(p.name)}</name><Point><coordinates>${coord(p.at)}</coordinates></Point></Placemark>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
<Document>
<name>${esc(input.name)}</name>
${input.description ? `<description>${esc(input.description)}</description>` : ''}
<Style id="fg"><LineStyle><color>ff0000ff</color><width>3</width></LineStyle><PolyStyle><color>400000ff</color></PolyStyle></Style>
<Style id="buf"><LineStyle><color>ff00a5ff</color><width>2</width></LineStyle><PolyStyle><color>2000a5ff</color></PolyStyle></Style>
<Style id="route"><LineStyle><color>ffffffff</color><width>2</width></LineStyle></Style>
<Style id="notam"><LineStyle><color>ffff00ff</color><width>2</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>
${placemarks.join('\n')}
</Document>
</kml>
`;
}
