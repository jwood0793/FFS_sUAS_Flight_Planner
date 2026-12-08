import './styles.css';
import { MapView, type DrawMode } from './ui/map';
import { $, esc, download, STATUS_LABEL } from './ui/dom';
import { DEFAULT_PLAN, planGeometry, runChecks, authInput, planWindow, effectiveLight, crewedReport, type Plan, type Geometry, type RunResult } from './plan';
import { evaluateWeather, fmtTime, type WeatherReport } from './checks/weather';
import { loadWeather, type WeatherData } from './data/weather';
import { AIRCRAFT_PRESETS, preset } from './weather/aircraft';
import { checkAuthorization, PATH_LABEL } from './checks/authorization';
import { ON_SCENE_LABEL, SEPARATION_LABEL, ADSB_LABEL, ftaApplies } from './checks/crewed';
import { fieldReferenceHtml } from './ui/fieldRef';
import { ALTIMETER_HELP } from './ui/help';
import { worst } from './checks/types';
import { isComplete, type LonLat } from './geo/shapes';
import { toKml } from './geo/kml';
import { parseCoordinates, formatDDM, formatDD } from './geo/coords';
import { ftToM, mToFt, mphToMs, fmtNm, mToNm, nmToM } from './geo/units';
import { PROVISIONS, AUTHORIZATIONS } from './rules/provisions';
import { downloadPack, packSummary, clearPack } from './data/store';
import { DATASETS } from './data/sources';
import { plainError } from './data/errors';
import { effectiveEnd } from './data/arcgis';
import type { CheckResult } from './checks/types';
import { briefModel, renderBriefTab, readyChip, type BriefModel, type PopulationInput } from './ui/briefView';
import { loadPopulation, populationSaved, type PopulationGrid, type PopulationResult } from './data/population';
import { populationReport, type PopulationReport } from './checks/population';
import { briefText, briefHtml } from './brief/brief';
import { loadFrequencies, frequenciesSaved, type FreqResult } from './data/freq';
import { frequencyPlan, type FreqPlan } from './checks/frequencies';
import { parseAltimeterSetting, altimeterReport, nearestAltimeter, settingErrorFt, mslToAgl, aglToMsl, hpaToInHg } from './weather/altimeter';
import { groundElevation } from './data/elevation';
import { barometerAvailable, readBarometer, isNative } from './native/barometer';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { baroReport, PHONE_TYPICAL_ERROR_HPA } from './weather/baro';
import { notamDraft } from './notam/notam';
import { cToF } from './weather/physics';
import { STATION_RANGE_NM } from './checks/weather';
import { loadDisplay, saveDisplay, applyDisplay, toggleSun, setTheme, THEME_LABEL, TEXT_LABEL, type Display, type Theme, type TextSize } from './ui/display';

const STORE_KEY = 'ffs-plan-v1';

function loadPlan(): Plan {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      return {
        ...structuredClone(DEFAULT_PLAN),
        ...saved,
        aircraft: { ...DEFAULT_PLAN.aircraft, ...(saved.aircraft ?? {}) },
        brief: { ...structuredClone(DEFAULT_PLAN.brief), ...(saved.brief ?? {}) },
        crewed: { ...structuredClone(DEFAULT_PLAN.crewed), ...(saved.crewed ?? {}) },
        altimeter: { ...DEFAULT_PLAN.altimeter, ...(saved.altimeter ?? {}) },
        notam: { ...DEFAULT_PLAN.notam, ...(saved.notam ?? {}) },
      };
    }
  } catch {
    /* storage unavailable */
  }
  return structuredClone(DEFAULT_PLAN);
}
function savePlan() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(plan));
  } catch {
    /* storage unavailable */
  }
}

let plan = loadPlan();
let geo: Geometry | null = null;
let result: RunResult | null = null;
let weather: WeatherData | null = null;
let population: PopulationResult | null = null;
let freqData: FreqResult | null = null;
/** Frequency list for the current geometry and check run, worked out once per run and mission. */
let freqCache: { geo: Geometry; result: RunResult; data: FreqResult | null; mission: string; nm: number; plan: FreqPlan } | null = null;
/** Census population for the current geometry, worked out once per geometry. */
let popCache: { geo: Geometry; grid: PopulationGrid; report: PopulationReport | null } | null = null;
let weatherLoading = false;
let running: AbortController | null = null;
let draftKind: 'polygon' | 'corridor' | null = null;
let draftPts: LonLat[] = [];
let corridorWidthFt = plan.shape?.kind === 'corridor' ? Math.round(mToFt(plan.shape.widthM)) : 500;
let circleRadiusNm = plan.shape?.kind === 'circle' ? Math.round(mToNm(plan.shape.radiusM) * 100) / 100 : 0.25;

const mapView = new MapView($('#map'));
/** Message under the coordinate box: a parse error, or null. */
let coordError: string | null = null;
let coordNote = '';
let coordText = plan.mark?.text ?? '';

// ---------- Tabs ----------
/** Settles once the Tools tab has rendered (it loads saved-data summaries first). */
let toolsReady: Promise<void> = Promise.resolve();
function showTab(name: string) {
  document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  for (const t of ['area', 'checks', 'brief', 'data']) $(`#tab-${t}`).classList.toggle('hidden', t !== name);
  $('#area-actions').classList.toggle('hidden', name !== 'area');
  if (name === 'data') toolsReady = renderData();
  if (name === 'brief') renderBrief();
}
document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab!)));

// ---------- Display: theme, sunlight mode, text size ----------
let display: Display = loadDisplay();
function useDisplay(d: Display) {
  display = d;
  saveDisplay(d);
  applyDisplay(d);
  const sun = $('#sun-btn');
  sun.setAttribute('aria-pressed', String(d.theme === 'sun'));
  sun.title = d.theme === 'sun' ? 'Sunlight mode is on. Tap to turn it off.' : 'Sunlight mode: high contrast, larger text';
  renderDisplaySettings();
  // The panel may have changed size with the text scale.
  requestAnimationFrame(() => mapView?.map.invalidateSize());
}
$('#sun-btn').addEventListener('click', () => useDisplay(toggleSun(display)));
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyDisplay(display));

function displaySettingsHtml(): string {
  const seg = (attr: string, cur: string, labels: Record<string, string>, cls = '') =>
    `<div class="seg ${cls}">${Object.entries(labels)
      .map(([k, t]) => `<button class="btn" type="button" data-${attr}="${k}" aria-pressed="${k === cur}">${esc(t)}</button>`)
      .join('')}</div>`;
  return `<h2>Display</h2>
    <p class="hint">Sunlight is black on white with heavier lines and larger text, for a bright screen outdoors. The sun button at the top turns it on and off.</p>
    ${seg('theme', display.theme, THEME_LABEL)}
    <h3>Text size</h3>
    ${seg('textsize', display.text, TEXT_LABEL, 'seg3')}
    ${display.theme === 'sun' && display.text === 'normal' ? '<p class="hint">Sunlight mode shows Normal text at the Large size.</p>' : ''}`;
}
function renderDisplaySettings() {
  const el = document.getElementById('display-settings');
  if (!el) return;
  el.innerHTML = displaySettingsHtml();
  el.querySelectorAll<HTMLButtonElement>('[data-theme]').forEach((b) =>
    b.addEventListener('click', () => useDisplay(setTheme(display, b.dataset.theme as Theme))),
  );
  el.querySelectorAll<HTMLButtonElement>('[data-textsize]').forEach((b) =>
    b.addEventListener('click', () => useDisplay({ ...display, text: b.dataset.textsize as TextSize })),
  );
}

// ---------- Map size (phones and upright tablets) ----------
type MapSize = 'half' | 'small' | 'off';
const MAP_SIZE_KEY = 'ffs-map-size';
let mapSize: MapSize = (() => {
  try {
    const v = localStorage.getItem(MAP_SIZE_KEY);
    return v === 'small' || v === 'off' ? v : 'half';
  } catch {
    return 'half';
  }
})();
function applyMapSize(size: MapSize) {
  mapSize = size;
  document.body.classList.toggle('map-small', size === 'small');
  document.body.classList.toggle('map-off', size === 'off');
  const btn = $('#map-size');
  btn.textContent = { half: 'Map: half', small: 'Map: small', off: 'Map: off' }[size];
  btn.setAttribute('aria-label', `Map size: ${size}. Tap to change.`);
  try {
    localStorage.setItem(MAP_SIZE_KEY, size);
  } catch {
    /* storage unavailable */
  }
  // Leaflet needs to measure the new size once the layout has settled.
  requestAnimationFrame(() => mapView?.map.invalidateSize());
}
$('#map-size').addEventListener('click', () => applyMapSize(({ half: 'small', small: 'off', off: 'half' } as const)[mapSize]));
applyMapSize(mapSize);
/** Drawing or centering needs the map, so bring it back if it was hidden. */
function needMap() {
  if (mapSize === 'off') applyMapSize('half');
}

// ---------- Network status ----------
function renderNet() {
  const el = $('#net');
  el.textContent = navigator.onLine ? 'Online' : 'Offline';
  el.classList.toggle('offline', !navigator.onLine);
}
window.addEventListener('online', renderNet);
window.addEventListener('offline', renderNet);
renderNet();

// ---------- Geometry ----------
function recompute(fit = false) {
  try {
    geo = isComplete(plan.shape) ? planGeometry(plan) : null;
  } catch (e) {
    console.error(e);
    geo = null;
  }
  drawPlanLayer(fit);
  savePlan();
}

function drawPlanLayer(fit = false) {
  mapView.drawPlan(plan.shape, geo, plan.lrz, fit, plan.crewed.helo, ftaApplies(plan.mission, plan.crewed));
}

function invalidateResults() {
  if (result) {
    result = null;
    weather = null;
    mapView.drawReport(null);
    renderChecks();
  }
}

// ---------- Area tab ----------
function modeHint(): string {
  switch (mapView.mode) {
    case 'circle':
      return 'Tap the map to set the center (the NOTAM point). Set the radius below.';
    case 'polygon':
      return `Tap the map to add corners (${draftPts.length} so far). Tap Finish when done.`;
    case 'corridor':
      return `Tap the map to add route waypoints (${draftPts.length} so far). Tap Finish when done.`;
    case 'lrz':
      return 'Tap the map to drop a launch/recovery zone pin.';
    case 'helo':
      return 'Tap the map where helicopters work: dip site, helispot, bucket drops or helibase. The app measures the 2 NM separation.';
    default:
      return plan.shape ? 'Area drawn. Pick a tool to redraw it, or run the check.' : 'Pick a shape, then tap the map to draw the area you plan to fly.';
  }
}

