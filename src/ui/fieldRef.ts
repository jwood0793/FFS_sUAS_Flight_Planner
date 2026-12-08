/**
 * Field reference cards for the Tools tab: lost link and mishap steps,
 * drone intrusion, where incident aircraft fly, and the Fire Traffic Area.
 * FFS policy steps come first; NWCG PMS 515 / 520 fill the gaps FFS
 * documents leave (docs/nwcg-interpretations.md). Static text, works offline.
 */

export interface RefCard {
  id: string;
  title: string;
  rules: string[];
  html: string;
}

export const FIELD_REFERENCE: RefCard[] = [
  {
    id: 'lostlink',
    title: 'Lost link, lost sight or fly-away',
    rules: ['PMS515-LostLink', 'CoW-29', 'POL-V3'],
    html: `
      <p><strong>Fly first:</strong> keep control, work out what is wrong, then act. Usually that means land as soon as you can. People come before the aircraft.</p>
      <ol>
        <li>Tell aerial supervision, aircraft in the area and ground crews.</li>
        <li>Clear the airspace and stop air operations nearby.</li>
        <li>Tell Dispatch and flight following.</li>
        <li>If it may reach an airport or busy airspace, call the ATC facility with the last position, altitude, heading and flight time left (CoW 29).</li>
        <li>Wait out the battery so you know it is on the ground.</li>
        <li>Resume air operations, then search for the aircraft.</li>
        <li>Report it (next card).</li>
      </ol>`,
  },
  {
    id: 'mishap',
    title: 'Mishap and accident reporting',
    rules: ['POL-V3'],
    html: `
      <ol>
        <li>Protect life and property. Use the FDACS first report of injury/accident procedure (form 1038).</li>
        <li>Report to the <strong>District Dispatch Center, State OIC and UAS Operations Manager</strong>. Give the aircraft type, agency UAS name and registration, what happened, where and when, injuries, help needed and damage.</li>
        <li>In controlled airspace, tell the controlling facility or flight following.</li>
        <li>Talk to the UAS Operations Manager before reporting to the FAA or NTSB.</li>
      </ol>
      <dl class="kv">
        <dt>NTSB, right away</dt><dd><a href="tel:+18443739922">844-373-9922</a> or <a href="tel:+12023146290">202-314-6290</a>. Serious injury or death, a true fly-away, fire in flight, in-flight collision, or more than $25,000 damage to other property.</dd>
        <dt>FAA, within 10 days</dt><dd>Serious injury, loss of consciousness, or more than $500 damage to other property (14 CFR 107.9).</dd>
        <dt>Interagency incidents</dt><dd>File a SAFECOM as well (safecom.gov), after the FFS reports.</dd>
      </dl>`,
  },
  {
    id: 'intrusion',
    title: 'Drone intrusion on an incident',
    rules: ['PMS515-Intrusion'],
    html: `
      <p>Another drone over or near the incident, inside a TFR or getting in the way of fire work. If you see something, say something.</p>
      <ol>
        <li>Land or hold your own aircraft if it is anywhere near you.</li>
        <li>Note its color, size, altitude, flight pattern, where it is and the time.</li>
        <li>Tell aerial supervision and Dispatch. Air operations may be suspended. Safety of flight comes before finding the operator.</li>
        <li>Dispatch reports it to the nearest ATC center and the FAA. Record it in the agency reporting system, and in SAFECOM on interagency incidents.</li>
      </ol>`,
  },
  {
    id: 'vertsep',
    title: 'Where incident aircraft fly',
    rules: ['PMS515-VertSep'],
    html: `
      <table class="data">
        <tr><th>Aircraft</th><th>Typical ft AGL</th></tr>
        <tr><td>Helicopters</td><td>0 to 500 (hard ceiling)</td></tr>
        <tr><td>Airtanker maneuvering, lead plane</td><td>150 to 1,000</td></tr>
        <tr><td>Paracargo</td><td>150 to 1,500</td></tr>
        <tr><td>Airtanker orbit</td><td>1,000 to 1,500</td></tr>
        <tr><td>ATGS helicopter</td><td>500 to 2,000</td></tr>
        <tr><td>ATGS fixed-wing</td><td>2,000 to 2,500</td></tr>
        <tr><td>UAS Type 4 / Type 3</td><td>1,200 and below / 2,500 and below</td></tr>
      </table>
      <p class="hint">Helicopters share the FFS drone's altitude band. Keep them apart by area or by taking turns, not by altitude (FFS policy also asks for 2 NM from helicopters on emergencies).</p>`,
  },
  {
    id: 'fta',
    title: 'Fire Traffic Area',
    rules: ['PMS515-FTA', 'PMS515-NoAircraft'],
    html: `
      <p>Every wildland fire has an FTA, whether or not aircraft are there yet. Rings are measured from the incident center.</p>
      <dl class="kv">
        <dt>12 NM</dt><dd>Initial contact: inbound aircraft call aerial supervision.</dd>
        <dt>7 NM</dt><dd>No-comm ring: don't cross it without contact. Hold outside, or on the ground.</dd>
      </dl>
      <p><strong>Communication, clearance, comply.</strong> Before launch, call aerial supervision (ATGS, ASM or HLCO) on air-to-ground with your call sign, location, mission and the altitude you want in MSL. Stay on the ground until cleared. With no aircraft on scene, check with Dispatch and the IC, then call in the blind. The map shows the rings on wildfire missions.</p>`,
  },
];

export function fieldReferenceHtml(esc: (s: string) => string): string {
  return FIELD_REFERENCE.map(
    (c) => `<details class="fold" data-ref="${c.id}">
      <summary><h2>${esc(c.title)} <button class="why" data-rules="${c.rules.join(',')}" aria-label="Rules behind ${esc(c.title)}">Why?</button></h2></summary>
      ${c.html}
    </details>`,
  ).join('');
}
