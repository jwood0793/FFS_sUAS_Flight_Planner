import { esc } from './dom';
import type { Plan, Geometry, RunResult } from '../plan';
import { effectiveLight } from '../plan';
import { PATH_LABEL, type AuthReport } from '../checks/authorization';
import type { WeatherReport } from '../checks/weather';
import {
  GROUND_LABEL, GROUP_LABEL, LEVEL_LABEL, SEVERITY_LABEL, LIKELIHOOD_LABEL, assess, riskLevel,
  type GroundType, type Group, type Level, type Likelihood, type RiskAssessment, type ScoredHazard, type Severity,
} from '../brief/risk';
import { buildBrief, briefSignature, hazardEntry, readiness, DEFAULT_BRIEF, type BriefContext, type BriefItem, type BriefSection, type BriefState, type Readiness } from '../brief/brief';

export interface BriefModel {
  ctx: BriefContext;
  sections: BriefSection[];
  ready: Readiness;
}

export function briefModel(plan: Plan, geo: Geometry, result: RunResult, auth: AuthReport, weather: WeatherReport | null): BriefModel {
  const light = effectiveLight(plan, geo);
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
    shapeKey: JSON.stringify([plan.shape, plan.lrz.map((l) => l.at)]),
  };
  const sections = buildBrief(plan.brief, ctx);
  return { ctx, sections, ready: readiness(plan.brief, sections, ctx) };
}

const ITEM_CHIP: Record<BriefItem['status'], [string, string]> = {
  done: ['clear', 'Done'],
  todo: ['caution', 'To do'],
  stop: ['stop', 'No-go'],
  na: ['unknown', 'N/A'],
  info: ['unknown', 'Optional'],
};
export const LEVEL_CHIP: Record<Level, string> = { low: 'clear', medium: 'caution', high: 'stop', extreme: 'stop' };
const READY_CHIP = { ready: ['clear', 'Ready'], todo: ['caution', 'To do'], stop: ['stop', 'No-go'] } as const;
export function readyChip(r: Readiness): [string, string] {
  return [...READY_CHIP[r.status]] as [string, string];
}

/** Which collapsible parts the pilot has open, kept across re-renders. */
const openParts = new Set<string>(['risk-summary']);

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
  const todo = s.items.filter((i) => i.status === 'todo' && !i.optional).length;
  const stop = s.items.some((i) => i.status === 'stop');
  const [cls, word] = stop ? ['stop', 'No-go'] : todo ? ['caution', `${todo} to do`] : ['clear', 'Done'];
  const key = `sec-${s.id}`;
  const open = openParts.has(key) || stop || todo > 0;
  return `<details class="card" data-part="${key}" ${open ? 'open' : ''}>
    <summary><div class="card-head"><span class="chip ${cls}">${word}</span>
      <div><div class="card-title">${esc(s.title)}</div>${s.note ? `<div class="card-sum">${esc(s.note)}</div>` : ''}</div>
      <button class="why" data-rules="${s.rules.join(',')}" aria-label="Rules behind ${esc(s.title)}">Why?</button></div></summary>
    <ul class="brief-items">${s.items.map((i) => itemHtml(b, i)).join('')}</ul>
  </details>`;
}