function renderArea() {
  const b = geo?.buffer;
  const bufLines = b
    ? b.parts.map((p) => `<dt>${esc(p.label)}</dt><dd>${Math.round(mToFt(p.meters))} ft</dd>`).join('') +
      `<dt><strong>Total buffer</strong></dt><dd><strong>${Math.round(mToFt(b.totalM))} ft</strong></dd>`
    : '';
  const notam = geo
    ? `<dt>NOTAM point</dt><dd>${geo.notam.center[1].toFixed(5)}, ${geo.notam.center[0].toFixed(5)}</dd>
       <dt>NOTAM radius</dt><dd>${(Math.ceil(mToNm(geo.notam.radiusM) * 10) / 10).toFixed(1)} NM (${Math.round(mToFt(geo.notam.radiusM)).toLocaleString('en-US')} ft)</dd>
       <dt></dt><dd>Covers the flight area and its buffer. Details to file are on the Tools tab.</dd>`
    : '';
  const pressed = (m: DrawMode) => String(mapView.mode === m);
  $('#tab-area').innerHTML = `
    <h2>Flight area</h2>
    <div class="row coord-row">
      <label class="field">Go to coordinates (lat, long)
        <input id="coord" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go"
          placeholder="29 39.096 N, 82 19.488 W" value="${esc(coordText)}" /></label>
      <button class="btn primary" id="coord-go">Go</button>
    </div>
    ${
      coordError
        ? `<p class="hint err" role="alert">${esc(coordError)}</p>`
        : plan.mark
          ? `<p class="hint">Marked <strong>${esc(formatDDM(plan.mark.at))}</strong> (${esc(formatDD(plan.mark.at))}).${coordNote ? ` ${esc(coordNote)}` : ''}</p>
             <div class="row">
               <button class="btn" id="mark-circle">Circle around it</button>
               <button class="btn" id="mark-center">Center map</button>
               <button class="btn" id="mark-clear">Remove mark</button>
             </div>`
          : '<p class="hint">Decimal degrees, degrees and decimal minutes, or degrees minutes seconds.</p>'
    }
    <div class="seg" role="group" aria-label="Drawing tool">
      <button class="btn" data-mode="circle" aria-pressed="${pressed('circle')}">Circle</button>
      <button class="btn" data-mode="polygon" aria-pressed="${pressed('polygon')}">Polygon</button>
      <button class="btn" data-mode="corridor" aria-pressed="${pressed('corridor')}">Route</button>
      <button class="btn" data-mode="lrz" aria-pressed="${pressed('lrz')}">LRZ pin</button>
      <button class="btn" data-mode="helo" aria-pressed="${pressed('helo')}">Helo pin</button>
    </div>
    <p class="hint" id="hint">${esc(modeHint())}</p>
    <div class="row ${mapView.mode === 'polygon' || mapView.mode === 'corridor' ? '' : 'hidden'}">
      <button class="btn" id="undo">Undo point</button>
      <button class="btn primary" id="finish">Finish</button>
    </div>
    <div class="row">
      <label class="field ${plan.shape?.kind === 'circle' || mapView.mode === 'circle' ? '' : 'hidden'}">Radius (NM)
        <input id="radius" type="number" inputmode="decimal" min="0.05" step="0.05" value="${circleRadiusNm}" /></label>
      <label class="field ${plan.shape?.kind === 'corridor' || mapView.mode === 'corridor' ? '' : 'hidden'}">Route width, total (ft)
        <input id="width" type="number" inputmode="numeric" min="50" step="50" value="${corridorWidthFt}" /></label>
    </div>
    <div class="row">
      <button class="btn" id="locate">Use my location</button>
      ${plan.lrz.length ? '<button class="btn" id="clear-lrz">Remove LRZ pins</button>' : ''}
      ${plan.crewed.helo.length ? '<button class="btn" id="clear-helo">Remove Helo pins</button>' : ''}
      ${plan.shape ? '<button class="btn" id="clear">Clear area</button>' : ''}
    </div>

    ${fold('profile', 'Flight profile', `${plan.altitudeFt} ft AGL · ${Math.round((plan.speedMs * 3600) / 1609.344)} mph · search ${plan.deconflictNm} NM`, `
    <div class="grid2">
      <label class="field">Max altitude (ft AGL)<input id="alt" type="number" inputmode="numeric" min="0" max="1000" step="10" value="${plan.altitudeFt}" /></label>
      <label class="field">Max ground speed (mph)<input id="speed" type="number" inputmode="numeric" min="1" max="100" step="1" value="${Math.round((plan.speedMs * 3600) / 1609.344)}" /></label>
      <label class="field">Contingency margin (ft, blank = auto)<input id="cv" type="number" inputmode="numeric" min="0" step="10" value="${plan.contingencyOverrideM != null ? Math.round(mToFt(plan.contingencyOverrideM)) : ''}" /></label>
      <label class="field">Ground-risk buffer (ft, blank = auto)<input id="grb" type="number" inputmode="numeric" min="0" step="10" value="${plan.groundRiskOverrideM != null ? Math.round(mToFt(plan.groundRiskOverrideM)) : ''}" /></label>
      <label class="field">Crewed aircraft search (NM)<input id="decon" type="number" inputmode="decimal" min="1" max="15" step="1" value="${plan.deconflictNm}" /></label>
    </div>`)}

    ${fold('aircraft', 'Aircraft limits <button class="why" data-rules="MFR-limits">Why?</button>', `${esc(plan.aircraft.name)} · wind ${plan.aircraft.maxWindMph} mph`, `
    <div class="grid2">
      ${select('aircraft', 'Aircraft', plan.aircraft.id, [...AIRCRAFT_PRESETS.map((a) => [a.id, a.name] as [string, string]), ...(preset(plan.aircraft.id) ? [] : [[plan.aircraft.id, `${plan.aircraft.name} (edited)`] as [string, string]])])}
      <label class="field">Max wind or gust (mph)<input id="ac-wind" type="number" inputmode="decimal" min="5" max="80" step="0.1" value="${plan.aircraft.maxWindMph}" /></label>
      <label class="field">Lowest temperature (°F)<input id="ac-tmin" type="number" inputmode="numeric" min="-40" max="80" step="1" value="${plan.aircraft.minTempF}" /></label>
      <label class="field">Highest temperature (°F)<input id="ac-tmax" type="number" inputmode="numeric" min="60" max="160" step="1" value="${plan.aircraft.maxTempF}" /></label>
      <label class="field">Max density altitude (ft)<input id="ac-da" type="number" inputmode="numeric" min="1000" max="40000" step="100" value="${plan.aircraft.maxDensityAltFt}" /></label>
      ${select('ac-ip', 'Water resistance', plan.aircraft.ipRating ? 'yes' : 'no', [['no', 'None'], ['yes', plan.aircraft.ipRating || 'Rated (e.g. IP55)']])}
    </div>
    <p class="hint">${esc(plan.aircraft.source)}</p>`)}

    ${fold('mission', 'Mission and crew <button class="why" data-rules="POL-I3a,POL-V1k,POL-V1l,FFS-NOTAM">Why?</button>', `${esc(MISSION_LABEL[plan.mission])} · ${plan.los} · ${esc(AUTH_CHOICE_LABEL[plan.authChoice])}`, `
    <div class="grid2">
      ${select('mission', 'Mission type', plan.mission, [['routine', 'Routine'], ['emergency', 'Emergency response'], ['training', 'Training'], ['ignition', 'Aerial ignition']])}
      ${select('los', 'Line of sight', plan.los, [['VLOS', 'VLOS'], ['ELOS', 'ELOS (VO keeps sight)'], ['BVLOS', 'BVLOS']])}
      ${select('light', 'Light', plan.light, [['auto', 'From planned time'], ['day', 'Day'], ['twilight', 'Civil twilight'], ['night', 'Night']])}
      ${select('near', 'Close to a structure?', plan.nearStructure, [['none', 'No'], ['within400', 'Within 400 ft of it'], ['within50', 'Within 50 ft of it']])}
      ${select('pilot', 'Pilot', plan.pilot, [['uasp', 'Qualified UASP'], ['trainee', 'UASP trainee']])}
      ${select('vo', 'Visual observer', plan.hasVO ? 'yes' : 'no', [['no', 'None'], ['yes', 'At least one VO']])}
      <label class="field ${plan.pilot === 'trainee' ? '' : 'hidden'}">Supervising UASP<input id="sup" type="text" autocomplete="name" value="${esc(plan.supervisor)}" /></label>
      <label class="field">Planned start (blank = now)<input id="start" type="datetime-local" value="${esc(plan.flightStart)}" /></label>
      <label class="field">Planned duration (min)<input id="duration" type="number" inputmode="numeric" min="5" max="1440" step="5" value="${plan.durationMin}" /></label>
      ${select('choice', 'Authorization', plan.authChoice, [['auto', 'Pick for me'], ['coa', 'COA'], ['cow', 'CoW'], ['coa+cow', 'COA + CoW'], ['part107', 'Part 107']])}
      <label class="field">NOTAM number, once filed<input id="notam-no" type="text" placeholder="e.g. 12/345" value="${esc(plan.notamNumber)}" /></label>
    </div>
    <label class="check"><input type="checkbox" id="notam-filed" ${plan.notamFiled ? 'checked' : ''} /> NOTAM filed (the NOTAM check passes; the number is optional)</label>`)}
    ${fold('crewed', 'Crewed aircraft <button class="why" data-rules="POL-V1f,POL-V1j,PMS515-FTA,CoW-34">Why?</button>', plan.crewed.onScene ? esc(ON_SCENE_LABEL[plan.crewed.onScene]) : 'Not asked yet', `
    <div class="grid2">
      ${select('c-onscene', 'Crewed aircraft working the area', plan.crewed.onScene, [['', 'Not asked yet'], ...(Object.entries(ON_SCENE_LABEL) as [string, string][])])}
      ${select('c-decon', 'Airspace deconflicted by IC or designee', plan.crewed.deconflicted ? 'yes' : 'no', [['no', 'No'], ['yes', 'Yes']])}
      ${select('c-sep', 'Separation plan', plan.crewed.separation, [['', 'Not agreed yet'], ...(Object.entries(SEPARATION_LABEL) as [string, string][])])}
      ${select('c-adsb', 'ADS-B In', plan.crewed.adsbIn, [['', 'Not set'], ...(Object.entries(ADSB_LABEL) as [string, string][])])}
      ${plan.mission === 'emergency' ? select('c-fire', 'Emergency type', plan.crewed.otherEmergency ? 'other' : 'fire', [['fire', 'Wildland fire (Fire Traffic Area)'], ['other', 'Other: hurricane, flood, damage survey']]) : ''}
      ${plan.mission === 'ignition' ? select('c-burnout', 'Ignition type', plan.crewed.burnout ? 'yes' : 'no', [['no', 'Prescribed burn'], ['yes', 'Burnout on a wildfire']]) : ''}
      ${select('c-uas', 'Another UAS flying nearby', plan.crewed.otherUas, [['', 'Not asked yet'], ['no', 'No'], ['yes', 'Yes']])}
    </div>
    <p class="hint">${plan.crewed.helo.length ? `${plan.crewed.helo.length} Helo pin${plan.crewed.helo.length === 1 ? '' : 's'} on the map.` : 'Use Helo pin above to mark where helicopters work.'} Ask Dispatch, the IC or Air Ops what is flying before you launch.</p>`)}
    ${
      geo
        ? fold('buffer', 'Buffered operating area <button class="why" data-rules="SORA-buffer,COA-I1b">Why?</button>', `${Math.round(mToFt(geo.buffer.totalM))} ft total`, `<dl class="kv">${bufLines}</dl>`) +
          fold('notam', 'NOTAM shape <button class="why" data-rules="COA-C2">Why?</button>', `${(Math.ceil(mToNm(geo.notam.radiusM) * 10) / 10).toFixed(1)} NM radius`, `<dl class="kv">${notam}</dl>`)
        : ''
    }
  `;
  $('#area-actions').innerHTML = `
    <button class="btn primary" id="run" ${geo && !running ? '' : 'disabled'}>${running ? 'Checking…' : geo ? 'Run checks' : 'Draw an area to run checks'}</button>
    <button class="btn" id="kml" ${geo ? '' : 'disabled'}>KML</button>`;
  $('#tab-area').querySelectorAll<HTMLDetailsElement>('details.fold').forEach((d) =>
    d.addEventListener('toggle', () => {
      folds[d.dataset.fold!] = d.open;
      try {
        localStorage.setItem(FOLD_KEY, JSON.stringify(folds));
      } catch {
        /* storage unavailable */
      }
    }),
  );

  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((btn) =>
    btn.addEventListener('click', () => setMode(btn.dataset.mode as DrawMode)),
  );
  $('#locate').addEventListener('click', async () => {
    needMap();
    try {
      const at = await mapView.locate();
      if (mapView.mode === 'circle') handleTap(at);
    } catch (e) {
      alertHint(`Location unavailable: ${(e as Error).message}`);
    }
  });
  const goToCoords = () => {
    const text = (coordText = ($('#coord') as HTMLInputElement).value.trim());
    const r = parseCoordinates(text);
    if (!r.ok) {
      coordError = r.error;
      renderArea();
      ($('#coord') as HTMLInputElement).focus();
      return;
    }
    coordError = null;
    coordNote = `Read as ${r.format === 'DD' ? 'decimal degrees' : r.format === 'DDM' ? 'degrees and decimal minutes' : 'degrees, minutes and seconds'}${r.assumedWest ? '; longitude taken as West' : ''}. Check it before you fly.`;
    plan.mark = { at: r.at, text };
    needMap();
    mapView.setMark(r.at, 'Entered point', true);
    if (mapView.mode === 'circle') handleTap(r.at);
    else {
      savePlan();
      renderArea();
    }
  };
  $('#coord-go').addEventListener('click', goToCoords);
  $('#coord').addEventListener('input', (e) => (coordText = (e.target as HTMLInputElement).value));
  $('#coord').addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') {
      e.preventDefault();
      goToCoords();
    }
  });
  document.getElementById('mark-circle')?.addEventListener('click', () => {
    if (!plan.mark) return;
    plan.shape = { kind: 'circle', center: plan.mark.at, radiusM: nmToM(circleRadiusNm) };
    mapView.setCursor('none');
    invalidateResults();
    recompute(true);
    renderArea();
  });
  document.getElementById('mark-center')?.addEventListener('click', () => {
    needMap();
    if (plan.mark) mapView.setMark(plan.mark.at, 'Entered point', true);
  });
  document.getElementById('mark-clear')?.addEventListener('click', () => {
    plan.mark = null;
    coordNote = '';
    coordText = '';
    mapView.setMark(null);
    savePlan();
    renderArea();
  });
  document.getElementById('undo')?.addEventListener('click', () => {
    draftPts.pop();
    mapView.drawDraft(draftKind!, draftPts);
    $('#hint').textContent = modeHint();
  });
  document.getElementById('finish')?.addEventListener('click', finishDraft);
  document.getElementById('clear')?.addEventListener('click', () => {
    plan.shape = null;
    invalidateResults();
    recompute();
    renderArea();
  });
  document.getElementById('clear-lrz')?.addEventListener('click', () => {
    plan.lrz = [];
    recompute();
    renderArea();
  });
  document.getElementById('clear-helo')?.addEventListener('click', () => {
    plan.crewed.helo = [];
    recompute();
    renderArea();
    renderChecks();
  });
  const onNum = (id: string, apply: (v: string) => void) =>
    $(id).addEventListener('change', (e) => {
      apply((e.target as HTMLInputElement).value);
      invalidateResults();
      recompute();
      renderArea();
    });
  onNum('#radius', (v) => {
    circleRadiusNm = Math.max(0.05, Number(v) || 0.25);
    if (plan.shape?.kind === 'circle') plan.shape.radiusM = nmToM(circleRadiusNm);
  });
  onNum('#width', (v) => {
    corridorWidthFt = Math.max(50, Number(v) || 500);
    if (plan.shape?.kind === 'corridor') plan.shape.widthM = ftToM(corridorWidthFt);
  });
  onNum('#alt', (v) => (plan.altitudeFt = Math.max(0, Number(v) || 0)));
  onNum('#speed', (v) => (plan.speedMs = mphToMs(Math.max(1, Number(v) || 22))));
  onNum('#cv', (v) => (plan.contingencyOverrideM = v === '' ? null : ftToM(Number(v))));
  onNum('#grb', (v) => (plan.groundRiskOverrideM = v === '' ? null : ftToM(Number(v))));
  onNum('#decon', (v) => (plan.deconflictNm = Math.min(15, Math.max(1, Number(v) || 5))));
  // Mission and crew fields change only the authorization check, so the
  // airspace results stay and the Checks tab re-renders.
  const onMission = (id: string, apply: (v: string) => void, rerender = true) =>
    $(id).addEventListener('change', (e) => {
      apply((e.target as HTMLInputElement).value);
      savePlan();
      drawPlanLayer();
      renderChecks();
      if (rerender) renderArea();
    });
  onMission('#mission', (v) => (plan.mission = v as Plan['mission']), true);
  onMission('#los', (v) => (plan.los = v as Plan['los']));
  onMission('#light', (v) => (plan.light = v as Plan['light']));
  onMission('#near', (v) => (plan.nearStructure = v as Plan['nearStructure']));
  onMission('#pilot', (v) => (plan.pilot = v as Plan['pilot']), true);
  onMission('#vo', (v) => (plan.hasVO = v === 'yes'));
  onMission('#sup', (v) => (plan.supervisor = v.trim()));
  onMission('#start', (v) => (plan.flightStart = v));
  onMission('#duration', (v) => (plan.durationMin = Math.min(1440, Math.max(5, Number(v) || 60))));
  const onAircraft = (id: string, apply: (v: string) => void) =>
    $(id).addEventListener('change', (e) => {
      apply((e.target as HTMLInputElement).value);
      savePlan();
      renderChecks();
      renderArea();
    });
  const edited = (patch: Partial<Plan['aircraft']>) => {
    const base = preset(plan.aircraft.id);
    plan.aircraft = { ...plan.aircraft, ...patch, id: 'edited', name: base?.name ?? plan.aircraft.name, source: 'Edited on this device. Check the values against your aircraft manual.' };
  };
  onAircraft('#aircraft', (v) => {
    const p = preset(v);
    if (p) plan.aircraft = { ...p };
  });
  onAircraft('#ac-wind', (v) => edited({ maxWindMph: Math.max(5, Number(v) || plan.aircraft.maxWindMph) }));
  onAircraft('#ac-tmin', (v) => edited({ minTempF: Number(v) }));
  onAircraft('#ac-tmax', (v) => edited({ maxTempF: Number(v) }));
  onAircraft('#ac-da', (v) => edited({ maxDensityAltFt: Math.max(1000, Number(v) || plan.aircraft.maxDensityAltFt) }));
  onAircraft('#ac-ip', (v) => edited({ ipRating: v === 'yes' ? plan.aircraft.ipRating || 'rated' : '' }));
  onMission('#choice', (v) => (plan.authChoice = v as Plan['authChoice']));
  onMission('#notam-no', (v) => {
    plan.notamNumber = v.trim();
    if (plan.notamNumber) plan.notamFiled = true;
  });
  $('#notam-filed').addEventListener('change', (e) => {
    plan.notamFiled = (e.target as HTMLInputElement).checked;
    savePlan();
    renderChecks();
  });
  onMission('#c-onscene', (v) => (plan.crewed.onScene = v as Plan['crewed']['onScene']));
  onMission('#c-decon', (v) => (plan.crewed.deconflicted = v === 'yes'));
  onMission('#c-sep', (v) => (plan.crewed.separation = v as Plan['crewed']['separation']));
  onMission('#c-adsb', (v) => (plan.crewed.adsbIn = v as Plan['crewed']['adsbIn']));
  document.getElementById('c-burnout') && onMission('#c-burnout', (v) => (plan.crewed.burnout = v === 'yes'));
  document.getElementById('c-fire') && onMission('#c-fire', (v) => (plan.crewed.otherEmergency = v === 'other'));
  onMission('#c-uas', (v) => (plan.crewed.otherUas = v as Plan['crewed']['otherUas']));
  $('#run').addEventListener('click', run);
  $('#kml').addEventListener('click', exportKml);
  bindWhy($('#tab-area'));
}

