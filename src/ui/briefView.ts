import { esc } from './dom';
import type { Plan, Geometry, RunResult } from '../plan';
import { effectiveLight, crewedReport } from '../plan';
import { PATH_LABEL, type AuthReport } from '../checks/authorization';
import type { WeatherReport } from '../checks/weather';
import {
  GROUND_LABEL, GROUP_LABEL, LEVEL_LABEL, SEVERITY_LABEL, LIKELIHOOD_LABEL, assess, riskLevel,
  type GroundType, type Group, type Level, type Likelihood, type RiskAssessment, type ScoredHazard, type Severity,
} from '../brief/risk';
import type { FreqPlan } from '../checks/frequencies';
import { parseAltimeterSetting, hpaToInHg } from '../weather/altimeter';
import { fmtPop, popBand, type PopStats, type PopulationReport } from '../checks/population';
import { buildBrief, briefSignature, clearSection, clearHazards, clearRisk, hazardEntry, readiness, DEFAULT_BRIEF, type BriefContext, type RadioInfo, type BriefItem, type BriefSection, type BriefState, type Readiness } from '../brief/brief';

export interface BriefModel {
  ctx: BriefContext;
  sections: BriefSection[];
  ready: Readiness;
  /** Census population under the area; null if the data isn't loaded or doesn't cover the area. */
  population: PopulationReport | null;
  /** Why there is no population report, for the hint under the ground picker. */
  populationNote: string;
  corridor: boolean;
}

export interface PopulationInput {
  report: PopulationReport | null;
  note: string;
}

export function briefModel(
  plan: Plan,
  geo: Geometry,
  result: RunResult,
  auth: AuthReport,
  weather: WeatherReport | null,
  pop: PopulationInput = { report: null, note: 'Census population data not loaded.' },
  freq: FreqPlan | null = null,
): BriefModel {
  const light = effectiveLight(plan, geo);
  const crewed = crewedReport(plan, geo, auth.path, result.report.facts.tfr);
  const risk: RiskAssessment = assess(
    {
      altitudeFt: plan.altitudeFt,
      los: plan.los,
      light,
      mission: plan.mission,
      pilot: plan.pilot,
      nearStructure: plan.nearStructure,
      ground: plan.brief.ground,
      flight: geo.flight,
      buffered: geo.buffered,
      center: geo.center,
      lrz: plan.lrz.map((l) => l.at),
      deconflictNm: plan.deconflictNm,
      report: result.report,
      weather,
      crewed,
      population: pop.report,
      corridor: plan.shape?.kind === 'corridor',
    },
    plan.brief.risk,
    plan.brief.approver,
  );
  const ctx: BriefContext = {
    mission: plan.mission,
    los: plan.los,
    light,
    pilot: plan.pilot,
    supervisor: plan.supervisor,
    hasVO: plan.hasVO,
    altitudeFt: plan.altitudeFt,
    lrzCount: plan.lrz.length,
    aircraftName: plan.aircraft.name,
    auth,
    report: result.report,
    weather,
    risk,
    ranAt: result.ranAt,
    shapeKey: JSON.stringify([plan.shape, plan.lrz.map((l) => l.at), plan.crewed.helo.map((h) => h.at)]),
    crewed,
    onScene: plan.crewed.onScene,
    freq,
    radio: radioInfo(plan, result),
  };
  const sections = buildBrief(plan.brief, ctx);
  return { ctx, sections, ready: readiness(plan.brief, sections, ctx), population: pop.report, populationNote: pop.note, corridor: plan.shape?.kind === 'corridor' };
}