const sevOptions = (cur: number) =>
  ([1, 2, 3, 4] as Severity[]).map((n) => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n} ${SEVERITY_LABEL[n]}</option>`).join('');
const likOptions = (cur: number) =>
  ([1, 2, 3, 4, 5] as Likelihood[]).map((n) => `<option value="${n}" ${n === cur ? 'selected' : ''}>${n} ${LIKELIHOOD_LABEL[n]}</option>`).join('');

function hazardHtml(b: BriefState, h: ScoredHazard): string {
  const e = b.risk[h.def.id];
  const key = `hz-${h.def.id}`;
  const s = h.suggestion;
  const sugLevel = riskLevel(s.severity, s.likelihood);
  const all = [...new Set([...h.def.mitigations, ...(e?.mitigations ?? [])])];
  const open = openParts.has(key);
  return `<details class="card hazard" data-part="${key}" ${open ? 'open' : ''}>
    <summary><div class="card-head">
      <span class="chip ${h.reviewed ? LEVEL_CHIP[h.resLevel] : 'unknown'}">${h.reviewed ? LEVEL_LABEL[h.resLevel] : 'Confirm'}</span>
      <div><div class="card-title">${h.def.n}. ${esc(h.def.title)}</div>
        <div class="card-sum">${esc(GROUP_LABEL[h.def.group])} · ${esc(LEVEL_LABEL[h.level])}${h.resLevel !== h.level ? ` → ${esc(LEVEL_LABEL[h.resLevel])} after mitigation` : ''}${s.na ? ' · not found for this flight' : ''}</div></div>
      <button class="why" data-rules="${h.def.rules.join(',')}" aria-label="Rules behind hazard ${h.def.n}">Why?</button>
    </div></summary>
    <div class="hz-body" data-hz="${h.def.id}">
      <p class="hint">Suggested: ${s.severity} ${SEVERITY_LABEL[s.severity]} × ${s.likelihood} ${LIKELIHOOD_LABEL[s.likelihood]} = ${LEVEL_LABEL[sugLevel]}. From: ${esc(h.def.prefill)}.</p>
      <ul class="reasons">${s.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
      <div class="grid2">
        <label class="field">Severity${h.overridden ? ' (changed)' : ''}<select data-score="severity">${sevOptions(h.severity)}</select></label>
        <label class="field">Likelihood${h.overridden ? ' (changed)' : ''}<select data-score="likelihood">${likOptions(h.likelihood)}</select></label>
      </div>
      ${h.overridden ? '<button class="btn small" data-reset="1">Use suggested score</button>' : ''}
      <div class="mitigations"><div class="sub">Mitigations</div>
        ${all.map((m) => `<label class="check"><input type="checkbox" data-mit="${esc(m)}" ${e?.mitigations.includes(m) ? 'checked' : ''}/> ${esc(m)}</label>`).join('')}
        <label class="field">Other mitigation<input type="text" data-custom="1" value="${esc(e?.custom ?? '')}"/></label>
      </div>
      <div class="grid2">
        <label class="field">Residual severity<select data-score="resSeverity">${sevOptions(h.resSeverity)}</select></label>
        <label class="field">Residual likelihood<select data-score="resLikelihood">${likOptions(h.resLikelihood)}</select></label>
      </div>
      ${h.issues.map((x) => `<p class="warn">${esc(x)}</p>`).join('')}
      <label class="check strong"><input type="checkbox" data-reviewed="1" ${h.reviewed ? 'checked' : ''}/> I reviewed this hazard: residual risk ${esc(LEVEL_LABEL[h.resLevel])}</label>
    </div>
  </details>`;
}

function matrixHtml(): string {
  const rows = ([5, 4, 3, 2, 1] as Likelihood[])
    .map((l) => `<tr><th>${l} ${LIKELIHOOD_LABEL[l]}</th>${([1, 2, 3, 4] as Severity[]).map((s) => { const lv = riskLevel(s, l); return `<td class="m-${lv}">${LEVEL_LABEL[lv]}</td>`; }).join('')}</tr>`)
    .join('');
  return `<table class="matrix"><tr><th>Likelihood \\ Severity</th>${([1, 2, 3, 4] as Severity[]).map((s) => `<th>${s} ${SEVERITY_LABEL[s]}</th>`).join('')}</tr>${rows}</table>`;
}

function riskHtml(b: BriefState, risk: RiskAssessment): string {
  const g = (k: Group) => `<div class="grp"><div class="sub">${GROUP_LABEL[k]}</div><span class="chip ${LEVEL_CHIP[risk.groups[k]]}">${LEVEL_LABEL[risk.groups[k]]}</span></div>`;
  return `
    <h2>Risk assessment <button class="why" data-rules="FFS-risk,SORA-groups,POL-III">Why?</button></h2>
    <label class="field">Ground under the area (ground risk)
      <select data-text="ground">${[['', 'Pick one'] as [string, string], ...(Object.entries(GROUND_LABEL) as [GroundType, string][])]
        .map(([k, t]) => `<option value="${k}" ${k === b.ground ? 'selected' : ''}>${esc(t)}</option>`)
        .join('')}</select></label>
    <div class="groups">${g('air')}${g('ground')}${g('ops')}
      <div class="grp"><div class="sub">Overall</div><span class="chip ${LEVEL_CHIP[risk.overall]}">${LEVEL_LABEL[risk.overall]}</span></div></div>
    <div class="banner ${risk.blocked ? 'stop' : LEVEL_CHIP[risk.overall]}">${esc(risk.approval.text)}</div>
    ${risk.approval.needsName ? `<label class="field">Approved by (${esc(risk.approval.who)})<input type="text" data-text="approver" value="${esc(b.approver)}" autocomplete="name"/></label>` : ''}
    <details class="card" data-part="risk-matrix" ${openParts.has('risk-matrix') ? 'open' : ''}><summary><div class="card-title">Scoring matrix</div></summary>${matrixHtml()}</details>
    <p class="hint">Scores start from the app's suggestion. Open each hazard, confirm or change the score, pick mitigations, rescore what remains, and tick "I reviewed this hazard".</p>
    ${risk.hazards.map((h) => hazardHtml(b, h)).join('')}
  `;
}

function acksHtml(b: BriefState, ready: Readiness): string {
  const list = b.acks
    .map((a, i) => `<li>${esc(a.name)} (${esc(a.role)}), ${esc(new Date(a.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))} <button class="btn small" data-unack="${i}" aria-label="Remove ${esc(a.name)}">Remove</button></li>`)
    .join('');
  return `
    <h2>Crew acknowledgment <button class="why" data-rules="CoW-28,OG-1,POL-V2b4">Why?</button></h2>
    <p class="hint">Each crew member confirms they heard the brief and the risk assessment. If the plan or a score changes afterward, the crew must acknowledge again. Reassess in flight when wind, smoke or traffic changes.</p>
    ${b.acks.length && !ready.acksFresh ? '<div class="banner caution">The plan or risk changed since these acknowledgments. Brief the crew again.</div>' : ''}
    ${list ? `<ul class="acks">${list}</ul>` : ''}
    <div class="grid2">
      <label class="field">Name<input id="ack-name" type="text" autocomplete="name" value="${b.acks.length ? '' : esc(b.rpic)}"/></label>
      <label class="field">Role<select id="ack-role">${['RPIC', 'VO', 'Remote pilot', 'Supervising UASP', 'Burn Boss / IC', 'Other'].map((r) => `<option>${r}</option>`).join('')}</select></label>
    </div>
    <div class="row"><button class="btn primary wide" id="ack-add">Acknowledge brief and risk</button></div>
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
  root.innerHTML = `
    <div class="banner ${cls === 'clear' ? 'clear' : cls}">${esc(ready.headline)}</div>
    ${
      ready.blockers.length + ready.missing.length
        ? `<details class="card" data-part="missing" ${openParts.has('missing') ? 'open' : ''}><summary><div class="card-title">What's left (${ready.blockers.length + ready.missing.length})</div></summary>
          <ul class="findings">${ready.blockers.map((m) => `<li class="stop">${esc(m)}</li>`).join('')}${ready.missing.map((m) => `<li class="caution">${esc(m)}</li>`).join('')}</ul></details>`
        : ''
    }
    <h2>Pre-flight brief <button class="why" data-rules="OG-1">Why?</button></h2>
    ${firstSections.map((s) => sectionHtml(b, s)).join('')}
    ${land ? sectionHtml(b, land) : ''}
    ${riskHtml(b, ctx.risk)}
    ${acksHtml(b, ready)}
    <h2>Share and record</h2>
    <div class="row">
      <button class="btn" id="brief-share">Share or copy brief</button>
      <button class="btn" id="brief-dl">Download brief</button>
      <button class="btn" id="brief-kml">Export KML</button>
    </div>
    <div class="row"><button class="btn" id="brief-new">Start a new brief</button></div>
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
  root.querySelectorAll<HTMLElement>('[data-hz]').forEach((body) => {
    const e = hazardEntry(b, body.dataset.hz!);
    body.querySelectorAll<HTMLSelectElement>('[data-score]').forEach((el) =>
      el.addEventListener('change', () => {
        const k = el.dataset.score as 'severity' | 'likelihood' | 'resSeverity' | 'resLikelihood';
        (e as unknown as Record<string, number>)[k] = Number(el.value);
        // A new starting score resets the residual so it is rescored from there.
        if (k === 'severity') delete e.resSeverity;
        if (k === 'likelihood') delete e.resLikelihood;
        commit();
      }),
    );
    body.querySelector('[data-reset]')?.addEventListener('click', () => {
      delete e.severity;
      delete e.likelihood;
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
    body.querySelector<HTMLInputElement>('[data-reviewed]')?.addEventListener('change', (ev) => {
      e.reviewed = (ev.target as HTMLInputElement).checked;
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
    b.log.push({ at: now, text: `${name} (${role}) acknowledged. Risk ${LEVEL_LABEL[model.ctx.risk.overall]}; ${model.ctx.auth.path ? PATH_LABEL[model.ctx.auth.path] : 'no authorization path'}.` });
    if (b.log.length > 50) b.log.splice(0, b.log.length - 50);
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