// Foldable Area tab sections. The tab re-renders on every change, so the
// open/closed state lives here (and in storage) rather than in the DOM.
const FOLD_KEY = 'ffs-area-folds';
const FOLD_DEFAULT: Record<string, boolean> = { profile: false, aircraft: false, mission: true, crewed: true, buffer: false, notam: false };
const folds: Record<string, boolean> = (() => {
  try {
    return { ...FOLD_DEFAULT, ...JSON.parse(localStorage.getItem(FOLD_KEY) ?? '{}') };
  } catch {
    return { ...FOLD_DEFAULT };
  }
})();
const MISSION_LABEL: Record<Plan['mission'], string> = { routine: 'Routine', emergency: 'Emergency response', training: 'Training', ignition: 'Aerial ignition' };
const AUTH_CHOICE_LABEL: Record<Plan['authChoice'], string> = { auto: 'Authorization: pick for me', coa: 'COA', cow: 'CoW', 'coa+cow': 'COA + CoW', part107: 'Part 107' };

/** A section whose heading folds it away and shows a one-line summary when closed. */
function fold(id: string, titleHtml: string, summaryHtml: string, body: string): string {
  return `<details class="fold" data-fold="${id}" ${folds[id] ? 'open' : ''}>
    <summary><h2>${titleHtml}</h2><span class="fold-sum">${summaryHtml}</span></summary>
    ${body}
  </details>`;
}

