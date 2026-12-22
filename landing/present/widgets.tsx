'use client';

import { Kalam } from 'next/font/google';
import { useEffect, useState, type ReactNode } from 'react';
import ComparePlayer from '../ui/ComparePlayer';
import { useDashboardData } from '../ui/useDashboardData';
import { loadDemoMatrix, pick, type DemoMatrix } from '../lib/demo-runs';
import { formatHistoryMetric as format } from '../lib/evidence';
import checks from '../data/run-checks.json';
import curve from '../data/present-training-curve.json';
import decision from '../data/present-decision.json';
import persona from '../data/present-persona-response.json';

/**
 * Presentation widgets. Display only: recordings and metrics come from Python-written files
 * (published replays, evidence-dashboard.json, run-checks.json). Nothing here simulates,
 * scores or invents an outcome; bar widths are chart geometry.
 */

/* ── One decision, animated ─────────────────────────────────────────────── */
const STAGES = [
  ['Observe', 'core/perception.py → agents/prompts.py', 'Python writes the prompt: profile, position, cart, nearby shelves, turns left, allowed steps. The state is snapshotted so the reply is tied to what the shopper saw.'],
  ['Propose', 'core/rounds.py → provider', 'The model returns one action as strict JSON: step, product_id, reason. Up to N shoppers wait on the API at once; workers never touch state.'],
  ['Check', 'agents/schema.py', 'Is it valid JSON for the schema? Is the step in the allowed steps for this state? If not, it is recorded as an invalid reply.'],
  ['Assist', 'core/navigation.py', 'nav_support may replace the proposal (grab a reachable list item, head to checkout, avoid busy cells). Both versions are recorded.'],
  ['Apply', 'core/grid.py · core/shopping.py', 'Python applies the action or rejects it (not reachable, duplicate SKU). Only checkout turns a cart into a purchase.'],
  ['Record', 'core/run_log.py', 'The before/after state, prompt, raw reply, proposal, adjustment and outcome are flushed to the canonical log. If logging fails, the run stops.'],
  ['Replay', 'lib/replay.ts', 'React verifies hashes and redraws the recorded states. Seeking never applies an action.'],
] as const;

export function Pipeline() {
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setActive(a => (a + 1) % STAGES.length), 2200);
    return () => window.clearInterval(id);
  }, [auto]);
  const [title, file, text] = STAGES[active];
  return <div className="pz-pipeline">
    <ol className="pz-stages">{STAGES.map(([name], i) => <li key={name}>
      <button aria-pressed={i === active} className={i < active ? 'is-past' : ''} onClick={() => { setAuto(false); setActive(i); }}>
        <small>0{i + 1}</small>{name}{i === 3 && <em>may override</em>}
      </button></li>)}</ol>
    <div className="pz-track" aria-hidden="true"><span style={{ left: `${(active + 0.5) / STAGES.length * 100}%` }}/></div>
    <article className="pz-stage-detail" key={active}><p className="pz-file">{file}</p><h3>{title}</h3><p>{text}</p></article>
    <p className="pz-hint">{auto ? 'Auto-playing · click a step to stop' : <button onClick={() => setAuto(true)}>Resume auto-play</button>}</p>
  </div>;
}

/* ── Live replay of recorded runs ───────────────────────────────────────── */
export function LiveReplay({ initial = 'gpt-6.1-terra' }: { initial?: string }) {
  const [matrix, setMatrix] = useState<DemoMatrix | null>(null);
  const [error, setError] = useState('');
  const [model, setModel] = useState(initial);
  useEffect(() => { loadDemoMatrix().then(setMatrix).catch(cause => setError(cause.message)); }, []);
  if (error) return <div className="replay-empty" role="alert"><h3>Recordings unavailable</h3><p>{error}</p></div>;
  if (!matrix) return <div className="replay-empty" role="status"><h3>Verifying the recordings…</h3></div>;
  const current = matrix.models.find(m => m.id === model) ?? matrix.models[0];
  return <div className="pz-live">
    <div className="pz-segmented" role="group" aria-label="Model">{matrix.models.map(m => <button key={m.id} aria-pressed={m.id === current.id} onClick={() => setModel(m.id)}>{m.short}</button>)}</div>
    <ComparePlayer key={current.id} cells={current.cells.map(c => pick(c, 0))}/>
  </div>;
}

/* ── Results bars from the Python dashboard ─────────────────────────────── */
const RESULT_METRICS = ['impulse_units_per_trip', 'purchased_unit_fulfillment', 'checkout_completion', 'provider_reported_cost_per_checkout_usd', 'requests_per_trip'] as const;
const SHORT: Record<string, string> = { 'gpt-6-luna': 'Luna', 'gpt-6.1-terra': 'Terra', 'qwen2.5-7b-instruct': 'Qwen 7B base', 'qwen2.5-7b-impulse-v3-cuda': 'Qwen 7B tuned' };

/** One compact table: a row per model, a column pair (A / B) per measure. Every value is read from
 *  the Python-written evidence dashboard and formatted by the shared formatter; nothing is computed here. */
export function ResultsTable() {
  const { data, error } = useDashboardData();
  if (error) return <div className="replay-empty" role="alert"><h3>Results unavailable</h3><p>{error}</p></div>;
  if (!data) return <div className="replay-empty" role="status"><h3>Loading results…</h3></div>;
  const view = data.views.find(v => v.id === data.default_view)!;
  const measures = RESULT_METRICS.map(id => data.measures.find(m => m.id === id)!);
  return <div className="pz-results">
    <table className="pz-table pz-results-table" aria-label="Results by model, layout and measure">
      <thead>
        <tr><th rowSpan={2}>Model</th>{measures.map(m => <th key={m.id} colSpan={data.layouts.length} className="pz-grp">{m.label}</th>)}</tr>
        <tr>{measures.map(m => data.layouts.map((l, i) => <th key={`${m.id}-${l.id}`} className={`pz-ab${i === 0 ? ' pz-grp-start' : ''}`}>{i ? 'B' : 'A'}</th>))}</tr>
      </thead>
      <tbody>
        {view.models.map(model => <tr key={model.id}>
          <th scope="row">{SHORT[model.id] ?? model.label}</th>
          {measures.map(m => data.layouts.map((l, i) => {
            const v = model.cells[l.id]?.metrics[m.id] ?? null;
            const free = m.id.includes('cost') && model.provider === 'local_mps';
            // Heat shade = this value relative to the largest in its column group (display geometry only; neutral, not a ranking).
            const top = Math.max(1e-9, ...view.models.flatMap(x => data.layouts.map(y => x.cells[y.id]?.metrics[m.id] ?? 0)));
            const heat = v === null || free ? 0 : Math.round(v / top * 100);
            const tone = m.id === 'impulse_units_per_trip' ? 'var(--color-impulse)' : 'var(--color-accent)';
            return <td key={`${m.id}-${l.id}`} className={i === 0 ? 'pz-grp-start' : undefined}
              style={{ background: `color-mix(in srgb, ${tone} ${Math.round(heat * 0.42)}%, transparent)` }}>{free ? 'no API fee' : format(v, m.unit)}</td>;
          }))}
        </tr>)}
      </tbody>
    </table>
    <p className="pz-caption">Qwen base is the earlier Nov 3 run. A = costco_back_anchor, B = neighborhood_express. Shade = size within each measure.</p>
  </div>;
}