/** Ground and altimeter setting for the brief's altitude to report in MSL. */
function radioInfo(plan: Plan, result: RunResult): RadioInfo {
  const a = plan.altimeter;
  const parsed = a.setting.trim() ? parseAltimeterSetting(a.setting) : null;
  // The altimeter tool's typed-in ground wins over the area-center lookup when the pilot set one.
  const manual = a.groundAt === 'manual' && a.manualGroundFt != null;
  return {
    groundFt: manual ? (a.manualGroundFt as number) : result.groundFt,
    groundAssumed: manual ? false : result.groundAssumed,
    groundWhere: manual ? '(typed in on the Tools tab)' : 'at the area center',
    altimeterInHg: parsed?.ok ? hpaToInHg(parsed.hpa) : null,
    altimeterFrom: parsed?.ok ? a.settingFrom : '',
  };
}

const ITEM_CHIP: Record<BriefItem['status'], [string, string]> = {
  done: ['clear', 'Done'],
  todo: ['caution', 'To do'],
  stop: ['stop', 'No-go'],
  na: ['unknown', 'N/A'],
  info: ['unknown', 'Optional'],
  note: ['unknown', 'Info'],
};
export const LEVEL_CHIP: Record<Level, string> = { low: 'clear', medium: 'caution', high: 'stop', extreme: 'stop' };
const READY_CHIP = { ready: ['clear', 'Ready'], todo: ['caution', 'To do'], stop: ['stop', 'No-go'] } as const;
export function readyChip(r: Readiness): [string, string] {
  return [...READY_CHIP[r.status]] as [string, string];
}

/** Which collapsible parts the pilot has open, kept across re-renders. */
const openParts = new Set<string>(['risk-summary', 'sec-radio']);
/** Reference sections (radio scripts, altitude to report) stay open when they turn Done. */
const KEEP_OPEN = new Set(['radio']);
/** Each section's status at the last render, so a section folds itself when it becomes Done. */
const lastSectionStatus = new Map<string, SectionStatus>();
type SectionStatus = 'stop' | 'todo' | 'done';

export function sectionStatus(s: BriefSection): { status: SectionStatus; todo: number } {
  const todo = s.items.filter((i) => i.status === 'todo' && !i.optional).length;
  const stop = s.items.some((i) => i.status === 'stop');
  return { status: stop ? 'stop' : todo ? 'todo' : 'done', todo };
}

/**
 * Whether a section's card should be open. Sections with work left stay open.
 * A section the pilot just finished folds itself so the next one moves up;
 * a section that was already done stays however the pilot left it.
 */
export function sectionOpen(id: string, status: SectionStatus, prev: SectionStatus | undefined, open: Set<string>): boolean {
  const key = `sec-${id}`;
  if (status !== 'done') return true;
  if (prev && prev !== 'done' && !KEEP_OPEN.has(id)) open.delete(key);
  return open.has(key);
}

function itemHtml(b: BriefState, it: BriefItem): string {
  const [cls, word] = ITEM_CHIP[it.status];
  let input = '';
  if (it.input?.kind === 'check') {
    input = `<label class="check"><input type="checkbox" data-bool="${it.input.field}" ${b[it.input.field] ? 'checked' : ''}/> ${esc(it.label)}</label>`;
  } else if (it.input?.kind === 'text') {
    const v = esc(b[it.input.field]);
    const ph = it.input.placeholder ? `placeholder="${esc(it.input.placeholder)}"` : '';
    input = `<label class="field">${esc(it.label)}${it.input.multiline ? `<textarea rows="2" data-text="${it.input.field}" ${ph}>${v}</textarea>` : `<input type="text" data-text="${it.input.field}" value="${v}" ${ph}/>`}</label>`;
  } else if (it.input?.kind === 'select') {
    const cur = String(b[it.input.field]);
    input = `<label class="field">${esc(it.label)}<select data-text="${it.input.field}">${it.input.options
      .map(([k, t]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(t)}</option>`)
      .join('')}</select></label>`;
  } else {
    input = `<div class="item-label">${esc(it.label)}</div>`;
  }
  return `<li class="brief-item ${it.status}">
    <span class="chip ${cls}">${word}</span>
    <div class="item-body">${input}${it.detail ? `<div class="detail">${esc(it.detail)}</div>` : ''}</div>
  </li>`;
}

function sectionHtml(b: BriefState, s: BriefSection): string {
  const { status, todo } = sectionStatus(s);
  const [cls, word] = status === 'stop' ? ['stop', 'No-go'] : todo ? ['caution', `${todo} to do`] : ['clear', 'Done'];
  const key = `sec-${s.id}`;
  const open = sectionOpen(s.id, status, lastSectionStatus.get(s.id), openParts);
  lastSectionStatus.set(s.id, status);
  return `<details class="card" id="brief-${key}" data-part="${key}" ${open ? 'open' : ''}>
    <summary><div class="card-head"><span class="chip ${cls}">${word}</span>
      <div><div class="card-title">${esc(s.title)}</div>${s.note ? `<div class="card-sum">${esc(s.note)}</div>` : ''}</div>
      <button class="why" data-rules="${s.rules.join(',')}" aria-label="Rules behind ${esc(s.title)}">Why?</button></div></summary>
    <ul class="brief-items">${s.items.map((i) => itemHtml(b, i)).join('')}</ul>
    ${s.items.some((i) => i.input) ? `<div class="row end"><button class="btn small" data-clear-sec="${s.id}">Clear ${esc(s.title)}</button></div>` : ''}
  </details>`;
}

const sevOptions = (cur: number | null, blank: string) =>
  `<option value="" ${cur == null ? 'selected' : ''}>${blank}</option>` +
  ([1, 2, 3, 4] as Severity[]).map((n) => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n} ${SEVERITY_LABEL[n]}</option>`).join('');