function select(id: string, label: string, value: string, options: [string, string][]): string {
  return `<label class="field">${esc(label)}<select id="${id}">${options
    .map(([v, t]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(t)}</option>`)
    .join('')}</select></label>`;
}

function alertHint(msg: string) {
  const h = document.getElementById('hint');
  if (h) h.textContent = msg;
}

function setMode(mode: DrawMode) {
  needMap();
  mapView.setCursor(mapView.mode === mode ? 'none' : mode);
  draftPts = [];
  draftKind = mapView.mode === 'polygon' || mapView.mode === 'corridor' ? mapView.mode : null;
  mapView.clearDraft();
  renderArea();
}

function finishDraft() {
  if (draftKind === 'polygon' && draftPts.length >= 3) {
    plan.shape = { kind: 'polygon', vertices: [...draftPts] };
  } else if (draftKind === 'corridor' && draftPts.length >= 2) {
    plan.shape = { kind: 'corridor', waypoints: [...draftPts], widthM: ftToM(corridorWidthFt) };
  } else {
    alertHint(draftKind === 'polygon' ? 'A polygon needs at least 3 corners.' : 'A route needs at least 2 waypoints.');
    return;
  }
  draftPts = [];
  draftKind = null;
  mapView.clearDraft();
  mapView.setCursor('none');
  invalidateResults();
  recompute(true);
  renderArea();
}

function handleTap(at: LonLat) {
  switch (mapView.mode) {
    case 'circle':
      plan.shape = { kind: 'circle', center: at, radiusM: nmToM(circleRadiusNm) };
      mapView.setCursor('none');
      invalidateResults();
      recompute(true);
      renderArea();
      break;
    case 'polygon':
    case 'corridor':
      draftPts.push(at);
      mapView.drawDraft(mapView.mode, draftPts);
      alertHint(modeHint());
      break;
    case 'lrz':
      plan.lrz.push({ name: `LRZ ${plan.lrz.length + 1}`, at });
      mapView.setCursor('none');
      recompute();
      renderArea();
      break;
    case 'helo':
      plan.crewed.helo.push({ name: `Helo ${plan.crewed.helo.length + 1}`, at });
      mapView.setCursor('none');
      recompute();
      renderArea();
      renderChecks();
      break;
  }
}
mapView.onTap = handleTap;

// ---------- Run checks ----------
async function run() {
  if (!geo || running) return;
  running = new AbortController();
  renderArea();
  showTab('checks');
  $('#tab-checks').innerHTML = '<p class="hint">Checking FAA airspace, MTR, SUA, TFR, airport and obstacle data, and the weather…</p>';
  try {
    const [r, w, p, fq] = await Promise.all([
      runChecks(plan, geo, running.signal),
      loadWeather(geo.center, running.signal).catch(() => null),
      loadPopulation(running.signal).catch(() => null),
      loadFrequencies(running.signal).catch(() => null),
    ]);
    result = r;
    weather = w;
    population = p;
    freqData = fq;
    prefillAltimeter();
    mapView.drawReport(result.report);
  } catch (e) {
    $('#tab-checks').innerHTML = `<div class="banner unknown">Check failed: ${esc(plainError(e))}</div>`;
    result = null;
  } finally {
    running = null;
    renderArea();
    renderChecks();
  }
}

function renderChecks() {
  renderBrief();
  const chip = $('#overall-chip');
  if (!result) {
    chip.classList.add('hidden');
    updateFreshness();
    if (!running) $('#tab-checks').innerHTML = '<p class="hint">Draw a flight area and tap Run checks.</p>';
    return;
  }
  const r = result.report;
  const auth = checkAuthorization(authInput(plan, geo), r.facts);
  const wr = weatherReport();
  const cr = geo ? crewedReport(plan, geo, auth.path, r.facts.tfr) : null;
  // Class, UASFM and standoff results are judged against the COA alone; the
  // authorization check already weighs them for every path. The rest still count.
  const covered = new Set(['class', 'uasfm', 'standoff']);
  const overall = worst([auth.overall, ...r.checks.filter((c) => !covered.has(c.id)).map((c) => c.status), ...(wr ? wr.checks.map((c) => c.status) : []), ...(cr ? [cr.status] : [])]);
  chip.className = `chip ${overall}`;
  chip.textContent = STATUS_LABEL[overall];
  const pathName = auth.path ? PATH_LABEL[auth.path] : '';
  const headline = {
    clear: `Covered under the ${pathName}. Nothing found to coordinate.`,
    caution: `Plan under the ${pathName}. Work through the items marked Caution.`,
    stop: auth.checks[0].status === 'stop' ? auth.checks[0].summary : 'Not ready to fly. See the items marked Not covered or No-go.',
    unknown: 'Some checks could not run. Check those items by hand before flying.',
  }[overall];
  const authCards = auth.checks.map((c, i) => card(c, i, 'a')).join('');
  const cards = r.checks.map((c, i) => card(c, i, 'r')).join('');
  const win = planWindow(plan);
  const tz = weather?.grid?.timeZone ?? undefined;
  const wxCards = wr ? wr.checks.map((c, i) => card(c, i, 'w')).join('') : '';
  const fp = currentFreq();
  // Everything that is not Clear, worst first, so the pilot sees the problems
  // without scrolling. Tapping one jumps to its card and opens it.
  type Item = { c: CheckResult; g: 'a' | 'r' | 'w' | 'c'; i: number; sec: string };
  const items: Item[] = [
    ...auth.checks.map((c, i) => ({ c, g: 'a' as const, i, sec: 'auth' })),
    ...(wr ? wr.checks.map((c, i) => ({ c, g: 'w' as const, i, sec: 'wx' })) : []),
    ...(cr ? [{ c: cr, g: 'c' as const, i: 0, sec: 'crewed' }] : []),
    ...r.checks.map((c, i) => ({ c, g: 'r' as const, i, sec: 'airspace' })),
  ];
  const rank = { stop: 0, caution: 1, unknown: 2, clear: 3 } as const;
  const issues = items.filter((x) => x.c.status !== 'clear').sort((a, b) => rank[a.c.status] - rank[b.c.status]);
  const count = (sec: string) => issues.filter((x) => x.sec === sec).length;
  const jump = (sec: string, label: string) => {
    const n = count(sec);
    return `<button class="jump-btn" data-jump="sec-${sec}">${esc(label)}${n ? ` <span class="jump-n">${n}</span>` : ''}</button>`;
  };
  const issueList = issues.length
    ? `<h2 id="sec-issues">Needs attention (${issues.length})</h2>
       <ul class="issues">${issues
         .map(
           (x) => `<li><button class="issue" data-card="card-${x.g}-${x.i}">
             <span class="chip ${x.c.status}">${statusLabel(x.c, x.g)}</span>
             <span class="issue-text"><strong>${esc(x.c.title)}</strong><span class="card-sum">${esc(x.c.summary)}</span></span>
           </button></li>`,
         )
         .join('')}</ul>`
    : '';
  $('#tab-checks').innerHTML = `
    <div class="banner ${overall}">${esc(headline)}</div>
    ${freshnessHtml()}
    <nav class="jump" aria-label="Jump to section">
      ${jump('auth', 'Authorization')}${jump('wx', 'Weather')}${jump('crewed', 'Crewed')}${jump('airspace', 'Airspace')}<button class="jump-btn" data-jump="sec-freq">Frequencies</button>
    </nav>
    ${issueList}
    <p class="hint">Checked ${new Date(result.ranAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} on the buffered area, at ${plan.altitudeFt} ft AGL.
      Change the mission and crew on the Area tab; this page updates without re-running the airspace check.</p>
    <h2 id="sec-auth">Authorization</h2>
    ${authCards}
    <h2 id="sec-wx">Weather <button class="btn small" id="wx-refresh" ${weatherLoading ? 'disabled' : ''}>${weatherLoading ? 'Refreshing…' : 'Refresh weather'}</button></h2>
    <p class="hint">For ${win.startSet ? '' : 'now, '}${esc(win.start.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }))} ${esc(fmtTime(win.start, tz))} to ${esc(fmtTime(win.end, tz))}, ${esc(plan.aircraft.name)}.${weather ? ` Weather loaded ${esc(fmtTime(new Date(weather.fetchedAt), tz))}.` : ''} The altimeter and density altitude tool is on the Tools tab.</p>
    ${wxCards}
    <h2 id="sec-crewed">Crewed aircraft</h2>
    ${cr ? card(cr, 0, 'c') : ''}
    <h2 id="sec-airspace">Airspace and hazards</h2>
    ${cards}
    <h2 id="sec-freq">Frequencies to monitor <button class="why inline" data-rules="OG-1,POL-V2a2,NWCG-AirGuard" aria-label="Rules behind the frequency list">Why?</button></h2>
    ${fp ? freqHtml(fp) : ''}
    <p class="disclaimer">This tool advises. The RPIC keeps final authority for the flight and must confirm airspace, TFRs and NOTAMs from official FAA sources before launch (POL III.2.a).</p>
  `;
  const body = $('#tab-checks');
  bindFreshness(body);
  updateFreshness();
  body.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach((b) =>
    b.addEventListener('click', () => document.getElementById(b.dataset.jump!)?.scrollIntoView({ behavior: 'smooth', block: 'start' })),
  );
  body.querySelectorAll<HTMLButtonElement>('[data-card]').forEach((b) =>
    b.addEventListener('click', () => {
      const d = document.getElementById(b.dataset.card!) as HTMLDetailsElement | null;
      if (!d) return;
      d.open = true;
      d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }),
  );
  bindWhy($('#tab-checks'));
  renderAltimeter();
  document.getElementById('wx-refresh')?.addEventListener('click', refreshWeather);
  document.querySelectorAll<HTMLLIElement>('.findings li[data-g="c"]').forEach((li) =>
    li.addEventListener('click', () => mapView.highlight(cr?.findings[Number(li.dataset.f)]?.shape)),
  );
  document.querySelectorAll<HTMLLIElement>('.findings li[data-g="r"]').forEach((li) =>
    li.addEventListener('click', () => {
      const c = r.checks[Number(li.dataset.c)];
      const f = c.findings[Number(li.dataset.f)];
      mapView.highlight(f.shape);
    }),
  );
}

// ---------- Data age and offline cues ----------
/** Checks older than this get a "run again" prompt (TFRs and weather move fast). */
const STALE_MIN = 60;

function ago(iso: string | null | undefined): string {
  if (!iso) return '';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h ${min % 60 ? `${min % 60} min ` : ''}ago`;
  return `${Math.round(h / 24)} days ago`;
}