/** Two grouped-bar panels for the same dashboard data: A vs B per model. Bar length is display geometry only. */
function MetricBars({ metricId, title, skipLocal = false }: { metricId: (typeof RESULT_METRICS)[number]; title: string; skipLocal?: boolean }) {
  const { data } = useDashboardData();
  if (!data) return null;
  const view = data.views.find(v => v.id === data.default_view)!;
  const m = data.measures.find(x => x.id === metricId)!;
  const models = view.models.filter(x => !(skipLocal && x.provider === 'local_mps'));
  const top = Math.max(1e-9, ...models.flatMap(x => data.layouts.map(l => x.cells[l.id]?.metrics[metricId] ?? 0)));
  return <figure className="pz-mbars" aria-label={title}>
    <figcaption>{title}</figcaption>
    {models.map(model => <div className="pz-mbars-row" key={model.id}>
      <span>{SHORT[model.id] ?? model.label}</span>
      <div>{data.layouts.map((l, i) => { const v = model.cells[l.id]?.metrics[metricId] ?? 0;
        return <div className={`pz-mbar ${i ? 'is-b' : ''}`} key={l.id}><i style={{ width: `${Math.max(1, v / top * 100)}%` }}/><b>{format(v, m.unit)}</b></div>; })}</div>
    </div>)}
  </figure>;
}

export function ResultsCharts({ children }: { children?: ReactNode }) {
  return <div className="pz-mbars-wrap">
    <p className="pz-legend"><em><span className="is-pass"/>Layout A</em><em><span className="is-fail" style={{ background: 'var(--color-impulse)' }}/>Layout B</em></p>
    <div className="pz-two">
      <div><MetricBars metricId="impulse_units_per_trip" title="Impulse buys per trip"/>{Array.isArray(children) ? children[0] : null}</div>
      <div><MetricBars metricId="provider_reported_cost_per_checkout_usd" title="OpenRouter cost per checkout" skipLocal/>{Array.isArray(children) ? children[1] : null}</div>
    </div>
  </div>;
}

/* ── LoRA explainer ─────────────────────────────────────────────────────── */
// Qwen2.5 7B: 28 layers; hidden 3,584; K/V width 512; MLP 18,944. Per-layer adapter size is
// Params = r × Σ(d + k) over the seven projections (90,112) × 28 layers; adapter file is fp32 (4 bytes/param).
// Teaching arithmetic on the real architecture, not evidence. Only r = 16 was trained.
const RANKS = [4, 8, 16, 32, 64, 128] as const;
const PER_RANK = 90_112 * 28, BASE_PARAMS = 7.6e9, TRAINED_RANK = 16;
const millions = (n: number) => `${(n / 1e6).toFixed(1)}M`;

export function LoraLab() {
  const [index, setIndex] = useState(2);
  const rank = RANKS[index], params = rank * PER_RANK, share = params / BASE_PARAMS * 100, trained = rank === TRAINED_RANK;
  return <div className="pz-lora">
    <div className="pz-matrix">
      <div className="pz-w"><span>W</span><small>3,584 × 3,584<br/>frozen · 4-bit NF4</small></div>
      <span className="pz-plus">+</span>
      <div className="pz-ba">
        <div className="pz-b" style={{ width: `${Math.min(96, 18 + rank * 0.8)}px` }}><span>B</span><small>3,584<br/>× {rank}</small></div>
        <span className="pz-times">×</span>
        <div className="pz-a" style={{ height: `${Math.min(96, 18 + rank * 0.8)}px` }}><span>A</span><small>{rank} × 3,584</small></div>
      </div>
      <span className="pz-plus">=</span>
      <div className="pz-w is-out"><span>W + BA</span><small>same shape,<br/>only B and A train</small></div>
    </div>
    <label className="pz-slider">Rank r <b>{rank}</b>
      <input type="range" min={0} max={RANKS.length - 1} value={index} onChange={e => setIndex(Number(e.target.value))}/>
      <em className={trained ? 'is-trained' : ''}>{trained ? '← the one I trained' : 'arithmetic, not trained'}</em></label>
    <div className="pz-bars" role="img" aria-label={`At rank ${rank}, ${millions(params)} of 7.6 billion parameters train (${share.toFixed(2)} percent).`}>
      <div className="pz-bar-row"><span>Frozen base</span><div className="pz-bar-track"><i className="is-base" style={{ width: '100%' }}/></div><b>7.6B</b></div>
      <div className="pz-bar-row"><span>Trained adapter</span><div className="pz-bar-track"><i className="is-lora" style={{ width: `${Math.max(share, 0.4)}%` }}/></div><b>{millions(params)}</b></div>
    </div>
    <dl className="pz-facts">
      <div><dt>Share that trains</dt><dd>{share.toFixed(2)}%<small>of 7.6B · 7 projections × 28 layers</small></dd></div>
      <div><dt>Adapter file</dt><dd>{(params * 4 / 1e6).toFixed(0)} MB<small>fp32 · r = 16 is the 161.5 MB I shipped</small></dd></div>
      <div><dt>Base weights in memory</dt><dd>≈15 GB → ≈4–5 GB<small>bf16 → 4-bit NF4 (the “Q” in QLoRA)</small></dd></div>
    </dl>
  </div>;
}

