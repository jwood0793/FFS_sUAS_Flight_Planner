/**
 * "Help" text for tools, explaining each option and how to use it in the
 * field. Shown in the same dialog as the "Why?" rules. Static, works offline.
 */

export const ALTIMETER_HELP = `
<div class="rule help">
  <div class="ttl">Altimeter tool: how to use it</div>
  <p>Crewed pilots read their altitude in feet above sea level (MSL) from an altimeter set to the local setting. Your drone shows height above the takeoff point. This tool puts the two on the same page: MSL = ground elevation + your height above ground.</p>

  <div class="ttl">The options</div>
  <dl class="kv">
    <dt>Altimeter setting</dt>
    <dd>Filled in from the nearest airport report (METAR, within 30 NM) when the weather loads, with the station and time shown under it. You can type over it at any time: 30.02, 3002, A3002 (inches) or 1016, Q1016 (hectopascals) all work. A typed value stays when the weather refreshes. Once aerial supervision gives you their setting, type it in so you quote the same number.</dd>
    <dt>Use ___ METAR</dt>
    <dd>Appears after you type your own values. Tap it to go back to the airport's setting and temperature.</dd>
    <dt>Ground at</dt>
    <dd>Where the ground elevation comes from. <strong>Pick your LRZ pin</strong>: the app looks up the USGS elevation at that exact spot. "Flight area center" uses the middle of the drawn area. "Type it in" is for when you have no connection; use a topo map, a sectional or a GPS app that says MSL. Phone GPS height can be 30 to 50 ft off, and some apps show height above the GPS ellipsoid, about 90 ft low in Florida.</dd>
    <dt>Ground elevation (ft MSL)</dt>
    <dd>Only shown with "Type it in". The height of the ground where you take off, not the drone's altitude.</dd>
    <dt>Temperature and dew point</dt>
    <dd>Filled from the METAR; type over them with an on-site reading. They only feed density altitude (how hard the aircraft works), not the MSL figures. Dew point is optional.</dd>
    <dt>Results</dt>
    <dd>Max altitude in AGL and MSL for your planned height, density altitude against the aircraft's ceiling, and a warning if your setting differs from the airport's or the report is old.</dd>
    <dt>Convert MSL and AGL</dt>
    <dd>Type in either box and the other fills in. Use it when someone gives you an altitude in MSL (aerial supervision, a TFR, a MOA floor): the AGL box is the number to watch on the drone. Works off the ground elevation above, so pick the right "Ground at" first.</dd>
  </dl>

  <div class="ttl">Workflow with air resources</div>
  <ol>
    <li>Drop an LRZ pin where you launch and run the checks. The altimeter fills in.</li>
    <li>Here, set "Ground at" to that LRZ pin.</li>
    <li>On the Brief, enter your call sign. "Radio calls and altitude" then shows "at or below ___ ft MSL" (your max AGL plus the ground, rounded up to the next 100 ft) and a filled-in script.</li>
    <li>First call: ask for the altimeter. If theirs differs, type it in here. Your MSL number doesn't change (it comes from the ground elevation); you're just both on the same setting.</li>
    <li>Request your block: "Unmanned Romeo 41, altimeter 30.02, requesting 500 and below for UAS mission in Div A."</li>
    <li>If they give you an MSL limit, put it in the converter: the AGL box is your drone's number. Ground at 55 ft MSL: "500 and below" is about 445 ft on the drone. You are still held to your authorized height, such as 400 ft AGL.</li>
    <li>An altitude given in AGL (helicopters often think in AGL) reads straight off the drone display in flat terrain.</li>
  </ol>
  <p class="hint">The drone's height is measured from where it took off. If the ground under the area is higher or lower than the launch site, the drone's number and the true height above that ground differ by the difference. In most of Florida that is small.</p>
</div>`;