function freshnessInner(): string {
  if (!result) return '';
  const lines: string[] = [];
  const ageMin = (Date.now() - new Date(result.ranAt).getTime()) / 60000;
  if (!navigator.onLine) {
    lines.push(`<div class="fresh-line stop"><strong>No connection.</strong> These results are from ${esc(ago(result.ranAt))}. TFRs and weather cannot refresh until you are back online.</div>`);
  } else if (ageMin > STALE_MIN) {
    lines.push(`<div class="fresh-line caution"><strong>Checked ${esc(ago(result.ranAt))}.</strong> Run the checks again before launch for current TFRs and weather. <button class="btn small" id="rerun">Run again</button></div>`);
  }
  const pack = result.layers.filter((l) => l.source === 'offline pack');
  const missing = result.layers.filter((l) => l.source === 'unavailable');
  const bits: string[] = [];
  bits.push(`TFRs ${result.tfrFetchedAt ? `pulled ${esc(ago(result.tfrFetchedAt))}` : 'not loaded'}${result.tfrSource && result.tfrSource !== 'live' ? ` (${esc(result.tfrSource)})` : ''}`);
  if (weather) bits.push(`weather ${esc(ago(weather.fetchedAt))}`);
  else bits.push('weather not loaded');
  if (pack.length) {
    const oldest = pack.map((l) => l.fetchedAt).filter(Boolean).sort()[0];
    bits.push(`${pack.length} of ${result.layers.length} FAA layers from the offline pack${oldest ? ` saved ${esc(new Date(oldest).toLocaleDateString())}` : ''}`);
  }
  if (missing.length) bits.push(`${missing.length} FAA layer${missing.length === 1 ? '' : 's'} could not load`);
  lines.push(`<div class="fresh-line">${bits.join(' · ')}. <button class="linkish" data-goto="data">Data details</button></div>`);
  return lines.join('');
}

function freshnessHtml(): string {
  return `<div id="fresh" class="fresh">${freshnessInner()}</div>`;
}

function updateFreshness() {
  const el = document.getElementById('fresh');
  if (el) {
    el.innerHTML = freshnessInner();
    bindFreshness(el);
  }
  const age = $('#age');
  if (!result) {
    age.classList.add('hidden');
    return;
  }
  const stale = (Date.now() - new Date(result.ranAt).getTime()) / 60000 > STALE_MIN;
  age.classList.remove('hidden');
  age.classList.toggle('stale', stale);
  age.innerHTML = `<span class="long">Checked </span>${esc(ago(result.ranAt))}`;
  age.title = `Last check ${new Date(result.ranAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function bindFreshness(root: HTMLElement) {
  root.querySelector('#rerun')?.addEventListener('click', run);
  root.querySelectorAll<HTMLButtonElement>('[data-goto]').forEach((b) =>
    b.addEventListener('click', async () => {
      showTab(b.dataset.goto!);
      const target = b.dataset.scroll;
      if (target) {
        // The Tools tab renders after an await; wait for it before scrolling.
        await toolsReady;
        document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }),
  );
}
setInterval(updateFreshness, 60_000);
window.addEventListener('online', updateFreshness);
window.addEventListener('offline', updateFreshness);

// ---------- Frequencies to monitor ----------
function currentFreq(): FreqPlan | null {
  if (!geo || !result) return null;
  const c = freqCache;
  if (c && c.geo === geo && c.result === result && c.data === freqData && c.mission === plan.mission && c.nm === plan.deconflictNm) return c.plan;
  const fp = frequencyPlan(
    { flight: geo.flight, buffered: geo.buffered, center: geo.center, deconflictNm: plan.deconflictNm, mission: plan.mission, corridors: result.report.corridors },
    freqData?.data ?? null,
  );
  freqCache = { geo, result, data: freqData, mission: plan.mission, nm: plan.deconflictNm, plan: fp };
  return fp;
}

function freqHtml(fp: FreqPlan): string {
  const row = (i: FreqPlan['groups'][number]['items'][number]) => `<tr${i.key ? ' class="key"' : ''}>
      <td class="mhz">${i.freq ? esc(i.freq) : ''}${i.phone ? `${i.freq ? '<br>' : ''}<a href="tel:${esc(i.phone.replace(/[^0-9+]/g, ''))}">${esc(i.phone)}</a>` : ''}</td>
      <td><strong>${esc(i.use)}</strong>${i.unconfirmed ? ' <span class="chip caution">Unconfirmed</span>' : ''} · ${esc(i.who)}${i.detail ? `<div class="detail">${esc(i.detail)}</div>` : ''}</td>
    </tr>`;
  const groups = fp.groups
    .map(
      (g) => `<details class="card freq" ${g.id === 'airports' || g.id === 'atc' || g.id === 'mtr' || (g.id === 'fire' && (plan.mission === 'emergency' || plan.mission === 'ignition')) ? 'open' : ''}>
      <summary><div class="card-head"><div><div class="card-title">${esc(g.title)}</div>${g.note ? `<div class="card-sum">${esc(g.note)}</div>` : ''}</div></div></summary>
      ${g.items.length ? `<table class="data freq-table">${g.items.map(row).join('')}</table>` : '<p class="hint">None found nearby.</p>'}
    </details>`,
    )
    .join('');
  return `${fp.missing ? `<div class="banner unknown">${esc(fp.missing)}</div>` : ''}
    <p class="hint">Listen on an aviation-band radio or scanner. Transmit only on channels your radio and role are authorized for; the incident's own channels come from the IAP or dispatch.</p>
    ${groups}
    ${fp.dataNote ? `<div class="data-note">${esc(fp.dataNote)}${freqData?.source === 'saved copy' ? ' Saved copy on this device.' : ''}</div>` : ''}`;
}

// ---------- Brief tab (scope section D) ----------
function currentBrief(): BriefModel | null {
  if (!geo || !result) return null;
  return briefModel(plan, geo, result, checkAuthorization(authInput(plan, geo), result.report.facts), weatherReport(), populationInput(geo), currentFreq());
}

function populationInput(g: Geometry): PopulationInput {
  const grid = population?.grid;
  if (!grid) {
    return {
      report: null,
      note: `Census population data is not on this device yet${population?.error ? ` (${population.error})` : ''}. Run the check with a connection, or download the Florida pack on the Tools tab.`,
    };
  }
  if (popCache?.geo !== g || popCache.grid !== grid) {
    popCache = { geo: g, grid, report: populationReport(grid, g.flight, g.buffered, population!.source) };
  }
  return { report: popCache.report, note: '' };
}

function renderBrief() {
  const model = currentBrief();
  const chip = $('#brief-chip');
  if (model) {
    const [cls, word] = readyChip(model.ready);
    chip.className = `chip ${cls}`;
    chip.textContent = word;
  } else chip.className = 'chip hidden';
  if ($('#tab-brief').classList.contains('hidden')) return;
  renderBriefTab($('#tab-brief'), { plan, model, save: savePlan, rerender: renderBrief, bindWhy, exportKml, exportBrief });
}

async function exportBrief(kind: 'html' | 'share') {
  const model = currentBrief();
  if (!model) return;
  const doc = { planName: plan.name, b: plan.brief, c: model.ctx, sections: model.sections, ready: model.ready, now: new Date() };
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '');
  if (kind === 'html') {
    download(`ffs-preflight-brief-${stamp}.html`, briefHtml(doc), 'text/html');
    return;
  }
  const text = briefText(doc);
  try {
    if (navigator.share) {
      await navigator.share({ title: 'FFS sUAS pre-flight brief', text });
      return;
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
  }
  try {
    await navigator.clipboard.writeText(text);
    window.alert('Brief copied. Paste it into a text, email or the flight log.');
  } catch {
    download(`ffs-preflight-brief-${stamp}.txt`, text, 'text/plain');
  }
}

function weatherReport(): WeatherReport | null {
  if (!geo || !result) return null;
  const win = planWindow(plan);
  return evaluateWeather(
    {
      center: geo.center,
      altitudeFt: plan.altitudeFt,
      groundFt: result.groundFt,
      start: win.start,
      end: win.end,
      now: new Date(),
      aircraft: plan.aircraft,
      timeZone: weather?.grid?.timeZone ?? undefined,
      declaredLight: plan.light === 'auto' ? undefined : plan.light,
    },
    weather,
  );
}

async function refreshWeather() {
  if (!geo || weatherLoading) return;
  weatherLoading = true;
  renderChecks();
  try {
    weather = await loadWeather(geo.center);
    prefillAltimeter();
  } catch {
    /* keep the last copy */
  } finally {
    weatherLoading = false;
    renderChecks();
  }
}

// ---------- Manual altimeter ----------
/** Ground elevations looked up for LRZ pins, by "lon,lat". */
const lrzGround = new Map<string, { ft: number; assumed: boolean } | 'loading'>();

/** The METAR the altimeter tool would use, if any. */
function altimeterMetar() {
  return weather && geo ? nearestAltimeter(weather.stations.metars, geo.center, STATION_RANGE_NM) : null;
}

const zTime = (t: number) => new Date(t).toISOString().slice(11, 16).replace(':', '') + 'Z';

/**
 * Fill the setting, temperature and dew point from the nearest METAR. Values
 * the pilot typed by hand stay unless force is set (the "Use METAR" button).
 */
function prefillAltimeter(force = false) {
  const a = plan.altimeter;
  const m = altimeterMetar();
  if (!m) return;
  const from = `${m.id} METAR ${zTime(m.obsTime)}`;
  if (force || a.settingFrom || !a.setting.trim()) {
    a.setting = hpaToInHg(m.hpa).toFixed(2);
    a.settingFrom = from;
  }
  if (m.tempC != null && (force || a.tempFrom || a.tempF == null)) {
    a.tempF = Math.round(cToF(m.tempC));
    a.dewF = m.dewC != null ? Math.round(cToF(m.dewC)) : null;
    a.tempFrom = from;
  }
  savePlan();
}

/** Ground elevation for the altimeter tool: value, where it came from, and whether it is a fallback. */
function altimeterGround(): { ft: number | null; label: string; assumed: boolean; loading?: boolean } {
  const a = plan.altimeter;
  if (a.groundAt === 'manual') return { ft: a.manualGroundFt, label: 'typed in', assumed: false };
  if (typeof a.groundAt === 'number') {
    const pin = plan.lrz[a.groundAt];
    if (pin) {
      const key = `${pin.at[0]},${pin.at[1]}`;
      const g = lrzGround.get(key);
      if (g === 'loading') return { ft: null, label: `${pin.name}, looking up…`, assumed: false, loading: true };
      if (g) return { ft: g.ft, label: g.assumed ? `${pin.name}, no connection: assumed Florida's highest ground` : `${pin.name}, USGS`, assumed: g.assumed };
      lrzGround.set(key, 'loading');
      groundElevation(pin.at)
        .then((r) => lrzGround.set(key, { ft: r.ft, assumed: r.source === 'assumed' }))
        .catch(() => lrzGround.delete(key))
        .finally(() => renderAltimeter());
      return { ft: null, label: `${pin.name}, looking up…`, assumed: false, loading: true };
    }
  }
  if (!result) return { ft: null, label: '', assumed: false };
  return {
    ft: result.groundFt,
    label: result.groundAssumed ? "area center, no connection: assumed Florida's highest ground" : 'area center, USGS',
    assumed: result.groundAssumed,
  };
}