/* ── Before / after bars (quoted numbers) ───────────────────────────────── */
export function BeforeAfter({ rows, max = 1 }: { rows: [label: string, before: number, after: number, note?: string][]; max?: number }) {
  const pct = (v: number) => `${(v * 100).toFixed(v * 100 % 1 ? 1 : 0)}%`;
  return <div className="pz-ba-chart">{rows.map(([label, before, after, note]) => <div key={label} className="pz-ba-row">
    <span>{label}{note && <small>{note}</small>}</span>
    <div className="pz-ba-track"><i className="is-before" style={{ width: `${before / max * 100}%` }}/><b>{pct(before)}</b></div>
    <div className="pz-ba-track"><i className="is-after" style={{ width: `${after / max * 100}%` }}/><b>{pct(after)}</b></div>
  </div>)}<p className="pz-legend"><em><span className="is-before"/>before (untuned)</em><em><span className="is-after"/>after (tuned)</em></p></div>;
}

/* ── Run checks from guardrails.py ──────────────────────────────────────── */
type CheckRow = { model_id: string; layout_id: string; shoppers_pass: number; shoppers_review: number; shoppers_fail: number; shoppers_total: number; verdict: string };
export function RunCheckBars() {
  const rows = checks.runs as CheckRow[];
  return <div className="pz-checks">{rows.map(r => <div className="pz-check-row" key={`${r.model_id}-${r.layout_id}`}>
    <span>{SHORT[r.model_id] ?? r.model_id} · {r.layout_id === 'costco_back_anchor' ? 'A' : 'B'}</span>
    <div className="pz-stack" aria-label={`${r.shoppers_pass} pass, ${r.shoppers_review} review, ${r.shoppers_fail} fail`}>
      {(['pass', 'review', 'fail'] as const).map(k => { const n = r[`shoppers_${k}`]; return n ? <i key={k} className={`is-${k}`} style={{ flexGrow: n }}>{n}</i> : null; })}
    </div>
    <b className={`pz-verdict is-${r.verdict}`}>{r.verdict}</b>
  </div>)}<p className="pz-legend"><em><span className="is-pass"/>pass</em><em><span className="is-review"/>review</em><em><span className="is-fail"/>fail</em><em>shoppers per run · run-checks.json</em></p></div>;
}

