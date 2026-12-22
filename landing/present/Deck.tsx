'use client';

import { B, DeckShell, type Slide } from './kit';
import { AgentFlow, LoraDiagram, LiveReplay, ResultsCharts, ResultsTable, RunCheckBars, Shot, ToolCallFlow } from './widgets';

/**
 * The presentation: one technical deck, 10 slides.
 * Story: motivation → objective → methodology (agent loop, fine-tuning) → results and evals →
 * scale → summary and future work. Numbers are quoted from Python-written
 * sources (evidence-dashboard.json, run-checks.json, the adapter ZIP's experiment.json and offline
 * evals, impulse_v3/manifest.json, recorded runs). Code is condensed from the named files.
 * "nav_support" is the deck's name for the navigation assist (policy id guided_nav_v3 in code).
 */

const slides: Slide[] = [
  // ── 1 · Opening ──────────────────────────────────────────────────────────
  { section: 'Motivation & Objective', title: 'title', body: <div className="pz-two">
      <div><p className="pz-eyebrow">Simply · technical walkthrough · Parthav Joshi</p>
        <h1>Simcast</h1>
        <p className="pz-lede">Simulating human decisions with agents.</p></div>
      <Shot src="/present/layouts-compare.png" url="localhost:3000/replays · compare" alt="Replay of Terra shoppers in Layout A and Layout B side by side, with impulse pick-ups outlined in amber." caption="Real recording: the same 10 Terra shoppers in Layout A and B, decision 281."/>
    </div>,
    notes: 'Thirty-second version: personas become LLM agents, the agent proposes, Python decides, and every number can be replayed. I built all of it: core, inference, replay UI, studies, fine-tune and evals. Order: motivation, objective, methodology (agent loop, then fine-tuning), results and evals, scale, summary and future work.' },

  { section: 'Motivation & Objective', title: 'Motivation and objective', steps: 1, body: <div><h2>Can we use LLM agents to simulate customer decisions?</h2>
            <div className="pz-two" style={{ marginTop: 12 }}>
        <div><h3>Motivation</h3>
          <ul className="pz-motive-list">
            <li>Shoppers buy items not on their list.</li>
            <li>Store layout affects how often.</li>
            <li>Testing layouts with real shoppers is slow and costly.</li></ul></div>
        <div><h3>Objective</h3>
          <dl className="pz-kv pz-kv-col">
            <div><dt>What</dt><dd>10 asynchronous shopper agents</dd></div>
            <div><dt>Where</dt><dd>Two different store layouts</dd></div>
            <div><dt>Question</dt><dd className="pz-impulse">Do they behave differently in different layouts?</dd></div></dl>
          <B at={1}><div style={{ marginTop: 24 }}><h3>What I measure</h3>
            <table className="pz-table"><tbody>
              <tr><th>Completion</th><td>trips finished</td></tr>
              <tr><th>Impulse / trip</th><td className="pz-impulse">off-list units paid</td></tr>
              <tr><th>Cost</th><td>$ per checkout</td></tr></tbody></table>
            <p className="pz-caption">Scored based on what shoppers paid for.</p></div></B></div></div>
    </div>,
    notes: 'Why this matters: people walk in with a list and a budget and still buy unplanned items, and layout changes how much. Testing that with real shoppers is slow, so I use LLM agents with personas as stand-ins and measure what they actually pay for. Simcast is the simulator. Each trip is a decision loop: state = position, cart, turns used plus the frozen store and persona; actions = move, grab(id), remove(id), checkout; Python owns the deterministic transition; horizon 120 actions or checkout. Fulfilment (list units paid for) is also tracked. Objective: finite-horizon decision problem with a Python-owned transition. Formulas if asked: completion = finished trips / trips; fulfilment = paid listed units / requested units; impulse per trip = off-list units in checked-out carts / trips; cost per checkout = provider charge / finished trips; adjusted = assist-changed decisions / decisions. Completion is not fulfilment: you can pay for a partial list. Why one authority: two places that can change state means two truths. The browser never creates a purchase; live view, replay and dashboard all read the same Python records. Evidence numbers are computed in Python (evaluation/dashboard.py), never in React. Facts if asked: store 22 x 14, 15 shelf groups, 303 products; cohort of 10 frozen shoppers; about 8k input tokens and 35 output per request; latest study 4 models x 2 layouts, Nov 17.' },

  { section: 'Methodology', title: 'Agent architecture', wide: true, body: <div><h2 className="pz-inline">From CSV rows to an agent loop. <small>Synthetic, frozen inputs; the same 10 shoppers on every model and layout.</small></h2>
      <AgentFlow/></div>,
    notes: 'Walk left to right. Four files: 50 personas with about 40 fields, their shopping lists, the product catalogue, and the two layouts with the frozen cohort. The persona builder turns a profile and list into prompt text; nothing about the persona changes model weights. Then the loop: Python builds the observation, the agent proposes one action, Python validates, may adjust it with nav_support, applies it, and the new state feeds the next observation. Everything lands in the run log, which drives metrics and replay. If asked: lists were trimmed to fit budget and a greedy route proved every trip finishable in 96 turns; runs store input, layout, engine and provider fingerprints. Layout A puts staples at the back and treats near the entrance; B puts daily essentials near the entrance.' },

  { section: 'Methodology', title: 'Tool call, validation and cost', wide: true, steps: 1, body: <div><h2 className="pz-inline">One reply, one action. <small>The model never touches state; it proposes a call and Python decides. Each call is stateless; memory lives in Python.</small></h2>
      <div className="pz-compact-flow"><ToolCallFlow/></div>
      <B at={1}><div className="pz-three3">
        <div><h3>Cost and latency</h3>
          <table className="pz-table"><thead><tr><th>Per request</th><th>In tok</th><th>Out tok</th><th>p50 / p95</th></tr></thead><tbody>
            <tr><th>Terra A</th><td>7,994</td><td>34.3</td><td>1.98 / 2.91 s</td></tr>
            <tr><th>Luna A</th><td>7,769</td><td>39.4</td><td>1.24 / 1.98 s</td></tr>
            <tr><th>Qwen tuned A</th><td>6,050</td><td>30.7</td><td>0.97 / 1.39 s</td></tr></tbody></table>
          <p className="pz-caption">Average tokens per request, in and out.</p></div>
        <div><h3>Runtime</h3>
          <ul className="pz-motive pz-motive-sm"><li>All shoppers run asynchronously.</li></ul></div></div></B></div>,
    notes: 'Tool call: this is our tool call, without a provider tool-calling API. Python lists the legal steps in the prompt, which act as the tool list. The model replies with one strict JSON call: step, product_id, reason, max 256 tokens, reasoning off. Python parses it and checks the step is allowed and the item reachable; failures are recorded as invalid_decision. nav_support may swap the action; we record both the original and the adjusted one. Python then executes it on the grid, and a rejected action is grid_rejected. Every outcome goes to the run log and into the next observation. Each turn Python rebuilds one prompt (persona, position, cart, budget, reachable products, map, last 8 actions and 12 positions). Schema validity is not physical validity; separate failure classes tell you whether model, physics or infrastructure failed. Field of view (SHELF_SIGHT_RADIUS = 6 in core/perception.py): the prompt lists every shelf with a cell within 6 steps (Manhattan distance), with its products, in all four directions; there is no facing or orientation. Grabbing needs a shelf at distance 1. Cost: about 8k input vs 35 output tokens, so cost is driven by the observation; a cached stable prefix is the first lever. Without pinning, a router can silently serve a different backend; estimate = tokens x price snapshot frozen per run (Terra A estimate and billed both $5.1832). Scheduler: default 10 workers; OpenRouter runs used 2 at 60 requests a minute. Threads, not asyncio, because provider SDK calls block. The observation is snapshotted before submit. Shoppers are independent today (no shared stock), so commit order does not change outcomes; shared inventory would need reservations.' },

  { section: 'Methodology', title: 'Fine-tuning and serving', body: <div>
      <h2>Low Rank Adaptation</h2>
      <p className="pz-caption">Untuned, Qwen2.5 7B makes no impulse buys.</p>
      <div className="pz-ft">
        <div className="pz-ft-box"><b>Training data</b><span>745 examples from a rule-based teacher</span><small>what the shopper sees → the right move</small></div>
        <div className="pz-ft-arrow"><span>teaches</span><i aria-hidden="true"/></div>
        <div className="pz-ft-model"><div className="pz-ft-card pz-ft-lockup"><img className="pz-ft-logo" src="/present/qwen-logo.svg" alt="Qwen"/><b>Qwen2.5</b></div><span>7B, fine-tuned with LoRA</span></div>
        <div className="pz-ft-arrow"><i aria-hidden="true"/></div>
        <div className="pz-ft-out">Fine-tuned shopper agent</div>
      </div>
      <LoraDiagram/></div>,
    notes: 'Untuned baseline: buys 28–32% of the list, finishes 60–90% of trips, 0 impulse buys. Trained on a cloud GPU, served on a Mac. Only A and B are trained (rank 16, about 0.5% of the model), so the adapter is a small file loaded on top of Qwen. Settings if asked: LoRA rank 16, alpha 32, dropout 0; AdamW 8-bit, lr 1e-4 linear; 745 rows, 2 epochs, about 1 hour on an A100. Where it ran: Colab A100 NF4 0.97 s per decision (recorded A/B results); Mac MPS int4 about 114 s (local pilot); Mac MLX int4 about 21 s (faster local). Mac needs a different 4-bit format because NF4 is NVIDIA-only; plain LoRA on a bf16 base would be more portable. Adapter 161.5 MB, 40.4M parameters, 0.53% of the model. Behaviour cloning, not distillation. Benchmark shoppers are excluded from training. The first adapter had 60 move rows and got lost; the retrain used 250. Impulse probability only selects a tier; within a tier the teacher takes the cheapest eligible item, no sampling. Grab rates: 23 / 12 / 4%. 210 teacher trips: 35 non-benchmark shoppers × 3 styles × 2 layouts. Splits 1,753 / 292 / 284. Split by shopper because rows in one trip are near-duplicates. Why a rule teacher: free, clean, controllable labels; Terra would bake in its quirks, cost money, and my Terra recordings use the benchmark shoppers, so training on them would leak the test set. Distilling Terra on new shoppers is next. Teacher tiers (probability p, cap, max price): impulsive ≥ 0.40, 2, $8.00; mixed ≥ 0.20, 1, $4.00; planner ≥ 0.10, 1, $2.50. Labels available / trained: move 291 / 250, impulse_pass 767 / 200, impulse_grab 125 / 125, list_grab 444 / 120, checkout 126 / 50, total 1,753 / 745. QLoRA: QLoRA: Run: about 1 hour on an A100 40 GB, 374 steps, reported training loss 0.100 (average over the run), best checkpoint by validation loss. Context 16,384 tokens; rows median 8,521, max 15,599. B starts at zero so training starts from the base model. Per layer 16 × 90,112 = 1,441,792; × 28 layers = 40.4M; 392 tensors = 28 × 7 × 2; × 4 bytes = 161.5 MB. k/v are small because of grouped-query attention. Why QLoRA: 4-bit base cuts weights from ~15 GB to 4-5 GB, leaving room for 16k-token activations on one 40 GB A100; full fine-tuning would overfit 745 rows. Hindsight: plain LoRA on bf16 would be more portable since I serve on Mac MPS/MLX. Serving and results: Offline also: reply valid for state 81.8% → 98.9%. Serving: Training and serving precision did not match: bitsandbytes NF4 is CUDA-only. These timings are from the pilot adapter. On the Mac the official base was quantized to int4 (Quanto for MPS, MLX q4 group 64) and the unchanged adapter loaded on top; adapter hash, base revision, tokenizer and package versions are saved in every run. MPS and MLX timings were each measured once on an M3 Pro. That mismatch is why LoRA on a bf16 base would have been more portable. The local server listens only on 127.0.0.1, one generation at a time, and never falls back to a paid API. Results: The key ML lesson: per-step agreement is necessary but not sufficient; the task metric is the finished trip. Impulse grab rate 0% → 57.6% vs teacher 63.6%. Only 4 move rows in the offline subset. 35 / 66 invalid replies each burn a turn. Base row is an earlier run under v2, so not perfectly matched. Four fixes: Order by expected payoff. 1 attacks the core problem from the offline vs online slide: the student drifts into states the teacher never visited. 2 is cheap data generation with the same rule teacher. 3 is grammar-constrained decoding (JSON schema plus the allowed-step enum for this state); it cannot make a bad move good, but it stops wasted turns. 4 removes the NF4 vs int4 mismatch and cuts input tokens; median training row was 8.5k tokens. Then a matched base-vs-tuned rerun on the same day and serving setup. Distilling Terra on non-benchmark shoppers is a separate experiment.' },

  { section: 'Results & Evals', title: 'Demo', wide: true, body: <div><h2 className="pz-inline">Live demo: recorded trips, replayed. <small>Pick a model; both layouts advance one recorded decision per tick.</small></h2><LiveReplay/></div>,
    notes: 'Show Terra first: impulse flashes for items not on the list. Then Qwen tuned to show wandering. Nothing calls a model; this replays hash-verified JSONL. Under a minute.' },

  { section: 'Results & Evals', title: 'Results', wide: true, steps: 1, body: <div><h2>Same 10 shoppers, four models, two layouts.</h2>
      <ResultsTable/>
      <B at={1}><ResultsCharts>
        <p><b>Layouts:</b> B needs fewer requests and has fewer impulse buys.</p>
        <p><b>Models:</b> Terra buys more off-list, at ≈ 8–9× the cost.</p></ResultsCharts></B></div>,
    notes: 'Study of Nov 17; each model ran once per layout. Not 20 people: 10 profiles x 2 runs, so compare pairs; 80 trips attempted, 70 completed, failed runs kept; not pooled with Nov 17 (different transport and nav_support version). Earlier study also: moves per shopper -21.5% (42.0 to 33.0), checkouts 20/20 on both, requests 975 to 785, cost $9.38 to $7.69. Models: Terra 2.2 vs Luna 1.5 off-list per trip on A. Layouts: Terra 51 to 41, Luna 61 to 51 requests; one run each, directional only. Fulfilment: Luna 96/100, Terra 100/100, Qwen base 28/32, tuned 36/40. Completion: base 60/90, tuned 90/100. Impulse per trip A/B: Luna 1.5/0.4, Terra 2.2/2.0. Cost per checkout: Terra $0.52/$0.40, Luna $0.06/$0.05. Qwen base is an earlier run (Nov 3, older nav_support v2). Descriptive, no intervals, no significance claim. Earlier study (the resume result): 100 x (1 - 785/975) = 19.487%; $9.380412 vs $7.688224 is 18.04%; moves 42.00 vs 32.95 is 21.55%. Moves differ from requests because requests include grabs, checkout and invalid replies. Fulfilment 99.06% vs 100%. Planned 200 trips, attempted 80, completed 70. Estimated cost uses frozen token prices.' },

  { section: 'Results & Evals', title: 'AI Evals', wide: true, steps: 3, body: <div>
      <h2>AI Evals.</h2>
      <div className="pz-three-iso">
        <div><h3>Does a shopper follow its persona?</h3>
          <table className="pz-table"><thead><tr><th>Isabella, off-list units</th><th>Run 1</th><th>Run 2</th><th>Run 3</th></tr></thead><tbody>
            <tr><th>Terra</th><td>12</td><td>12</td><td>11</td></tr><tr><th>Luna</th><td>0</td><td>0</td><td>0</td></tr>
            <tr><th>Terra, p = 0.05</th><td colSpan={3}>0 (one-field probe)</td></tr></tbody></table>
          <B at={1}><p>Terra matches her 45% rate per stop. The volume is several units at one stop near checkout.</p></B>
          <B at={2}><p className="pz-note"><b>Takeaway:</b> Terra follows its customer profile; Luna and Qwen don’t.</p></B></div>
        <B at={1}><Shot src="/present/isabella-trip.png" url="localhost:3000/replays · Terra · Layout A" alt="End of Isabella Rossi's Terra trip: 12 impulse items outlined in amber on the map, $111.97 spent of a $113.13 budget." caption="Real recording: Isabella’s Terra trip ends with 12 impulse items, $111.97 of $113.13."/></B>
        <B at={3}><div><h3>Did the run stay clean?</h3>
          <RunCheckBars/>
          <p className="pz-note"><b>Every Qwen run fails the audit:</b> unfinished checkouts, loops, stuck shoppers.</p></div></B>
      </div></div>,
    notes: 'Debugging non-determinism story. Takeaway: the one-field probe is a prompt-adherence check, i.e. profile sensitivity per model; Terra follows the profile, Luna and the tuned Qwen mostly do not (one run per cell, direction only). Point at the amber outlines clustered in Snacks and Bakery near checkout. Binomial(8 stops, 0.45): expected 3.6; P(X ≥ 4) = 0.52, P(X ≥ 5) = 0.26; Terra grabbed at 4 of 8 and 5 of 8 stops. Rule of three: 0 failures in n runs means rate < 3/n at 95%, so three runs show reproduction, not a rate. Predict direction first and add a null control. Do not say Terra over-buys or Luna is more realistic. Guardrails: during the run, nav_support swaps a bad step for a better one and both are saved (steer). After the run a checker reads the recording and flags problems; it never changes the result (audit). Fail: no checkout, provider error, allergen bought, over 20% invalid. Review: over impulse cap, diet mismatch, over budget, loops, stuck. In an eval, blocking an allergen would hide the mistake, so I flag it; in production I would block. Thresholds like impulse caps and 5% / 20% are my own conventions, so a pass is not proof of realism. The impulse cap is a teacher rule the prompt may never have stated, so tripping it is only ever a review.' },

  { section: 'Scale', title: 'Scaling', steps: 1, body: <div className="pz-two">
      <div><h2>Scaling it: what breaks first.</h2>
        <table className="pz-table"><thead><tr><th>1,000 shoppers per layout</th><th>Terra</th><th>Luna</th></tr></thead><tbody>
          <tr><th>Requests per layout</th><td>≈ 46k</td><td>≈ 56k</td></tr>
          <tr><th>Wall time at 60 req/min</th><td>≈ 13 h</td><td>≈ 16 h</td></tr>
          <tr><th>Cost, both layouts</th><td>≈ $900</td><td>≈ $110</td></tr></tbody></table>
        <p className="pz-caption">From recorded per-trip figures. Rate limits, not compute, are the bottleneck.</p></div>
      <B at={1}><div><h3>What I would change</h3>
        <ul><li><b>Throughput:</b> higher rate tier or sharded keys.</li>
          <li><b>Cost:</b> cache the stable prompt prefix; trim the observation.</li>
          <li><b>Shared stock:</b> atomic reserve, still one writer.</li></ul></div></B>
    </div>,
    notes: 'Also: workers behind a queue with idempotent request IDs; stats with at least 5 runs per cell and bootstrap intervals. Terra ≈ 46 requests per trip (A 51, B 41), Luna ≈ 56 (60.7 / 51.3). Cost uses Luna ≈ $0.056 and Terra ≈ $0.46 per checkout. Idempotent IDs stop retries after ambiguous timeouts from double-charging or double-applying. JSONL per run is fine for tens of runs; hundreds need an index or columnar store. For real stores: planogram → grid, product master → catalogue, calibrate impulse on real baskets. The local tuned 7B is ≈ 0.97 s p50 with no API fee, but needs better navigation first.' },

  { section: 'Summary & Future Work', title: 'Summary', body: <div><h2>Summary and future work.</h2>
      <h3>Summary</h3>
      <p className="pz-big">Store layout changes how shoppers behave, and so does how well the model follows its prompt.</p>
      <h3 style={{ marginTop: 32 }}>Future work</h3>
      <p className="pz-big">More runs on more models, behaviour checks, and a proper resource study.</p></div>,
    notes: 'Close on the one rule, then the finding. Offline step agreement 22.7% to 86.4%, but fulfilment A only 28.3% to 35.8%: per-step agreement is necessary but not sufficient. One run per model per layout, so no error bars; synthetic shoppers have chosen, not measured, impulse rates.' },

];

export default function Deck() {
  return <DeckShell slides={slides} dense/>;
}