const likOptions = (cur: number | null, blank: string) =>
  `<option value="" ${cur == null ? 'selected' : ''}>${blank}</option>` +
  ([1, 2, 3, 4, 5] as Likelihood[]).map((n) => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n} ${LIKELIHOOD_LABEL[n]}</option>`).join('');

function hazardHtml(b: BriefState, h: ScoredHazard): string {
  const e = b.risk[h.def.id];
  const key = `hz-${h.def.id}`;
  const s = h.suggestion;
  const sugLevel = riskLevel(s.severity, s.likelihood);
  const all = [...new Set([...h.def.mitigations, ...(e?.mitigations ?? [])])];
  const open = openParts.has(key);
  const isSuggested = h.severity === s.severity && h.likelihood === s.likelihood;
  const sum = h.scored
    ? `${esc(LEVEL_LABEL[h.level!])}${h.resLevel !== h.level ? ` → ${esc(LEVEL_LABEL[h.resLevel!])} after mitigation` : ''}`
    : 'Not scored yet';
  const resSame = e?.resSeverity == null && e?.resLikelihood == null;
  return `<details class="card hazard" data-part="${key}" ${open ? 'open' : ''}>
    <summary><div class="card-head">
      <span class="chip ${h.scored ? LEVEL_CHIP[h.resLevel!] : 'unknown'}">${h.scored ? LEVEL_LABEL[h.resLevel!] : 'Score'}</span>
      <div><div class="card-title">${h.def.n}. ${esc(h.def.title)}</div>
        <div class="card-sum">${esc(GROUP_LABEL[h.def.group])} · ${sum}</div></div>
      <button class="why" data-rules="${h.def.rules.join(',')}" aria-label="Rules behind hazard ${h.def.n}">Why?</button>
    </div></summary>
    <div class="hz-body" data-hz="${h.def.id}">
      <div class="grid2">
        <label class="field">Severity<select data-score="severity">${sevOptions(h.severity, 'Pick severity')}</select></label>
        <label class="field">Likelihood<select data-score="likelihood">${likOptions(h.likelihood, 'Pick likelihood')}</select></label>
      </div>
      <details class="suggest" data-part="sug-${h.def.id}" ${openParts.has(`sug-${h.def.id}`) ? 'open' : ''}>
        <summary>What the checks found${s.na ? ' (not found for this flight)' : ''}</summary>
        <ul class="reasons">${s.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
        <p class="hint">From: ${esc(h.def.prefill)}. A starting point from these findings would be ${s.severity} ${SEVERITY_LABEL[s.severity]} × ${s.likelihood} ${LIKELIHOOD_LABEL[s.likelihood]} = ${LEVEL_LABEL[sugLevel]}.</p>
        ${isSuggested ? '' : `<button class="btn small" data-reset="1">Use ${s.severity} × ${s.likelihood}</button>`}
      </details>
      ${
        h.scored
          ? `<div class="mitigations"><div class="sub">Mitigations</div>
        ${all.map((m) => `<label class="check"><input type="checkbox" data-mit="${esc(m)}" ${e?.mitigations.includes(m) ? 'checked' : ''}/> ${esc(m)}</label>`).join('')}
        <label class="field">Other mitigation<input type="text" data-custom="1" value="${esc(e?.custom ?? '')}"/></label>
      </div>
      <div class="grid2">
        <label class="field">Residual severity<select data-score="resSeverity">${sevOptions(resSame || e?.resSeverity == null ? null : h.resSeverity, 'Same as starting')}</select></label>
        <label class="field">Residual likelihood<select data-score="resLikelihood">${likOptions(resSame || e?.resLikelihood == null ? null : h.resLikelihood, 'Same as starting')}</select></label>
      </div>
      <p class="hint">Residual risk: ${esc(LEVEL_LABEL[h.resLevel!])}</p>`
          : ''
      }
      ${h.issues.map((x) => `<p class="warn">${esc(x)}</p>`).join('')}
      ${e && (h.scored || e.mitigations.length || e.custom) ? `<div class="row end"><button class="btn small" data-clear-hz="1">Clear hazard ${h.def.n}</button></div>` : ''}
    </div>
  </details>`;
}

function matrixHtml(): string {
  const rows = ([5, 4, 3, 2, 1] as Likelihood[])
    .map((l) => `<tr><th>${l} ${LIKELIHOOD_LABEL[l]}</th>${([1, 2, 3, 4] as Severity[]).map((s) => { const lv = riskLevel(s, l); return `<td class="m-${lv}">${LEVEL_LABEL[lv]}</td>`; }).join('')}</tr>`)
    .join('');
  return `<table class="matrix"><tr><th>Likelihood \\ Severity</th>${([1, 2, 3, 4] as Severity[]).map((s) => `<th>${s} ${SEVERITY_LABEL[s]}</th>`).join('')}</tr>${rows}</table>`;
}

function populationHtml(b: BriefState, m: BriefModel): string {
  const p = m.population;
  if (!p || (!p.flight && !p.buffered)) return `<p class="hint">${esc(p ? 'The area is outside the Census population grid (Florida only).' : m.populationNote)}</p>`;
  const row = (name: string, s: PopStats | null) =>
    s
      ? `<tr><td>${esc(name)}</td><td>${fmtPop(s.maxPerKm2)}<br><small>${esc(popBand(s.maxPerKm2).label)}</small></td><td>${fmtPop(s.meanPerKm2)}</td><td>${fmtPop(s.people)}</td></tr>`
      : '';
  const sug = p.suggested;
  const same = sug === b.ground;
  return `<div class="pop">
    <table class="data"><tr><th>Census ${esc(p.vintage)} residents</th><th>Highest per km²</th><th>Average per km²</th><th>Residents</th></tr>
      ${row(m.corridor ? 'Route corridor' : 'Flight area', p.flight)}${row('With the buffer', p.buffered)}</table>
    ${
      sug
        ? `<p class="hint">The highest density in the buffered area points to "${esc(GROUND_LABEL[sug])}".${same ? ' That matches your pick.' : ''}
          Census counts where people live, not roads, work sites, campers or events, so check the area yourself. ${p.from === 'saved copy' ? 'Using the copy saved on this device.' : ''}
          <button class="why" data-rules="SORA-population">Why?</button></p>
          ${same ? '' : `<div class="row"><button class="btn small" id="ground-use" data-ground="${sug}">Use "${esc(GROUND_LABEL[sug])}"</button></div>`}`
        : ''
    }
  </div>`;
}

function riskHtml(b: BriefState, risk: RiskAssessment, m: BriefModel): string {
  const chip = (l: Level | null) => (l ? `<span class="chip ${LEVEL_CHIP[l]}">${LEVEL_LABEL[l]}</span>` : '<span class="chip unknown">Not scored</span>');
  const g = (k: Group) => `<div class="grp"><div class="sub">${GROUP_LABEL[k]}</div>${chip(risk.groups[k])}</div>`;
  const left = risk.hazards.filter((h) => !h.scored).length;
  return `
    <h2 id="brief-risk">Risk assessment <button class="why" data-rules="FFS-risk,SORA-groups,POL-III">Why?</button></h2>
    <label class="field">Ground under the area (ground risk)
      <select data-text="ground">${[['', 'Pick one'] as [string, string], ...(Object.entries(GROUND_LABEL) as [GroundType, string][])]
        .map(([k, t]) => `<option value="${k}" ${k === b.ground ? 'selected' : ''}>${esc(t)}</option>`)
        .join('')}</select></label>
    ${populationHtml(b, m)}
    <div class="groups">${g('air')}${g('ground')}${g('ops')}
      <div class="grp"><div class="sub">Overall</div>${chip(risk.overall)}</div></div>
    ${
      risk.blocked
        ? '<div class="banner stop">A hazard is Extremely High: no-go. Change the plan, or seek an SGI or ATO COA.</div>'
        : risk.approval
          ? `<div class="banner ${LEVEL_CHIP[risk.approval.level]}">${esc(risk.approval.text)}</div>`
          : `<div class="banner unknown">Score all 12 hazards to see the overall risk and who accepts it (${left} left).</div>`
    }
    ${risk.approval?.needsName ? `<label class="field">Approved by (${esc(risk.approval.who)})<input type="text" data-text="approver" value="${esc(b.approver)}" autocomplete="name"/></label>` : ''}
    <details class="card" data-part="risk-matrix" ${openParts.has('risk-matrix') ? 'open' : ''}><summary><div class="card-title">Scoring matrix</div></summary>${matrixHtml()}</details>
    <p class="hint">Open each hazard and pick a severity and likelihood. "What the checks found" shows what the airspace, weather and mission checks turned up for that hazard. Then pick mitigations and rescore what remains if they lower it.</p>
    ${(['air', 'ground', 'ops'] as Group[])
      .map(
        (grp) => `<div class="hz-group"><h3>${GROUP_LABEL[grp]} hazards ${chip(risk.groups[grp])}
          <button class="btn small" data-clear-grp="${grp}">Clear ${GROUP_LABEL[grp].toLowerCase()}</button></h3>
          ${risk.hazards.filter((h) => h.def.group === grp).map((h) => hazardHtml(b, h)).join('')}</div>`,
      )
      .join('')}
    <div class="row"><button class="btn" id="risk-clear">Clear the whole risk assessment</button></div>
  `;
}

function acksHtml(b: BriefState, ready: Readiness): string {
  const list = b.acks
    .map((a, i) => `<li>${esc(a.name)} (${esc(a.role)}), ${esc(new Date(a.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))} <button class="btn small" data-unack="${i}" aria-label="Remove ${esc(a.name)}">Remove</button></li>`)
    .join('');
  return `
    <h2 id="brief-crew">Crew acknowledgment <button class="why" data-rules="CoW-28,OG-1,POL-V2b4">Why?</button></h2>
    <p class="hint">Each crew member confirms they heard the brief and the risk assessment. If the plan or a score changes afterward, the crew must acknowledge again. Reassess in flight when wind, smoke or traffic changes.</p>
    ${b.acks.length && !ready.acksFresh ? '<div class="banner caution">The plan or risk changed since these acknowledgments. Brief the crew again.</div>' : ''}
    ${list ? `<ul class="acks">${list}</ul>` : ''}
    <div class="grid2">
      <label class="field">Name<input id="ack-name" type="text" autocomplete="name" value="${b.acks.length ? '' : esc(b.rpic)}"/></label>
      <label class="field">Role<select id="ack-role">${['RPIC', 'VO', 'Remote pilot', 'Supervising UASP', 'Burn Boss / IC', 'Other'].map((r) => `<option>${r}</option>`).join('')}</select></label>
    </div>
    <div class="row"><button class="btn primary wide" id="ack-add">Acknowledge brief and risk</button></div>
    ${b.acks.length ? '<div class="row end"><button class="btn small" id="ack-clear">Clear acknowledgments</button></div>' : ''}
  `;
}

export interface BriefDeps {
  plan: Plan;
  model: BriefModel | null;
  save: () => void;
  rerender: () => void;
  bindWhy: (root: HTMLElement) => void;
  exportKml: () => void;
  exportBrief: (kind: 'html' | 'share') => void;
}

export function renderBriefTab(root: HTMLElement, d: BriefDeps) {
  const b = d.plan.brief;
  if (!d.model) {
    root.innerHTML = '<p class="hint">Draw a flight area and run the checks first. The brief pulls in the authorization, weather and airspace results.</p>';
    return;
  }
  const { sections, ready, ctx } = d.model;
  const scroll = root.scrollTop;
  const [cls] = readyChip(ready);
  const firstSections = sections.filter((s) => s.id !== 'land');
  const land = sections.find((s) => s.id === 'land');
  const secTodo = sections.reduce((n, s) => n + (sectionStatus(s).status === 'done' ? 0 : 1), 0);
  const secStop = sections.some((s) => sectionStatus(s).status === 'stop');
  const hzLeft = ctx.risk.hazards.filter((h) => !h.scored).length;
  const crewState = !b.acks.length ? 'none' : ready.acksFresh ? 'ok' : 'stale';
  const n = (v: number | string, k = '') => `<span class="jump-n ${k}">${v}</span>`;
  const jump = (target: string, label: string, badge = '') => `<button class="jump-btn" data-jump="${target}">${esc(label)}${badge ? ` ${badge}` : ''}</button>`;
  // The first section with work left, so the pilot can go straight to the next job.
  const nextSec = sections.find((s) => sectionStatus(s).status !== 'done');
  root.innerHTML = `
    <div class="banner ${cls === 'clear' ? 'clear' : cls}">${esc(ready.headline)}</div>
    <nav class="jump" aria-label="Jump to part of the brief">
      ${nextSec ? jump(`brief-sec-${nextSec.id}`, 'Next to do') : ''}
      ${jump('brief-top', 'Brief', secTodo ? n(secTodo, secStop ? 'stop' : '') : n('✓', 'done'))}
      ${jump('brief-risk', 'Risk', hzLeft ? n(hzLeft) : n('✓', 'done'))}
      ${jump('brief-crew', 'Crew', crewState === 'ok' ? n(b.acks.length, 'done') : crewState === 'stale' ? n('!', 'stop') : '')}
      ${jump('brief-share-h', 'Share')}
      <button class="jump-btn" data-fold-done="1">Fold done</button>
    </nav>
    ${
      ready.blockers.length + ready.missing.length
        ? `<details class="card" data-part="missing" ${openParts.has('missing') ? 'open' : ''}><summary><div class="card-title">What's left (${ready.blockers.length + ready.missing.length})</div></summary>
          <ul class="findings">${ready.blockers.map((m) => `<li class="stop">${esc(m)}</li>`).join('')}${ready.missing.map((m) => `<li class="caution">${esc(m)}</li>`).join('')}</ul></details>`
        : ''
    }
    <h2 id="brief-top">Pre-flight brief <button class="why" data-rules="OG-1">Why?</button></h2>
    ${firstSections.map((s) => sectionHtml(b, s)).join('')}
    ${land ? sectionHtml(b, land) : ''}
    ${riskHtml(b, ctx.risk, d.model)}
    ${acksHtml(b, ready)}
    <h2 id="brief-share-h">Share and record</h2>
    <div class="row">
      <button class="btn" id="brief-share">Share or copy brief</button>
      <button class="btn" id="brief-dl">Download brief</button>
      <button class="btn" id="brief-kml">Export KML</button>
    </div>
    <div class="row"><button class="btn" id="brief-new">Clear everything and start a new brief</button></div>
    <p class="disclaimer">This tool advises. The RPIC keeps final authority and can abort at any time (POL III.2.a). Keep the downloaded brief with the flight record for FAA inspection (CoW 28.a).</p>
  `;
  root.scrollTop = scroll;
  bind(root, d);
}

function bind(root: HTMLElement, d: BriefDeps) {
  const b = d.plan.brief;
  const commit = () => {
    d.save();
    d.rerender();
  };
  root.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const el = root.querySelector<HTMLElement>(`#${btn.dataset.jump}`);
      if (el instanceof HTMLDetailsElement) el.open = true;
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }),
  );
  // Close every finished section and every scored hazard (and the open helpers), leaving work still to do.
  root.querySelector('[data-fold-done]')?.addEventListener('click', () => {
    const m = d.model!;
    for (const s of m.sections) if (sectionStatus(s).status === 'done') openParts.delete(`sec-${s.id}`);
    for (const h of m.ctx.risk.hazards) if (h.scored) openParts.delete(`hz-${h.def.id}`);
    openParts.delete('risk-matrix');
    openParts.delete('missing');
    d.rerender();
  });
  root.querySelectorAll<HTMLDetailsElement>('details[data-part]').forEach((el) =>
    el.addEventListener('toggle', () => (el.open ? openParts.add(el.dataset.part!) : openParts.delete(el.dataset.part!))),
  );
  root.querySelectorAll<HTMLInputElement>('[data-bool]').forEach((el) =>
    el.addEventListener('change', () => {
      (b as unknown as Record<string, boolean>)[el.dataset.bool!] = el.checked;
      commit();
    }),
  );
  root.querySelectorAll<HTMLInputElement>('[data-text]').forEach((el) =>
    el.addEventListener('change', () => {
      (b as unknown as Record<string, string>)[el.dataset.text!] = el.value.trim();
      commit();
    }),
  );
  root.querySelector<HTMLButtonElement>('#ground-use')?.addEventListener('click', (ev) => {
    b.ground = (ev.currentTarget as HTMLButtonElement).dataset.ground as GroundType;
    commit();
  });
  root.querySelectorAll<HTMLElement>('[data-hz]').forEach((body) => {
    const e = hazardEntry(b, body.dataset.hz!);
    body.querySelectorAll<HTMLSelectElement>('[data-score]').forEach((el) =>
      el.addEventListener('change', () => {
        const k = el.dataset.score as 'severity' | 'likelihood' | 'resSeverity' | 'resLikelihood';
        if (el.value === '') delete e[k];
        else (e as unknown as Record<string, number>)[k] = Number(el.value);
        // A new starting score resets the residual so it is rescored from there.
        if (k === 'severity') delete e.resSeverity;
        if (k === 'likelihood') delete e.resLikelihood;
        commit();
      }),
    );
    body.querySelector('[data-reset]')?.addEventListener('click', (ev) => {
      ev.preventDefault();
      const sug = d.model!.ctx.risk.hazards.find((h) => h.def.id === body.dataset.hz)!.suggestion;
      e.severity = sug.severity;
      e.likelihood = sug.likelihood;
      delete e.resSeverity;
      delete e.resLikelihood;
      commit();
    });
    body.querySelectorAll<HTMLInputElement>('[data-mit]').forEach((el) =>
      el.addEventListener('change', () => {
        const m = el.dataset.mit!;
        e.mitigations = el.checked ? [...new Set([...e.mitigations, m])] : e.mitigations.filter((x) => x !== m);
        commit();
      }),
    );
    body.querySelector<HTMLInputElement>('[data-custom]')?.addEventListener('change', (ev) => {
      e.custom = (ev.target as HTMLInputElement).value.trim();
      commit();
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-unack]').forEach((el) =>
    el.addEventListener('click', () => {
      b.acks.splice(Number(el.dataset.unack), 1);
      if (!b.acks.length) b.ackSig = '';
      commit();
    }),
  );
  root.querySelector('#ack-add')?.addEventListener('click', () => {
    const name = (root.querySelector('#ack-name') as HTMLInputElement).value.trim();
    const role = (root.querySelector('#ack-role') as HTMLSelectElement).value;
    if (!name) {
      (root.querySelector('#ack-name') as HTMLInputElement).focus();
      return;
    }
    const model = d.model!;
    const sig = briefSignature(model.ctx);
    const now = new Date().toISOString();
    if (b.acks.length && b.ackSig !== sig) {
      b.log.push({ at: now, text: 'Plan or risk changed; earlier acknowledgments cleared and the crew re-briefed.' });
      b.acks = [];
    }
    b.ackSig = sig;
    b.acks.push({ name, role, at: now });
    b.log.push({ at: now, text: `${name} (${role}) acknowledged. Risk ${model.ctx.risk.overall ? LEVEL_LABEL[model.ctx.risk.overall] : 'not scored'}; ${model.ctx.auth.path ? PATH_LABEL[model.ctx.auth.path] : 'no authorization path'}.` });
    if (b.log.length > 50) b.log.splice(0, b.log.length - 50);
    commit();
  });
  const ask = (what: string) => window.confirm(`Clear ${what}? This can't be undone.`);
  root.querySelectorAll<HTMLButtonElement>('[data-clear-sec]').forEach((el) =>
    el.addEventListener('click', () => {
      const sec = d.model!.sections.find((x) => x.id === el.dataset.clearSec);
      if (!sec || !ask(`the ${sec.title} section`)) return;
      clearSection(b, sec);
      commit();
    }),
  );
  root.querySelectorAll<HTMLButtonElement>('[data-clear-grp]').forEach((el) =>
    el.addEventListener('click', () => {
      const grp = el.dataset.clearGrp as Group;
      if (!ask(`every ${GROUP_LABEL[grp].toLowerCase()} hazard${grp === 'ground' ? ' and the ground type' : ''}`)) return;
      clearHazards(b, d.model!.ctx.risk.hazards.filter((h) => h.def.group === grp).map((h) => h.def.id));
      if (grp === 'ground') b.ground = '';
      commit();
    }),
  );
  root.querySelectorAll<HTMLElement>('[data-hz]').forEach((body) =>
    body.querySelector('[data-clear-hz]')?.addEventListener('click', (ev) => {
      ev.preventDefault();
      if (!ask('this hazard\'s scores and mitigations')) return;
      clearHazards(b, [body.dataset.hz!]);
      commit();
    }),
  );
  root.querySelector('#risk-clear')?.addEventListener('click', () => {
    if (!ask('the whole risk assessment')) return;
    clearRisk(b);
    commit();
  });
  root.querySelector('#ack-clear')?.addEventListener('click', () => {
    if (!ask('all crew acknowledgments')) return;
    b.acks = [];
    b.ackSig = '';
    b.log.push({ at: new Date().toISOString(), text: 'Acknowledgments cleared.' });
    commit();
  });
  root.querySelector('#brief-share')?.addEventListener('click', () => d.exportBrief('share'));
  root.querySelector('#brief-dl')?.addEventListener('click', () => d.exportBrief('html'));
  root.querySelector('#brief-kml')?.addEventListener('click', d.exportKml);
  root.querySelector('#brief-new')?.addEventListener('click', () => {
    if (!window.confirm('Clear this brief, risk scores and acknowledgments? The flight area and settings stay.')) return;
    d.plan.brief = structuredClone(DEFAULT_BRIEF);
    openParts.clear();
    openParts.add('risk-summary');
    commit();
  });
  d.bindWhy(root);
}