const ft = (v: number) => `${Math.round(v).toLocaleString('en-US')} ft`;

// ---------- Phone barometer (Android app only) ----------
/** null until known; false on the web and on devices without a pressure sensor. */
let baroAvail: boolean | null = null;
type BaroState = { hPa: number; at: number; sensor: string; samples: number; accuracy: number } | { reading: true } | { error: string };
let baro: BaroState | null = null;

function takeBaroReading() {
  baro = { reading: true };
  renderAltimeter();
  readBarometer()
    .then((r) => {
      baro = r.available && r.hPa ? { hPa: r.hPa, at: Date.now(), sensor: r.sensor ?? 'barometer', samples: r.samples ?? 0, accuracy: r.accuracy ?? -1 } : { error: 'This device has no barometer.' };
    })
    .catch((e) => (baro = { error: plainError(e) }))
    .finally(() => renderAltimeter());
}

function baroSection(settingHpa: number | null, groundFt: number | null): string {
  if (!baroAvail) return '';
  const head = '<h3>Phone barometer</h3>';
  const btn = (label: string) => `<div class="row"><button class="btn small" id="baro-read" ${baro && 'reading' in baro ? 'disabled' : ''}>${label}</button></div>`;
  if (!baro) return `${head}<p class="hint">Reads this device's pressure sensor: station pressure and pressure altitude where you stand, and a cross-check on the altimeter setting.</p>${btn('Read barometer')}`;
  if ('reading' in baro) return `${head}<p class="hint">Reading the barometer (2 seconds)… Hold the device still.</p>${btn('Reading…')}`;
  if ('error' in baro) return `${head}<p class="hint err" role="alert">${esc(baro.error)}</p>${btn('Try again')}`;
  const r = baroReport(baro.hPa, settingHpa, groundFt);
  const age = Math.round((Date.now() - baro.at) / 60000);
  const errFt = Math.round(PHONE_TYPICAL_ERROR_HPA * r.ftPerHpa);
  const notes: string[] = [];
  if (r.offsetFt != null && Math.abs(r.offsetFt) >= 60)
    notes.push(
      `On this setting the phone reads ${ft(Math.abs(r.offsetFt))} ${r.offsetFt > 0 ? 'above' : 'below'} the ground elevation. Either the setting is off for this spot or the phone's sensor is. Phone sensors are often off by about ${errFt} ft and sometimes 2 to 3 times that.`,
    );
  if (baro.accuracy === 0 || baro.accuracy === 1) notes.push('Android rates this reading as low accuracy. Take another reading after the device settles.');
  return `${head}
    <dl class="kv">
      <dt>Station pressure</dt><dd>${r.stationHpa.toFixed(1)} hPa (${hpaToInHg(r.stationHpa).toFixed(2)} inHg)</dd>
      <dt>Pressure altitude here</dt><dd>${ft(Math.round(r.pressureAltFt / 10) * 10)}</dd>
      ${r.indicatedMslFt != null ? `<dt>Altitude on ${hpaToInHg(settingHpa!).toFixed(2)}</dt><dd>${ft(Math.round(r.indicatedMslFt / 10) * 10)} MSL</dd>` : ''}
      ${r.offsetFt != null ? `<dt>Difference from ground</dt><dd>${r.offsetFt >= 0 ? '+' : '−'}${ft(Math.abs(Math.round(r.offsetFt / 10) * 10))}</dd>` : ''}
      ${r.impliedSettingHpa != null ? `<dt>Setting the phone implies</dt><dd>${hpaToInHg(r.impliedSettingHpa).toFixed(2)} inHg</dd>` : ''}
    </dl>
    <p class="hint">${esc(baro.sensor)}, ${baro.samples} samples, ${age < 1 ? 'just now' : `${age} min ago`}. A phone barometer is a cross-check, not a certified altimeter: use the METAR or ATIS setting for altitudes you report.</p>
    ${notes.map((n) => `<p class="hint warn">${esc(n)}</p>`).join('')}
    ${btn('Read again')}`;
}