/* ── Agent architecture: a hand-drawn (Excalidraw-style) system diagram ─── */
const sketchFont = Kalam({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-sketch' });
type Ink = 'src' | 'build' | 'agent' | 'core' | 'out';
const INKS: Ink[] = ['src', 'build', 'agent', 'core', 'out'];

/** Draws a shape twice with two roughness filters, like Excalidraw's double pencil stroke. */
function Sk({ k, fill = 'hatch', children }: { k: Ink; fill?: 'hatch' | 'solid' | 'none'; children: ReactNode }) {
  return <g className={`sd-sk ink-${k} fill-${fill}`} style={{ ['--hatch' as string]: `url(#pz-h-${k})` }}>
    <g className="sd-a" filter="url(#pz-rough)">{children}</g>
    <g className="sd-b" filter="url(#pz-rough-2)" transform="translate(1.6 1.2)">{children}</g>
  </g>;
}
const cyl = (x: number, y: number, w: number, h: number, r = 12) =>
  `M${x},${y + r} A${w / 2},${r} 0 0 1 ${x + w},${y + r} V${y + h - r} A${w / 2},${r} 0 0 1 ${x},${y + h - r} Z M${x},${y + r} A${w / 2},${r} 0 0 0 ${x + w},${y + r}`;
const doc = (x: number, y: number, w: number, h: number) =>
  `M${x},${y} H${x + w - 18} L${x + w},${y + 18} V${y + h} H${x} Z M${x + w - 18},${y} V${y + 18} H${x + w}`;
const Ar = ({ d, core = false, dash = false }: { d: string; core?: boolean; dash?: boolean }) =>
  <path d={d} filter="url(#pz-rough)" className={`sd-arrow${core ? ' is-core' : ''}${dash ? ' is-dash' : ''}`}/>;
const Tx = ({ x, y, c = 's', a = 'middle', children }: { x: number; y: number; c?: string; a?: 'start' | 'middle' | 'end'; children: ReactNode }) =>
  <text x={x} y={y} className={`sd-${c}`} textAnchor={a}>{children}</text>;
const In = ({ n, children }: { n: number; children: ReactNode }) => <g className="sd-in" style={{ animationDelay: `${n * 0.12}s` }}>{children}</g>;

export function AgentFlow() {
  return <figure className={`pz-sysd ${sketchFont.variable}`}>
    <svg viewBox="0 0 1410 532" role="img" aria-label="Agent architecture. Four data files feed a persona builder and a store builder. Every turn, per shopper: Python builds an observation, the LLM agent (served by OpenRouter or local MPS) proposes one JSON action, and the Python core checks it, lets nav_support fix bad moves, applies it, and loops the new state back. Every decision is written to a JSONL run log that feeds metrics, guardrails and the replay.">
      <defs>
        <filter id="pz-rough" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1520" height="640"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="3.2"/></filter>
        <filter id="pz-rough-2" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1520" height="640"><feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="11"/><feDisplacementMap in="SourceGraphic" scale="2.6"/></filter>
        {INKS.map(k => <pattern key={k} id={`pz-h-${k}`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <rect width="9" height="9" className="sd-hb"/><line x1="0" y1="0" x2="0" y2="9" className={`sd-hl ink-${k}`}/>
        </pattern>)}
        <marker id="pz-ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1,1 L9,5 L1,9" className="sd-ah"/></marker>
        <marker id="pz-ah-core" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1,1 L9,5 L1,9" className="sd-ah is-core"/></marker>
      </defs>

      {/* Column headers */}
      <Tx x={20} y={26} c="h" a="start">Data sources (frozen)</Tx>
      <Tx x={320} y={26} c="h" a="start">Built once per run</Tx>
      <Tx x={1130} y={26} c="h" a="start">Outputs</Tx>

      {/* 1 · Data sources */}
      <In n={0}>
        {[['customer_profiles_50.csv', '50 personas × 41 fields', 50], ['shopping_lists_50.csv', '497 rows · priority, qty, max $', 170], ['products.csv', '303 items · price, diet, allergy', 290]].map(([t, s, y]) => <g key={t as string}>
          <Sk k="src"><path d={cyl(20, y as number, 230, 95)}/></Sk>
          <Tx x={135} y={(y as number) + 52} c="f">{t}</Tx><Tx x={135} y={(y as number) + 75}>{s}</Tx>
        </g>)}
        <Sk k="src"><path d={doc(20, 410, 230, 95)}/></Sk>
        <Tx x={135} y={450} c="f">two_layouts_15_v2.json</Tx><Tx x={135} y={474}>layouts A / B · cohort</Tx>
      </In>

      {/* 2 · Builders */}
      <In n={2}>
        <Ar d="M250,97 C285,97 290,120 318,125"/><Ar d="M250,217 C290,217 290,180 318,175"/>
        <Ar d="M250,337 C285,337 290,345 318,350"/><Ar d="M250,457 C290,457 290,420 318,415"/>
        <Sk k="build"><rect x={320} y={60} width={220} height={170} rx={10}/></Sk>
        <Sk k="build" fill="none"><circle cx={430} cy={88} r={12}/><path d="M408,126 C408,104 452,104 452,126 Z"/></Sk>
        <Tx x={430} y={152} c="t">Persona builder</Tx><Tx x={430} y={175}>profile + list → persona text</Tx>
        <Tx x={430} y={199} c="e ink-build">Isabella · 38 · impulsive 0.45</Tx><Tx x={430} y={219} c="e ink-build">$113 budget</Tx>
        <Sk k="build"><rect x={320} y={290} width={220} height={180} rx={10}/></Sk>
        <Sk k="build" fill="solid"><rect x={385} y={306} width={90} height={42}/><path d="M403,306 V348 M421,306 V348 M439,306 V348 M457,306 V348 M385,320 H475 M385,334 H475"/></Sk>
        <rect x={404} y={307} width={16} height={12} className="sd-cell"/><rect x={458} y={335} width={16} height={12} className="sd-cell"/>
        <Tx x={430} y={377} c="t">Store builder</Tx><Tx x={430} y={400}>22 × 14 grid · 303 products</Tx>
        <Tx x={430} y={424} c="e ink-build">A: staples at the back</Tx><Tx x={430} y={445} c="e ink-build">B: essentials at the front</Tx>
      </In>

      {/* Model providers */}
      <In n={4}>
        <Sk k="agent" fill="none"><path d="M835,72 a16,16 0 0 1 4,-30 a22,22 0 0 1 38,-14 a20,20 0 0 1 34,6 a16,16 0 0 1 12,38 Z"/></Sk>
        <Tx x={879} y={60} c="f">OpenRouter</Tx>
        <Sk k="agent" fill="none"><rect x={950} y={22} width={130} height={54} rx={8}/></Sk>
        <Tx x={1015} y={45} c="f">local MPS</Tx><Tx x={1015} y={66}>Qwen 7B + LoRA</Tx>
        <Ar d="M880,74 C890,110 925,125 935,153" dash/><Ar d="M1015,78 C1012,110 1000,130 995,153" dash/>
      </In>

      {/* 3 · The per-turn loop */}
      <In n={5}>
        <Sk k="core" fill="none"><rect x={595} y={110} width={475} height={410} rx={16} className="sd-frame"/></Sk>
        <Tx x={615} y={140} c="h ink-core" a="start">Every turn, per shopper</Tx><Tx x={1052} y={510} c="l" a="end">≤ 120 actions per shopper</Tx>
        <Ar d="M540,140 C585,140 600,200 638,200"/><Tx x={546} y={128} c="l" a="start">persona</Tx>
        <Ar d="M540,380 C585,380 600,350 638,350"/><Tx x={546} y={400} c="l" a="start">store</Tx>
      </In>
      <In n={6}>
        <Sk k="core" fill="solid"><rect x={640} y={160} width={165} height={95} rx={8}/></Sk>
        <Tx x={722} y={194} c="t">Observation</Tx><Tx x={722} y={217}>persona + state</Tx><Tx x={722} y={238}>+ legal steps · ≈8k tok</Tx>
        <Ar d="M805,207 L872,207"/><Tx x={838} y={197} c="l">prompt</Tx>
      </In>
      <In n={7}>
        <Sk k="agent"><polygon points="875,207 898,157 1022,157 1045,207 1022,257 898,257"/></Sk>
        <Tx x={960} y={202} c="t">LLM agent</Tx><Tx x={960} y={226}>proposes one action</Tx>
      </In>
      <In n={8}>
        <Ar d="M960,257 L960,307" core/><Tx x={950} y={290} c="l" a="end">{'{step, product_id, reason}'}</Tx>
        <Sk k="core"><rect x={640} y={310} width={410} height={180} rx={10}/></Sk>
        <Tx x={658} y={340} c="t" a="start">Python core</Tx><Tx x={782} y={340} c="s" a="start">· the only authority</Tx>
        <Sk k="core" fill="solid"><polygon points="670,410 715,372 760,410 715,448"/></Sk><Tx x={715} y={415} c="f">valid?</Tx>
        <Ar d="M760,410 L793,410" core/><Tx x={776} y={400} c="l">yes</Tx>
        <Sk k="core" fill="solid"><rect x={795} y={380} width={120} height={60} rx={6}/></Sk><Tx x={855} y={406} c="f">nav_support</Tx><Tx x={855} y={427}>fixes bad moves</Tx>
        <Ar d="M915,410 L943,410" core/>
        <Sk k="core" fill="solid"><rect x={945} y={380} width={90} height={60} rx={6}/></Sk><Tx x={990} y={406} c="f">apply</Tx><Tx x={990} y={427}>grid + cart</Tx>
        <Ar d="M715,448 L715,464" core/><Tx x={725} y={480} c="l" a="start">no → rejected, still recorded</Tx>
      </In>
      <In n={9}>
        <Ar d="M640,472 C600,472 600,235 638,235" core/>
        <text x={630} y={285} transform="rotate(-90 630 285)" className="sd-l ink-core" textAnchor="middle">new state</text>
      </In>

      {/* 4 · Outputs */}
      <In n={10}>
        <Ar d="M1050,340 C1090,340 1090,120 1128,120"/>
        <Sk k="out"><path d={cyl(1130, 50, 250, 130)}/></Sk>
        <Tx x={1255} y={98} c="t">Run log · JSONL</Tx><Tx x={1255} y={121}>prompt · reply · proposal ·</Tx><Tx x={1255} y={141}>adjustment · outcome</Tx>
        <Tx x={1255} y={164} c="e ink-out">SHA-256 per record</Tx>
      </In>
      <In n={11}>
        <Ar d="M1255,182 L1255,236"/>
        <Sk k="out"><rect x={1130} y={240} width={250} height={120} rx={10}/></Sk>
        <Sk k="out" fill="solid"><rect x={1330} y={268} width={9} height={18}/><rect x={1343} y={258} width={9} height={28}/><rect x={1356} y={250} width={9} height={36}/></Sk>
        <Tx x={1148} y={280} c="t" a="start">Metrics +</Tx><Tx x={1148} y={302} c="t" a="start">guardrails</Tx>
        <Tx x={1148} y={326} a="start">completion · fulfilment · impulse</Tx><Tx x={1148} y={346} a="start">cost · audit (read-only)</Tx>
      </In>
      <In n={12}>
        <Ar d="M1380,120 C1406,120 1406,462 1382,462"/>
        <Sk k="out"><rect x={1130} y={400} width={250} height={120} rx={8}/><path d="M1130,424 H1380"/></Sk>
        <Sk k="out" fill="none"><circle cx={1146} cy={412} r={4}/><circle cx={1159} cy={412} r={4}/><circle cx={1172} cy={412} r={4}/></Sk>
        <Tx x={1255} y={458} c="t">Replay + dashboard</Tx><Tx x={1255} y={482}>React draws recorded</Tx><Tx x={1255} y={502}>states only</Tx>
      </In>
    </svg>
  </figure>;
}

/* ── Tool-call mechanism: how one model reply becomes (or fails to become) an action ── */
export function ToolCallFlow() {
  return <figure className={`pz-sysd ${sketchFont.variable}`}>
    <svg viewBox="0 0 1410 520" role="img" aria-label="Tool-call mechanism. Python offers the legal steps in the prompt, the model replies with one JSON call (step, product_id, reason), Python parses and validates it, nav_support may adjust it, Python executes it on the grid, and the result is logged and fed back as the next observation. An invalid reply or a rejected action is still recorded.">
      <defs>
        <filter id="pz-rough" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1520" height="640"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="3.2"/></filter>
        <filter id="pz-rough-2" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1520" height="640"><feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="11"/><feDisplacementMap in="SourceGraphic" scale="2.6"/></filter>
        {INKS.map(k => <pattern key={k} id={`pz-h-${k}`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <rect width="9" height="9" className="sd-hb"/><line x1="0" y1="0" x2="0" y2="9" className={`sd-hl ink-${k}`}/>
        </pattern>)}
      </defs>

      {/* Column headers */}
      {[[125, '1 · Tools offered'], [340, '2 · Call'], [560, '3 · Reply'], [780, '4 · Validate'], [960, '5 · Assist'], [1135, '6 · Execute'], [1315, '7 · Record']].map(([x, t]) =>
        <Tx key={t as string} x={x as number} y={84} c="h">{t}</Tx>)}

      <In n={0}>
        <Sk k="core" fill="solid"><rect x={20} y={110} width={210} height={150} rx={8}/></Sk>
        <Tx x={125} y={138} c="t">Observation</Tx>
        <Tx x={125} y={162}>state + allowed_steps:</Tx>
        <Tx x={125} y={184} c="f">move_left/right/up/down</Tx>
        <Tx x={125} y={206} c="f">grab · remove · checkout</Tx>
        <Tx x={125} y={238} c="e ink-core">{'the "tools" are Python\'s'}</Tx>
      </In>
      <In n={1}>
        <Ar d="M230,185 L276,185" core/>
        <Sk k="agent"><polygon points="280,185 302,140 378,140 400,185 378,230 302,230"/></Sk>
        <Tx x={340} y={182} c="t">LLM</Tx><Tx x={340} y={205}>picks one</Tx>
      </In>
      <In n={2}>
        <Ar d="M400,185 L446,185"/>
        <Sk k="agent"><path d={doc(450, 110, 220, 150)}/></Sk>
        <Tx x={560} y={146} c="f">{'{'}</Tx>
        <Tx x={560} y={170} c="f">{'"step": "grab",'}</Tx>
        <Tx x={560} y={194} c="f">{'"product_id": "p_031",'}</Tx>
        <Tx x={560} y={218} c="f">{'"reason": "on my list"'}</Tx>
        <Tx x={560} y={242} c="f">{'}'}</Tx>
      </In>
      <In n={3}>
        <Ar d="M670,185 L706,185" core/>
        <Sk k="core" fill="solid"><polygon points="780,120 850,185 780,250 710,185"/></Sk>
        <Tx x={780} y={180} c="f">valid?</Tx><Tx x={780} y={202} c="l">JSON · keys</Tx>
        <Ar d="M850,185 L886,185" core/><Tx x={868} y={173} c="l">yes</Tx>
        <Ar d="M780,250 L780,316" core dash/>
        <Sk k="out" fill="solid"><rect x={680} y={320} width={200} height={70} rx={8}/></Sk>
        <Tx x={780} y={348} c="f">invalid_decision</Tx><Tx x={780} y={372}>wrong step · item out of reach</Tx>
      </In>
      <In n={4}>
        <Sk k="build"><rect x={890} y={150} width={140} height={70} rx={8}/></Sk>
        <Tx x={960} y={180} c="f">nav_support</Tx><Tx x={960} y={202}>may swap action</Tx>
        <Tx x={960} y={248} c="e ink-build">original + adjusted</Tx><Tx x={960} y={268} c="e ink-build">both recorded</Tx>
        <Ar d="M1030,185 L1066,185" core/>
      </In>
      <In n={5}>
        <Sk k="core" fill="solid"><rect x={1070} y={150} width={130} height={70} rx={8}/></Sk>
        <Tx x={1135} y={180} c="f">perform()</Tx><Tx x={1135} y={202}>grid + cart</Tx>
        <Ar d="M1135,220 L1135,316" core dash/>
        <Sk k="out" fill="solid"><rect x={1040} y={320} width={190} height={70} rx={8}/></Sk>
        <Tx x={1135} y={348} c="f">grid_rejected</Tx><Tx x={1135} y={372}>duplicate SKU · blocked</Tx>
        <Ar d="M1200,185 L1246,185" core/>
      </In>
      <In n={6}>
        <Sk k="out"><path d={cyl(1250, 130, 130, 110)}/></Sk>
        <Tx x={1315} y={186} c="t">Run log</Tx><Tx x={1315} y={210}>every outcome</Tx>
      </In>
      <In n={7}>
        <Ar d="M1315,242 C1315,540 125,540 125,264" core/>
        <Tx x={720} y={490} c="l">outcome → next observation (≤ 120 turns per shopper)</Tx>
        <Tx x={957} y={306} c="e ink-out">a failed call is still logged</Tx>
      </In>
    </svg>
  </figure>;
}


/* ── Fine-tuning flow: where the training data came from, how the adapter was trained, one real row ── */
export function FinetuneFlow() {
  return <figure className={`pz-sysd ${sketchFont.variable}`}>
    <svg viewBox="0 0 1410 530" role="img" aria-label="Fine-tuning flow. 210 rule-teacher trips over 35 non-benchmark shoppers are run through the real core; only actions the core applied unchanged become training rows, 745 of 1,753. QLoRA trains small adapters on a frozen 4-bit Qwen2.5 7B and produces a 161.5 MB adapter. Below, one training row: the shopper's prompt as input and the teacher's JSON reply as the target.">
      <defs>
        <filter id="pz-rough" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1520" height="640"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="3.2"/></filter>
        <filter id="pz-rough-2" filterUnits="userSpaceOnUse" x="-50" y="-50" width="1520" height="640"><feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="11"/><feDisplacementMap in="SourceGraphic" scale="2.6"/></filter>
        {INKS.map(k => <pattern key={k} id={`pz-h-${k}`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <rect width="9" height="9" className="sd-hb"/><line x1="0" y1="0" x2="0" y2="9" className={`sd-hl ink-${k}`}/>
        </pattern>)}
        <marker id="pz-ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1,1 L9,5 L1,9" className="sd-ah"/></marker>
        <marker id="pz-ah-core" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1,1 L9,5 L1,9" className="sd-ah is-core"/></marker>
      </defs>

      {[[115, '1 · Shoppers'], [345, '2 · Teacher'], [560, '3 · Core check'], [770, '4 · Training rows'], [1035, '5 · Train (QLoRA)'], [1300, '6 · Output']].map(([x, t]) =>
        <Tx key={t as string} x={x as number} y={26} c="h">{t}</Tx>)}

      <In n={0}>
        <Sk k="src"><path d={cyl(20, 50, 190, 140)}/></Sk>
        <Tx x={115} y={105} c="t">Shoppers</Tx><Tx x={115} y={128}>35 not in the benchmark</Tx><Tx x={115} y={149}>× 3 styles × 2 layouts</Tx>
        <Tx x={115} y={174} c="e ink-src">210 trips</Tx>
      </In>
      <In n={1}>
        <Ar d="M210,120 L246,120"/>
        <Sk k="build"><rect x={250} y={50} width={190} height={140} rx={10}/></Sk>
        <Tx x={345} y={96} c="t">Rule teacher</Tx><Tx x={345} y={120}>impulse tier picks</Tx><Tx x={345} y={141}>the next action</Tx>
        <Tx x={345} y={171} c="e ink-build">no model, no cost</Tx>
      </In>
      <In n={2}>
        <Ar d="M440,120 L476,120" core/>
        <Sk k="core" fill="solid"><polygon points="480,120 560,56 640,120 560,184"/></Sk>
        <Tx x={560} y={115} c="f">applied</Tx><Tx x={560} y={136} c="f">unchanged?</Tx>
        <Ar d="M640,120 L676,120" core/><Tx x={658} y={108} c="l">yes</Tx>
        <Ar d="M560,184 L560,226" core dash/><Tx x={572} y={222} c="l" a="start">no → dropped</Tx>
      </In>
      <In n={3}>
        <Sk k="out"><path d={cyl(680, 50, 180, 140)}/></Sk>
        <Tx x={770} y={105} c="t">745 rows</Tx><Tx x={770} y={128}>of 1,753 labels</Tx><Tx x={770} y={149}>split by shopper</Tx>
        <Tx x={770} y={174} c="e ink-out">train / val / test</Tx>
      </In>
      <In n={4}>
        <Ar d="M860,120 L896,120"/>
        <Sk k="agent" fill="none"><rect x={900} y={50} width={270} height={140} rx={10}/></Sk>
        <Sk k="agent"><rect x={915} y={66} width={115} height={108} rx={6}/></Sk>
        <Tx x={972} y={108} c="f">Qwen2.5 7B</Tx><Tx x={972} y={130}>frozen</Tx><Tx x={972} y={151}>4-bit NF4</Tx>
        <Tx x={1045} y={125} c="t">+</Tx>
        <Sk k="build" fill="solid"><rect x={1062} y={80} width={96} height={38} rx={5}/><rect x={1062} y={124} width={96} height={38} rx={5}/></Sk>
        <Tx x={1110} y={105} c="f">A</Tx><Tx x={1110} y={149} c="f">B</Tx>
        <Tx x={1110} y={182} c="e ink-build">trained</Tx>
        <Tx x={1035} y={214} c="l">A100 · 374 steps · about 1 h · rank 16</Tx>
      </In>
      <In n={5}>
        <Ar d="M1170,120 L1206,120" core/>
        <Sk k="core"><path d={doc(1210, 50, 180, 140)}/></Sk>
        <Tx x={1300} y={105} c="t">LoRA adapter</Tx><Tx x={1300} y={128}>161.5 MB</Tx><Tx x={1300} y={149}>40.4M parameters</Tx>
        <Tx x={1300} y={174} c="e ink-core">0.53% of the model</Tx>
      </In>

      <In n={7}>
        <Tx x={20} y={262} c="h" a="start">One training row</Tx>
        <Sk k="core" fill="solid"><rect x={20} y={280} width={800} height={200} rx={10}/></Sk>
        <Tx x={40} y={310} c="t" a="start">Input · what the shopper sees</Tx>
        <Tx x={40} y={340} a="start">Arjun Johnson · impulsive style (0.61) · budget $106.31</Tx>
        <Tx x={40} y={364} a="start">Needs: Chicken Broth, Black Forest Ham, Body Wash, Half & Half, … 13 items</Tx>
        <Tx x={40} y={388} a="start">Turn 6 of 120 · cart so far · allowed: move_up, move_down, grab, remove</Tx>
        <Tx x={40} y={420} a="start" c="e ink-core">Reply with exactly one JSON object: step, product_id, reason.</Tx>
        <Tx x={40} y={456} c="l" a="start">Layout A · decision 6 · label impulse_grab · about 11.5k tokens</Tx>
      </In>
      <In n={8}>
        <Ar d="M820,380 L896,380" core/><Tx x={858} y={366} c="l">teacher</Tx><Tx x={858} y={402} c="l">answers</Tx>
        <Sk k="agent" fill="solid"><rect x={900} y={280} width={490} height={200} rx={10}/></Sk>
        <Tx x={920} y={310} c="t" a="start">Target · the reply it learns</Tx>
        <Tx x={920} y={342} c="f" a="start">{'{"step": "grab", "product_id": "P0079",'}</Tx>
        <Tx x={920} y={366} c="f" a="start">{' "reason": "Unplanned pick: Corn Tortillas'}</Tx>
        <Tx x={920} y={390} c="f" a="start">{'  for $2.79 fits my budget; then back'}</Tx>
        <Tx x={920} y={414} c="f" a="start">{'  to Chicken Broth."}'}</Tx>
        <Tx x={920} y={456} c="l" a="start">loss counted on the reply only (about 35 tokens)</Tx>
      </In>
    </svg>
  </figure>;
}

/* ── Screenshot of the real app, in a browser frame ─────────────────────── */
export function Shot({ src, alt, caption, url = 'localhost:3000/replays' }: { src: string; alt: string; caption?: string; url?: string }) {
  return <figure className="pz-shot">
    <div className="pz-shot-bar" aria-hidden="true"><i/><i/><i/><span>{url}</span></div>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={src} alt={alt} loading="eager"/>
    {caption && <figcaption>{caption}</figcaption>}
  </figure>;
}

/* ── Training loss, from the Colab training log ─────────────────────────── */
export function LossCurve() {
  const W = 460, H = 170, P = { l: 34, r: 10, t: 10, b: 24 };
  const maxStep = 374, maxLoss = 0.65;
  const x = (s: number) => P.l + (s / maxStep) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - v / maxLoss) * (H - P.t - P.b);
  const line = (pts: number[][]) => pts.map(([s, v], i) => `${i ? 'L' : 'M'}${x(s).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return <figure className="pz-loss">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Training loss falls from 0.62 to about 0.03; validation loss settles near 0.07.">
      {[0, 0.2, 0.4, 0.6].map(v => <g key={v}><line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} className="grid"/><text x={P.l - 6} y={y(v) + 4} textAnchor="end">{v.toFixed(1)}</text></g>)}
      <line x1={x(187)} x2={x(187)} y1={P.t} y2={H - P.b} className="epoch"/><text x={x(187) + 4} y={P.t + 10}>epoch 2</text>
      <path d={line(curve.train)} className="train"/>
      <path d={line(curve.eval)} className="eval"/>
      {curve.eval.map(([s, v]) => <circle key={s} cx={x(s)} cy={y(v)} r={3} className="eval-dot"/>)}
      <text x={W - P.r} y={H - 6} textAnchor="end">step {maxStep}</text>
    </svg>
    <figcaption><span className="k-train">train loss</span> 0.62 → 0.03 · <span className="k-eval">validation loss</span> 0.13 → 0.07</figcaption>
  </figure>;
}

/* ── One real decision record, condensed ────────────────────────────────── */
export function RecordSnapshot() {
  const r = decision.record;
  const row = (k: string, v: ReactNode, cls = '') => <div className={`pz-rec-row ${cls}`}><dt>{k}</dt><dd>{v}</dd></div>;
  return <figure className="pz-rec">
    <div className="pz-shot-bar" aria-hidden="true"><i/><i/><i/><span>run_terra_A.jsonl · decision {r.sequence}</span></div>
    <dl>
      {row('before', <>pos ({r.before.x},{r.before.y}) · cart: {r.before.cart.join(', ')}</>)}
      {row('raw_response', <>{`{"step":"${r.raw_response.step}", "reason":"${r.raw_response.reason}"}`}</>, 'is-model')}
      {row('nav_support', <>{r.navigation.adjustment}</>, 'is-assist')}
      {row('action', <>{r.action.step} → {r.outcome}</>, 'is-core')}
      {row('usage', <>{r.usage.prompt_tokens.toLocaleString()} in · {r.usage.completion_tokens} out · ${r.usage.cost_usd.toFixed(4)} · {r.api_latency_ms} ms</>)}
      {row('serving', <>{r.serving.model} · {r.serving.provider} · seed {String(r.serving.request_seed)}</>)}
    </dl>
  </figure>;
}


/** Persona check as three small static scatters: impulse setting in the profile (x) against off-list units paid in the trip (y),
 *  one dot per shopper, both layouts. Points come from the recorded Nov 17 runs (data/present-persona-response.json); nothing is computed here. */
const PANEL_ORDER = ['gpt-6.1-terra', 'gpt-6-luna', 'qwen2.5-7b-impulse-v3-cuda'];
const PANEL_NAME: Record<string, string> = { 'gpt-6.1-terra': 'Terra', 'gpt-6-luna': 'Luna', 'qwen2.5-7b-impulse-v3-cuda': 'Tuned Qwen' };
export function PersonaPanels() {
  const W = 260, H = 250, P = { l: 30, r: 10, t: 12, b: 34 };
  const maxN = 13, maxP = 0.7;
  const x = (v: number) => P.l + (v / maxP) * (W - P.l - P.r);
  const y = (n: number) => P.t + (1 - n / maxN) * (H - P.t - P.b);
  const models = PANEL_ORDER.map(id => persona.models.find(m => m.id === id)!).filter(Boolean);
  return <div className="pz-panels">
    <div className="pz-panels-grid">
      {models.map(m => <figure key={m.id} className="pz-panel">
        <figcaption>{PANEL_NAME[m.id] ?? m.label}</figcaption>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${PANEL_NAME[m.id] ?? m.label}: impulse setting in the profile against impulse buys in the trip, one dot per shopper, both layouts.`}>
          {[0, 4, 8, 12].map(n => <g key={n}><line x1={P.l} x2={W - P.r} y1={y(n)} y2={y(n)} className="grid"/><text x={P.l - 6} y={y(n) + 4} textAnchor="end">{n}</text></g>)}
          {[0, 0.2, 0.4, 0.6].map(v => <text key={v} x={x(v)} y={H - 18} textAnchor="middle">{v.toFixed(1)}</text>)}
          <text x={W / 2 + 10} y={H - 2} textAnchor="middle" className="axis">impulse setting</text>
          {(['B', 'A'] as const).flatMap(l => m.layouts[l].map(d => <circle key={`${l}${d.id}`} cx={x(d.p)} cy={y(d.n)} r={5.5} className={l === 'A' ? 'dot-a' : 'dot-b'}><title>{d.name} · Layout {l} · setting {d.p.toFixed(2)} → {d.n} impulse units</title></circle>))}
          {m.layouts.A.filter(d => d.id === 'C0007' && m.id === 'gpt-6.1-terra').map(d => <text key="isa" x={x(d.p) - 8} y={y(d.n) - 8} textAnchor="end" className="tag">{d.name}</text>)}
        </svg>
      </figure>)}
    </div>
    <p className="pz-panels-key"><span className="k-a"/> Layout A <span className="k-b"/> Layout B · one dot = one shopper · y: impulse buys in the trip</p>
  </div>;
}


/* ── Offline vs online on one chart: untuned (grey) to tuned (green) ───────── */
type OOGroup = { title: string; sub: string; rows: [label: string, before: number, after: number][] };
export function OfflineOnline({ groups }: { groups: OOGroup[] }) {
  const W = 560, L = 150, R = 36, rowH = 34, headH = 44;
  const x = (v: number) => L + v * (W - L - R);
  let y = 8;
  const items: ReactNode[] = [];
  groups.forEach((g, gi) => {
    items.push(<g key={`h${gi}`}><text x={0} y={y + 16} className="oo-head">{g.title}</text><text x={0} y={y + 33} className="oo-sub">{g.sub}</text></g>);
    y += headH;
    g.rows.forEach(([label, b, a]) => {
      const cy = y + rowH / 2;
      items.push(<g key={`${gi}${label}`}>
        <text x={0} y={cy + 4} className="oo-label">{label}</text>
        <line x1={x(0)} x2={x(1)} y1={cy} y2={cy} className="oo-track"/>
        <line x1={x(b)} x2={x(a)} y1={cy} y2={cy} className="oo-link"/>
        <circle cx={x(b)} cy={cy} r={7} className="oo-before"/>
        <circle cx={x(a)} cy={cy} r={8} className="oo-after"/>
        <text x={x(b) + 4} y={cy - 12} textAnchor="end" className="oo-val">{Math.round(b * 1000) / 10}%</text>
        <text x={x(a) - 4} y={cy - 12} textAnchor="start" className="oo-val is-after">{Math.round(a * 1000) / 10}%</text>
      </g>);
      y += rowH;
    });
    y += 14;
  });
  return <figure className="pz-oo">
    <svg viewBox={`0 0 ${W} ${y}`} role="img" aria-label="For each measure, a grey dot for the untuned model and a green dot for the tuned model. Offline measures rise a lot; online full-trip measures rise modestly.">
      {[0, 0.5, 1].map(v => <text key={v} x={x(v)} y={y - 2} textAnchor="middle" className="oo-axis">{v * 100}%</text>)}
      {items}
    </svg>
    <figcaption><i className="oo-key is-before"/> untuned <i className="oo-key is-after"/> tuned</figcaption>
  </figure>;
}


/** How LoRA works, as matrix maths: W stays frozen; the update is the product of two thin matrices, B × A. */
export function LoraDiagram() {
  return (
    <figure className="pz-lora" aria-label="How LoRA works: the big weight matrix W (3,584 by 3,584) is frozen. The update is the product of two thin matrices, B (3,584 by 16) times A (16 by 3,584). The adapted weights are W plus B times A.">
      <svg viewBox="0 0 900 240" role="img" aria-hidden="true">
        <defs>
          <pattern id="lo-gw" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M14 0H0V14" className="lo-gridw"/></pattern>
          <pattern id="lo-gt" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" className="lo-gridt"/></pattern>
        </defs>
        <text x="20" y="20" className="lo-h">Frozen</text>
        <rect x="20" y="40" width="160" height="160" className="lo-frozen"/><rect x="20" y="40" width="160" height="160" fill="url(#lo-gw)"/>
        <text x="100" y="125" textAnchor="middle" className="lo-b">W</text>
        <text x="100" y="222" textAnchor="middle" className="lo-s">3,584 × 3,584</text>
        <text x="215" y="130" textAnchor="middle" className="lo-op">+</text>
        <text x="250" y="20" className="lo-h lo-ht">Trained (the adapter)</text>
        <rect x="250" y="40" width="22" height="160" className="lo-train"/><rect x="250" y="40" width="22" height="160" fill="url(#lo-gt)"/>
        <text x="261" y="125" textAnchor="middle" className="lo-b2" transform="rotate(0)">B</text>
        <text x="261" y="222" textAnchor="middle" className="lo-s">3,584 × 16</text>
        <text x="298" y="128" textAnchor="middle" className="lo-op">×</text>
        <rect x="325" y="106" width="160" height="22" className="lo-train"/><rect x="325" y="106" width="160" height="22" fill="url(#lo-gt)"/>
        <text x="405" y="98" textAnchor="middle" className="lo-b2">A</text>
        <text x="405" y="150" textAnchor="middle" className="lo-s">16 × 3,584</text>
        <text x="520" y="130" textAnchor="middle" className="lo-op">=</text>
        <rect x="555" y="40" width="160" height="160" className="lo-sum"/><rect x="555" y="40" width="160" height="160" fill="url(#lo-gw)"/>
        <text x="635" y="125" textAnchor="middle" className="lo-b">W′</text>
        <text x="635" y="222" textAnchor="middle" className="lo-s">W + B × A</text>
        <text x="740" y="112" className="lo-s">B × A is a full-size</text>
        <text x="740" y="130" className="lo-s">update built from</text>
        <text x="740" y="148" className="lo-s">far fewer numbers.</text>
      </svg>
      <figcaption>The base model’s weights stay frozen; only A and B are trained.</figcaption>
    </figure>
  );
}