function renderAltimeter() {
  const root = document.getElementById('alt-tool');
  if (!root) return;
  const a = plan.altimeter;
  if (typeof a.groundAt === 'number' && !plan.lrz[a.groundAt]) a.groundAt = 'center';
  const parsed = a.setting.trim() ? parseAltimeterSetting(a.setting) : null;
  const ground = altimeterGround();
  const m = altimeterMetar();
  const groundOpts: [string, string][] = [
    ['center', 'Flight area center'],
    ...plan.lrz.map((l, i) => [String(i), l.name] as [string, string]),
    ['manual', 'Type it in'],
  ];

  let out = '';
  const notes: string[] = [];
  if (parsed?.ok && ground.ft != null) {
    const r = altimeterReport({ settingHpa: parsed.hpa, tempF: a.tempF, dewF: a.tempF == null ? null : a.dewF, groundFt: ground.ft, maxAglFt: plan.altitudeFt });
    const daCeil = plan.aircraft.maxDensityAltFt;
    const daCls = r.densityAltTopFt == null ? '' : r.densityAltTopFt > daCeil ? 'stop' : r.densityAltTopFt > daCeil * 0.8 ? 'caution' : '';
    out = `<dl class="kv">
      <dt>Altimeter setting</dt><dd>${r.settingInHg.toFixed(2)} inHg (${r.settingHpa.toFixed(1)} hPa)</dd>
      <dt>Ground elevation</dt><dd>${ft(ground.ft)} MSL</dd>
      <dt>Station pressure</dt><dd>${r.stationInHg.toFixed(2)} inHg (${r.stationHpa.toFixed(1)} hPa)</dd>
      <dt>Pressure altitude, ground</dt><dd>${ft(r.pressureAltFt)}</dd>
      <dt>Pressure altitude, ${plan.altitudeFt} ft AGL</dt><dd>${ft(r.pressureAltTopFt)}</dd>
      ${
        r.densityAltGroundFt != null
          ? `<dt>Temperature</dt><dd>${Math.round(a.tempF!)}°F (standard ${Math.round(r.isaTempF)}°F, ${r.tempDevF! >= 0 ? '+' : ''}${Math.round(r.tempDevF!)}°F)</dd>
             <dt>Density altitude, ground</dt><dd>${ft(Math.round(r.densityAltGroundFt / 10) * 10)}</dd>
             <dt>Density altitude, ${plan.altitudeFt} ft AGL</dt><dd>${daCls ? `<span class="chip ${daCls}">${ft(Math.round(r.densityAltTopFt! / 10) * 10)}</span>` : ft(Math.round(r.densityAltTopFt! / 10) * 10)}</dd>`
          : '<dt>Density altitude</dt><dd>enter a temperature</dd>'
      }
      <dt><strong>Max altitude</strong></dt><dd><strong>${plan.altitudeFt} ft AGL = ${ft(r.maxMslFt)} MSL</strong></dd>
    </dl>`;
    if (daCls) notes.push(`Density altitude at ${plan.altitudeFt} ft AGL is ${daCls === 'stop' ? 'above' : 'near'} the ${plan.aircraft.name} ceiling of ${daCeil.toLocaleString('en-US')} ft.`);
    if (m && a.settingFrom === '') {
      const err = settingErrorFt(parsed.hpa, m.hpa, ground.ft);
      if (Math.abs(err) >= 20)
        notes.push(`${m.id} reports ${hpaToInHg(m.hpa).toFixed(2)} inHg. Your setting would make an altimeter read about ${Math.abs(Math.round(err / 10) * 10)} ft ${err > 0 ? 'high' : 'low'} compared with it.`);
    }
    if (ground.assumed) notes.push('No ground elevation from USGS, so MSL and pressure altitude figures use 345 ft. Type the ground in if you know it.');
  } else if (parsed && !parsed.ok) {
    out = `<p class="hint err" role="alert">${esc(parsed.error)}</p>`;
  } else if (ground.loading) {
    out = '<p class="hint">Looking up the ground elevation…</p>';
  } else if (ground.ft == null) {
    out = `<p class="hint">${a.groundAt === 'manual' ? 'Enter the ground elevation.' : 'Run the checks to look up the ground, or type it in.'}</p>`;
  } else {
    out = '<p class="hint">Enter the altimeter setting from the nearest METAR, ATIS/AWOS or a local reading.</p>';
  }
  if (m && Date.now() - m.obsTime > 90 * 60000) notes.push(`The ${m.id} report is ${Math.round((Date.now() - m.obsTime) / 60000)} minutes old. Get a current setting if the weather is changing.`);

  const srcLine = [
    a.settingFrom ? `Setting from ${a.settingFrom}${m ? ` (${m.nm < 1 ? 'on site' : `${Math.round(m.nm)} NM away`})` : ''}.` : a.setting ? 'Setting typed in.' : '',
    a.tempF != null ? (a.tempFrom ? `Temperature from ${a.tempFrom}.` : 'Temperature typed in.') : '',
    ground.label ? `Ground: ${ground.label}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const g = ground.ft;
  root.innerHTML = `
    <div class="grid2">
      <label class="field">Altimeter setting (inHg or hPa)<input id="alt-set" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="30.02" value="${esc(a.setting)}" /></label>
      ${select('alt-ground', 'Ground at', String(a.groundAt), groundOpts)}
      <label class="field">Temperature (°F)<input id="alt-temp" type="number" inputmode="numeric" step="1" value="${a.tempF ?? ''}" /></label>
      <label class="field">Dew point (°F, optional)<input id="alt-dew" type="number" inputmode="numeric" step="1" value="${a.dewF ?? ''}" /></label>
      <label class="field ${a.groundAt === 'manual' ? '' : 'hidden'}">Ground elevation (ft MSL)<input id="alt-gft" type="number" inputmode="numeric" step="1" value="${a.manualGroundFt ?? ''}" /></label>
    </div>
    ${m && (a.settingFrom === '' || a.tempFrom === '') && (a.setting || a.tempF != null) ? `<div class="row"><button class="btn small" id="alt-metar">Use ${esc(m.id)} METAR (${hpaToInHg(m.hpa).toFixed(2)})</button></div>` : ''}
    ${srcLine ? `<p class="hint">${esc(srcLine)}</p>` : ''}
    ${out}
    ${notes.map((n) => `<p class="hint warn">${esc(n)}</p>`).join('')}
    ${baroSection(parsed?.ok ? parsed.hpa : null, ground.ft)}
    <h3>Convert MSL and AGL</h3>
    <div class="grid2">
      <label class="field">Altitude (ft MSL)<input id="alt-msl" type="number" inputmode="numeric" step="10" ${g == null ? 'disabled' : ''} /></label>
      <label class="field">Height above ground (ft AGL)<input id="alt-agl" type="number" inputmode="numeric" step="10" ${g == null ? 'disabled' : ''} /></label>
    </div>
    <p class="hint">For a TFR, MOA or crewed aircraft altitude given in MSL. Crewed pilots on this altimeter setting read MSL. Your drone shows height above the takeoff point, so it matches AGL only where the ground is level with the launch site.</p>
  `;
  const set = (id: string, apply: (v: string) => void) =>
    document.getElementById(id)?.addEventListener('change', (e) => {
      apply((e.target as HTMLInputElement).value);
      savePlan();
      renderAltimeter();
    });
  const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  set('alt-set', (v) => {
    a.setting = v.trim();
    a.settingFrom = '';
  });
  set('alt-temp', (v) => {
    a.tempF = num(v);
    a.tempFrom = '';
  });
  set('alt-dew', (v) => {
    a.dewF = num(v);
    a.tempFrom = '';
  });
  set('alt-gft', (v) => (a.manualGroundFt = num(v)));
  set('alt-ground', (v) => (a.groundAt = v === 'center' || v === 'manual' ? v : Number(v)));
  document.getElementById('baro-read')?.addEventListener('click', takeBaroReading);
  document.getElementById('alt-metar')?.addEventListener('click', () => {
    prefillAltimeter(true);
    renderAltimeter();
  });
  const msl = document.getElementById('alt-msl') as HTMLInputElement | null;
  const agl = document.getElementById('alt-agl') as HTMLInputElement | null;
  if (msl && agl && g != null) {
    msl.addEventListener('input', () => (agl.value = num(msl.value) == null ? '' : String(Math.round(mslToAgl(Number(msl.value), g)))));
    agl.addEventListener('input', () => (msl.value = num(agl.value) == null ? '' : String(Math.round(aglToMsl(Number(agl.value), g)))));
  }
}

function statusLabel(c: CheckResult, group: 'a' | 'r' | 'w' | 'c'): string {
  return group === 'w' && c.status === 'stop' ? 'No-go' : STATUS_LABEL[c.status];
}

function card(c: CheckResult, i: number, group: 'a' | 'r' | 'w' | 'c'): string {
  const open = c.status === 'stop' || c.status === 'caution' || c.status === 'unknown';
  const order = { stop: 0, caution: 1, unknown: 2, clear: 3 } as const;
  const findings = c.findings
    .map((f, j) => ({ f, j }))
    .sort((a, b) => order[a.f.status] - order[b.f.status] || a.j - b.j)
    .map(
      ({ f, j }) => `<li class="${f.status}" data-g="${group}" data-c="${i}" data-f="${j}">
        ${esc(f.text)}
        ${f.detail ? `<div class="detail">${esc(f.detail)}</div>` : ''}
        ${
          f.link
            ? f.link.href.startsWith('#tool:')
              ? `<div><button class="linkish" data-goto="data" data-scroll="${esc(f.link.href.slice(6))}">${esc(f.link.label)}</button></div>`
              : `<div><a href="${esc(f.link.href)}" target="_blank" rel="noopener">${esc(f.link.label)}</a></div>`
            : ''
        }
      </li>`,
    )
    .join('');
  return `<details class="card" id="card-${group}-${i}" ${open ? 'open' : ''}>
    <summary><div class="card-head">
      <span class="chip ${c.status}">${statusLabel(c, group)}</span>
      <div><div class="card-title">${esc(c.title)}</div><div class="card-sum">${esc(c.summary)}</div></div>
      <button class="why" data-rules="${c.rules.join(',')}" aria-label="Rules behind ${esc(c.title)}">Why?</button>
    </div></summary>
    ${findings ? `<ul class="findings">${findings}</ul>` : ''}
    ${c.dataNote ? `<div class="data-note">${esc(c.dataNote)}</div>` : ''}
  </details>`;
}

// ---------- Rule dialog ----------
function bindWhy(root: HTMLElement) {
  root.querySelectorAll<HTMLButtonElement>('.why').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      showRules(b.dataset.rules!.split(','));
    }),
  );
}

function showRules(ids: string[]) {
  const docName = { COA: `COA ${AUTHORIZATIONS.COA.number}`, CoW: `CoW ${AUTHORIZATIONS.CoW.number}`, POL: 'FFS UAS Policy', OG: "FFS Operator's Guide", CFR: '14 CFR', SORA: 'SORA method', FFS: 'FFS rule', MFR: 'Aircraft limits', NWCG: 'NWCG', FAA: 'FAA guidance' };
  $('#rule-body').innerHTML = ids
    .map((id) => PROVISIONS[id])
    .filter(Boolean)
    .map(
      (p) => `<div class="rule"><div class="ref">${esc(docName[p.doc])} · ${esc(p.ref)}</div><div class="ttl">${esc(p.title)}</div><p>${esc(p.text)}</p></div>`,
    )
    .join('');
  ($('#rule-dialog') as HTMLDialogElement).showModal();
}

// ---------- KML ----------
function exportKml() {
  if (!geo) return;
  const stamp = new Date().toISOString().slice(0, 10);
  const kml = toKml({
    name: `${plan.name} ${stamp}`,
    flightGeography: geo.flight,
    buffered: geo.buffered,
    notamCircle: geo.notam,
    lrz: plan.lrz,
    route: plan.shape?.kind === 'corridor' ? plan.shape.waypoints : undefined,
    altitudeFt: plan.altitudeFt,
    description: `Max ${plan.altitudeFt} ft AGL. Buffer ${Math.round(mToFt(geo.buffer.totalM))} ft. NOTAM radius ${fmtNm(geo.notam.radiusM)}.`,
  });
  download(`ffs-flight-area-${stamp}.kml`, kml, 'application/vnd.google-earth.kml+xml');
}

// ---------- NOTAM filing helper (Tools tab) ----------
let navLoading = false;

/** Copy text to the clipboard; falls back to a hidden text box where the Clipboard API is blocked. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

/** Fields shown in a fixed-width font, so digits and letters are easy to read back. */
const MONO = new Set(['frd', 'latlon', 'radius', 'alt', 'start', 'end', 'auth', 'aircraft']);

function notamPath() {
  if (result) return checkAuthorization(authInput(plan, geo), result.report.facts).path;
  return plan.authChoice === 'auto' ? null : plan.authChoice;
}

function renderNotam() {
  const root = document.getElementById('notam-body');
  if (!root) return;
  if (!geo) {
    root.innerHTML = '<p class="hint">Draw the flight area on the Area tab first. The helper then fills in the NOTAM details from it.</p>';
    return;
  }
  // The VOR list comes with the frequency file; load it once if the checks have not.
  if (!freqData && !navLoading) {
    navLoading = true;
    loadFrequencies()
      .then((fq) => (freqData = fq))
      .catch(() => null)
      .finally(() => {
        navLoading = false;
        renderNotam();
      });
  }
  const w = planWindow(plan);
  const n = plan.notam;
  const d = notamDraft({
    center: geo.notam.center,
    radiusM: geo.notam.radiusM,
    altitudeFt: plan.altitudeFt,
    groundFt: result && !result.groundAssumed ? result.groundFt : null,
    start: w.startSet ? w.start : null,
    end: w.startSet ? w.end : null,
    path: notamPath(),
    mission: plan.mission,
    los: plan.los,
    light: effectiveLight(plan, geo),
    state: n,
    rpic: plan.brief.rpic,
    aircraftName: plan.aircraft.name,
    navaids: freqData?.data?.nav ?? null,
    now: new Date(),
  });
  const reqText = {
    required: 'Required: FFS files a (D) NOTAM for every COA or CoW flight.',
    optional: 'Optional under Part 107 (FFS rule).',
    unknown: 'Required for a COA or CoW flight. Run the checks to confirm the authorization path.',
  }[d.required];
  const copyBtn = (key: string, label = 'Copy') => `<button class="btn small" type="button" data-copy="${esc(key)}">${esc(label)}</button>`;
  const rows = d.fields
    .map(
      (f) => `<tr><th>${esc(f.label)}</th><td><span class="${MONO.has(f.id) ? 'mono' : ''}">${f.value ? esc(f.value) : '<span class="muted">not set</span>'}</span>${f.note ? `<br><small>${esc(f.note)}</small>` : ''}</td>
        <td>${f.value ? copyBtn(f.id) : ''}</td></tr>`,
    )
    .join('');
  const others = d.otherFrd.length
    ? `<p class="hint">If FSS asks for another VOR: ${d.otherFrd.map((x) => `<span class="mono">${esc(x.text)}</span> (${esc(x.nav.name)})`).join(', ')}.</p>`
    : '';
  root.innerHTML = `
    <p class="hint"><strong>${esc(reqText)}</strong> Fills in what Flight Service asks for (COA C.1), from the flight area and the plan. Check each value before you submit.</p>
    <ul class="findings">${d.notes.map((x) => `<li class="${x.status}">${esc(x.text)}</li>`).join('')}</ul>
    <div class="grid2">
      <label class="field">Pilot filing<input id="nt-name" type="text" autocomplete="name" placeholder="${esc(plan.brief.rpic || 'Name')}" value="${esc(n.contactName)}" /></label>
      <label class="field">Phone during the flight<input id="nt-phone" type="tel" autocomplete="tel" placeholder="850-555-0100" value="${esc(n.contactPhone)}" /></label>
      <label class="field">Aircraft FAA registration<input id="nt-ac" type="text" autocapitalize="characters" spellcheck="false" placeholder="FA3..." value="${esc(n.aircraftId)}" /></label>
      <label class="field">Extra activity details (optional)<input id="nt-rmk" type="text" placeholder="e.g. Fire mapping, Big Swamp Fire" value="${esc(n.remarks)}" /></label>
    </div>
    <h3>Read out on the phone ${copyBtn('script', 'Copy all')}</h3>
    <div class="row">
      <a class="btn primary" href="tel:18009927433">Call Flight Service 1-800-WX-BRIEF</a>
    </div>
    <pre class="notam-pre">${esc(d.script)}</pre>
    <p class="hint">Ask the briefer to file a UAS (D) NOTAM, then read this out. The NOTAM line in the COA, <a href="tel:18774876867">1-877-487-6867</a>, also takes them.</p>
    <h3>Each value</h3>
    <table class="data notam-table">${rows}</table>
    ${others}
    <h3>About what the NOTAM will read ${copyBtn('preview')}</h3>
    <pre class="notam-pre">${esc(d.preview)}</pre>
    <p class="hint">Flight Service writes the final text and adds the location code and NOTAM number.
      To file online instead, use <a href="https://www.1800wxbrief.com/" target="_blank" rel="noopener">1800wxbrief.com</a> on a laptop; the phone site does not have the UAS form.</p>
    <label class="check"><input type="checkbox" id="nt-filed" ${plan.notamFiled ? 'checked' : ''} /> NOTAM filed</label>
    <label class="field">NOTAM number, once filed (optional)<input id="nt-no" type="text" placeholder="e.g. 12/345" value="${esc(plan.notamNumber)}" /></label>
    <p class="hint">Cancel the NOTAM when the flight is done or will not happen (COA C.3). These are the same as on the Area tab; the NOTAM check on the Checks tab turns Clear once the box is ticked.</p>
    <p class="hint" id="nt-status" role="status"></p>`;
  const values: Record<string, string> = Object.fromEntries(d.fields.map((f) => [f.id, f.value]));
  values.preview = d.preview;
  values.script = d.script;
  root.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((b) =>
    b.addEventListener('click', async () => {
      const ok = await copyText(values[b.dataset.copy!] ?? '');
      const st = document.getElementById('nt-status');
      if (st) st.textContent = ok ? 'Copied.' : 'Could not copy. Press and hold the text to copy it.';
      b.textContent = ok ? 'Copied' : 'Copy failed';
      setTimeout(() => (b.textContent = b.dataset.copy === 'script' ? 'Copy all' : 'Copy'), 1500);
    }),
  );
  const bind = (sel: string, set: (v: string) => void) =>
    root.querySelector<HTMLInputElement>(sel)?.addEventListener('change', (e) => {
      set((e.target as HTMLInputElement).value);
      savePlan();
      renderNotam();
      if (sel === '#nt-no') {
        renderArea();
        renderChecks();
      }
    });
  bind('#nt-name', (v) => (n.contactName = v.trim()));
  bind('#nt-phone', (v) => (n.contactPhone = v.trim()));
  bind('#nt-ac', (v) => (n.aircraftId = v.trim().toUpperCase()));
  bind('#nt-rmk', (v) => (n.remarks = v.trim()));
  bind('#nt-no', (v) => {
    plan.notamNumber = v.trim();
    if (plan.notamNumber) plan.notamFiled = true;
  });
  root.querySelector<HTMLInputElement>('#nt-filed')?.addEventListener('change', (e) => {
    plan.notamFiled = (e.target as HTMLInputElement).checked;
    savePlan();
    renderArea();
    renderChecks();
  });
}

// ---------- Data tab ----------
async function renderData() {
  const body = $('#tab-data');
  const pack = await packSummary();
  const popSaved = await populationSaved();
  const fqSaved = await frequenciesSaved();
  const now = Date.now();
  const lastRun = result
    ? `<h2>Last check</h2><table class="data"><tr><th>Dataset</th><th>Source</th><th>Effective</th></tr>
      ${result.layers
        .map((l) => {
          const end = effectiveEnd(l.effective);
          const expired = end && end.getTime() < now;
          return `<tr><td>${esc(DATASETS[l.id].title)}</td><td>${esc(l.source)}${l.error && l.source !== 'live' ? `<br><small>${esc(l.error)}</small>` : ''}</td><td>${esc(l.effective ?? 'not stated')}${expired ? ' <span class="chip caution">past cycle</span>' : ''}</td></tr>`;
        })
        .join('')}
      <tr><td>TFRs (time pulled from the FAA)</td><td>${esc(result.tfrSource)}</td><td>${result.tfrFetchedAt ? esc(new Date(result.tfrFetchedAt).toLocaleString()) : ''}</td></tr>
      ${
        weather
          ? `<tr><td>Point forecast</td><td>${weather.grid ? `NWS ${esc(weather.grid.office)}` : `unavailable<br><small>${esc(weather.gridError ?? '')}</small>`}</td><td>${weather.grid?.updated ? esc(new Date(weather.grid.updated).toLocaleString()) : ''}</td></tr>
      <tr><td>Winds aloft, temperature, pressure</td><td>${weather.model ? 'Open-Meteo' : `unavailable<br><small>${esc(weather.modelError ?? '')}</small>`}</td><td>${esc(new Date(weather.fetchedAt).toLocaleString())}</td></tr>
      <tr><td>Smoke forecast</td><td>${weather.smoke ? 'NOAA NDGD' : `unavailable<br><small>${esc(weather.smokeError ?? '')}</small>`}</td><td></td></tr>
      <tr><td>METAR / TAF (time pulled)</td><td>${esc(weather.stations.source)}${weather.stations.error && weather.stations.source !== 'live' ? `<br><small>${esc(weather.stations.error)}</small>` : ''}</td><td>${weather.stations.fetchedAt ? esc(new Date(weather.stations.fetchedAt).toLocaleString()) : ''}</td></tr>`
          : ''
      }
      <tr><td>Population (Census ${esc(population?.grid?.header.vintage ?? '2020')})</td><td>${population?.grid ? esc(population.source) : `unavailable${population?.error ? `<br><small>${esc(population.error)}</small>` : ''}`}</td><td>${population?.savedAt ? esc(new Date(population.savedAt).toLocaleDateString()) : ''}</td></tr>
      <tr><td>Radio frequencies (FAA NASR)</td><td>${freqData?.data ? esc(freqData.source) : `unavailable${freqData?.error ? `<br><small>${esc(freqData.error)}</small>` : ''}`}</td><td>${esc(freqData?.data?.effective ?? '')}</td></tr>
      <tr><td>Ground elevation</td><td>${result.groundAssumed ? 'assumed (no connection)' : 'USGS'}</td><td>${Math.round(result.groundFt)} ft MSL</td></tr>
      </table>`
    : '';
  body.innerHTML = `
    <div id="display-settings"></div>
    <h2>Altimeter <button class="why inline" id="alt-help" aria-label="How to use the altimeter tool">Help</button> <button class="why inline" data-rules="FAA-altimeter,CFR-107.51" aria-label="How the altimeter numbers are worked out">Why?</button></h2>
    <div id="alt-tool"></div>
    <h2 id="notam-tool">NOTAM filing <button class="why inline" data-rules="FFS-NOTAM,COA-C1,COA-C2,COA-C3,COA-C4" aria-label="Rules behind the NOTAM">Why?</button></h2>
    <div id="notam-body"></div>
    <h2>Field reference</h2>
    <p class="hint">Emergency steps and incident aviation basics. FFS policy first; NWCG fills the gaps.</p>
    <div class="field-ref">${fieldReferenceHtml(esc)}</div>
    <h2>Offline data pack</h2>
    <p class="hint">With a connection (Starlink at the trailer), checks use live FAA data. Download the Florida pack before heading somewhere without service; checks fall back to it automatically.</p>
    ${
      pack.length
        ? `<table class="data"><tr><th>Dataset</th><th>Features</th><th>Saved</th></tr>${pack
            .map((p) => {
              const ageDays = (now - new Date(p.fetchedAt).getTime()) / 864e5;
              return `<tr><td>${esc(p.title)}<br><small>${esc(p.effective ?? '')}</small></td><td>${p.count.toLocaleString('en-US')}</td><td>${esc(new Date(p.fetchedAt).toLocaleDateString())}${ageDays > DATASETS[p.id].cycleDays ? ' <span class="chip caution">old</span>' : ''}</td></tr>`;
            })
            .join('')}</table>`
        : '<p class="hint">No offline pack saved on this device.</p>'
    }
    <p class="hint">Census 2020 population grid (ground risk hint): ${popSaved ? `saved on this device ${esc(new Date(popSaved.savedAt).toLocaleDateString())}` : 'not saved on this device yet'}.</p>
    <p class="hint">Radio frequency list (FAA NASR): ${fqSaved ? `saved on this device ${esc(new Date(fqSaved.savedAt).toLocaleDateString())}${fqSaved.cycle ? `, cycle ${esc(fqSaved.cycle)}` : ''}` : 'not saved on this device yet'}.</p>
    <div class="row">
      <button class="btn primary" id="dl-pack">${pack.length ? 'Update Florida pack' : 'Download Florida pack'}</button>
      ${pack.length ? '<button class="btn" id="clear-pack">Delete pack</button>' : ''}
    </div>
    <p class="hint" id="pack-status"></p>
    <p class="hint">TFRs in the pack are a snapshot. Fire TFRs can appear within hours, so treat a saved TFR list as a starting point only.</p>
    ${lastRun}
    <h2>Authorizations used</h2>
    <dl class="kv">
      <dt>COA</dt><dd>${AUTHORIZATIONS.COA.number}, ${AUTHORIZATIONS.COA.effective} to ${AUTHORIZATIONS.COA.expires}</dd>
      <dt>CoW</dt><dd>${AUTHORIZATIONS.CoW.number}, ${AUTHORIZATIONS.CoW.effective} to ${AUTHORIZATIONS.CoW.expires}</dd>
    </dl>
  `;
  bindWhy(body);
  document.getElementById('alt-help')?.addEventListener('click', () => {
    $('#rule-body').innerHTML = ALTIMETER_HELP;
    const dlg = $('#rule-dialog') as HTMLDialogElement;
    dlg.showModal();
    dlg.scrollTop = 0;
  });
  renderDisplaySettings();
  renderAltimeter();
  renderNotam();
  document.getElementById('dl-pack')?.addEventListener('click', async (e) => {
    const btn = e.target as HTMLButtonElement;
    btn.disabled = true;
    const status = $('#pack-status');
    try {
      await downloadPack((m) => (status.textContent = m));
      await renderData();
    } catch (err) {
      status.textContent = `Download failed: ${plainError(err)}`;
      btn.disabled = false;
    }
  });
  document.getElementById('clear-pack')?.addEventListener('click', async () => {
    await clearPack();
    renderData();
  });
}

// ---------- Start ----------
useDisplay(display);
// Android app: light status bar icons over the dark green header.
if (isNative()) SystemBars.setStyle({ style: SystemBarsStyle.Dark }).catch(() => {});
barometerAvailable().then((ok) => {
  baroAvail = ok;
  if (ok) renderAltimeter();
});
recompute(!!plan.shape);
if (plan.mark) mapView.setMark(plan.mark.at, 'Entered point', !plan.shape);
renderArea();
renderChecks();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true })).catch(() => {});
}
