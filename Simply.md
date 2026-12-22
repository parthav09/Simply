# Project Context: Simply

Repository: [parthav09/Simply](https://github.com/parthav09/Simply)
Verified against: `main` at commit `2cbf0cd1d3fb0db3bc42208b079a5d8666077dc7` (plus uncommitted deck edits in `landing/present/`)
Review date: November 22, 2026

## 1. Project purpose

Simply is a solo, production-style project that **puts LLM "shoppers" in a simulated grocery store and measures how they behave**, with a focus on **impulse buys**: paid items that were not on the shopper's list. It compares models (GPT-6 Luna, GPT-6.1 Terra, Qwen2.5 7B base and a fine-tuned Qwen) and two store layouts on outcomes, behaviour, reliability and cost.

Tagline: *"Spot the impulse buy."* For each impulse buy the product shows where it was picked up, what it cost and the reason the model gave.

The core design rule, repeated across all docs:

> **The model suggests. Python decides. React only shows.**

Shoppers are synthetic (an LLM playing a persona on a grid store), so results are **directions, not proof**. [Sources: `README.md`, `simulation/docs/architecture.md`.]

## 2. High-level architecture

```text
shopper state → prompt (agents/prompts.py) → model suggests ONE action
  → format check (agents/schema.py)          strict JSON, legal step names
  → navigation helper (core/navigation.py)   may adjust; original + reason recorded
  → apply (core/actions.py)                  the only place state changes
  → append-only JSONL log (core/run_log.py)
  → live SSE stream / replay / metrics / Evidence page
```

| Area | Main files | Responsibility |
| --- | --- | --- |
| Engine (authority) | `simulation/core/` | Session, store grid, physical validation, actions, accounting, logs, export, metrics. No UI imports. |
| Agents | `simulation/agents/` | Prompts, response schema, providers (OpenRouter, OpenAI, Gemini legacy, local MPS/MLX/CUDA, fake). Mutations delegate to core. |
| Evaluation | `simulation/evaluation/` | Frozen studies (`study.py`), guardrails, impulse scoring, Evidence data (`dashboard.py`), replay video rendering. Older tools: `run.py`, `matrix.py`. |
| Live streaming | `simulation/live/`, `simulation/serve.py` | Python server streams flushed events to the browser via server-sent events. |
| Website | `landing/` (Next.js 16, React 19) | Landing page, Lab (live runs), Replays, Evidence (`/evaluation`), Present (deck). Display only. |
| Data | `data/` | 50 customer profiles, 50 shopping lists (~497 rows), ~303 products, fine-tuning datasets. |
| Fine-tuning | `data/finetuning/`, `notebooks/` | QLoRA of Qwen2.5 7B on rule-teacher data, Colab notebooks, frozen engine copy. |
| Local inference | `simulation/mlx_server.py`, `mps_server.py`, `mlx_adapter.py`, `mps_setup.py` | Serve the fine-tuned adapter on Apple Silicon, loopback only. |
| Deprecated | `simulation/ui/` | Compatibility only. No desktop UI (no Pygame/Tkinter). |

## 3. Repository structure

```text
Simply/
  README.md  AGENTS.md (full decision history)  CLAUDE.md (essential rules)
  requirements.txt (stdlib only)  requirements-mps.txt  requirements-mlx.txt  .env.example
  .github/workflows/offline-evaluation.yml   # CI: engine + replay contract, no real API
  data/
    customer_profiles_50.csv  shopping_lists_50.csv  products.csv
    finetuning/  impulse_v2/ impulse_v3/ colab_runs/ legacy/ adapters/ (git-ignored)
    finetuning_demo/                          # earliest 352-row demo dataset
  notebooks/   01_finetune_qwen25_7b_impulse_v3.ipynb, 01b_retrain_more_movement.ipynb,
               02_run_layout_A.ipynb, 03_run_layout_B.ipynb, build_colab_notebooks.py, frozen_source.py
  simulation/
    main.py  serve.py  run.py  compare_runs.py
    core/  agents/  evaluation/  live/  replay/  tests/ (35 files)  benchmarks/  docs/
    runs/  (git-ignored: live logs, studies/, ledger sqlite files)
  landing/
    app/  (page, lab, replays, evaluation, present, api/simulation proxy, secretstudy23)
    ui/   (map, players, evidence charts, report views)   lib/  site/  present/  study/  styles/
    public/replays/  (exported run JSON + source JSONL, evidence-dashboard.json, index.json)
    scripts/verify-*.cjs  (TypeScript/Node checks that React matches Python)
  exports/replay_videos/   # MP4s of fine-tuned Qwen on layouts A and B
  presentation/            # (untracked) presentation material
```

## 4. Environment and execution

- Python 3.11+ (CI uses 3.11). The simulation is **standard library only** (`requirements.txt` has no packages).
- Node.js 22 for `landing/`.
- Optional: `requirements-mps.txt` (torch, transformers, peft, optimum-quanto) in `.venv`; `requirements-mlx.txt` (mlx, mlx-lm) in a **separate** venv `simulation/models/mlx-venv`.
- Keys in root `.env`: `OPENROUTER_API_KEY` (or `OPEN_ROUTER_KEY`), `OPENAI_API_KEY`, `GEMINI_API_KEY` (legacy), `SIMPLY_MPS_URL=http://127.0.0.1:8766`. A missing key **stops** the run; there is never a fallback to a fake model.

```bash
python3 -m venv .venv && .venv/bin/python -m pip install -r requirements.txt
npm ci --prefix landing
npm run simulation:serve --prefix landing   # Python live server
npm run dev --prefix landing                # http://localhost:3000/lab
```

Saved runs and the Evidence page work without any key. Run everything from the repo root.

## 5. The simulation

### Store and layouts
- Grid of **22 × 14** cells (`core/grid.py`). Shelf types: shelf bay, cold case, market table, feature display.
- 14 departments (Produce, Meat & Seafood, Dairy & Eggs, Bakery, Snacks, Beverages, Frozen, Pantry, Household, Pet, Baby, Health & Beauty, Prepared Meals, Ramen & Noodles).
- **Layout A — `costco_back_anchor` ("Anchor loop")**: staples at the back, snacks and bakery near the entrance (front impulse zone).
- **Layout B — `neighborhood_express` ("Express essentials")**: daily essentials near the entrance for shorter trips.
- New runs use only these two layouts, with 10–15 shoppers (default 10, concurrency 10).

### Actions
The model returns strict JSON like `{"step": "move_right", "product_id": "", "reason": ""}`: moves, `grab` (with a product ID) and `checkout`. Optional multi-action plans of 1–8 steps exist (`MAX_PLAN_ACTIONS = 8`) but are **off in studies and live runs**: one model proposal per action.

- A bad reply is logged as a failure and **costs a turn**. No repair, no retry, no fallback.
- Default action limit per shopper in studies: **120**.

### Shopping rules (`unique_single_checkout_v1`)
- One unit per SKU; duplicate pickups are rejected.
- One `checkout` action pays and ends the trip.
- Budgets and prices are **soft preferences**: overspending is recorded, never rejected.
- **Impulse buy** = paid unit not on the list (Python `off_list_units`, checked-out trips only).
- Legacy quantity/two-phase rules exist only to read historical evidence.

### Navigation helper (assist policy)
Models are bad at grid navigation, so `adjusted_action` in `core/navigation.py` can override a move (grab a reachable list item, head to checkout when turns run low).
- Versioned: `guided_nav_v1`, `guided_nav_v2`, **`guided_nav_v3` (current, `GUIDED_CURRENT`)**. Old versions are kept because recordings re-validate their adjustments with the same pure function.
- v3 leaves the shopper's own unplanned grabs alone unless checkout is urgent.
- Both the original proposal and the adjustment reason are recorded.
- Honest caveat: results measure **model + helper**. `model_only` runs turn it off; `--kind assistance` studies compare on/off.

### Prompts
`agents/prompts.py` has `baseline_prompt` and `informed_prompt` (the benchmarked one). The prompt gives facts (map, position, list, shelves within 6 cells with list items marked, visit counts) but does not solve routes. Prompts are versioned because a prompt change changes results.

### Concurrency, logging, integrity
- `core/rounds.py`: each shopper asks and applies on its own, not waiting for the slowest.
- `core/run_log.py`: append-only JSONL, opened with mode `"x"` so a file can't be overwritten; each event's "before" must match the previous "after".
- The run header freezes model ID, price snapshot, prompt version, helper version, shopping rules, layout and an agent-code hash. Studies refuse to continue if any changed.
- `core/metrics.py`: all numbers computed from the log; money in whole cents.

### Cost tracking
`core/budget.py` keeps a SQLite ledger: reserve an estimated cost before each call, settle after; if the provider reports no usage, the reservation stays "unknown" (never zero). Frozen token-price estimates are kept separate from OpenRouter-reported charges. Ordinary runs have no cap; studies may opt into a budget.

## 6. Providers and models

| Model | ID / slug | Transport | Frozen price (USD per 1M in/out) |
| --- | --- | --- | --- |
| GPT-6 Luna (default) | `openai/gpt-6-luna-20260922` | OpenRouter (default) or direct OpenAI | 0.10 / 0.50 |
| GPT-6.1 Terra | `openai/gpt-6.1-terra-20261026` | OpenRouter or direct OpenAI | 1.00 / 5.00 |
| Qwen2.5 7B Instruct (base) | `qwen/qwen-2.5-7b-instruct` | OpenRouter (served by Phala); **no longer available** | frozen Nov 2 snapshot |
| Qwen2.5 7B fine-tuned | `qwen2.5-7b-pilot-mlx` / `-mps`, `qwen2.5-7b-impulse-v3-cuda` | Local MLX / MPS on Mac, or 4-bit on Colab A100 | $0 API (hardware not measured) |
| Fake | `--provider fake` | Scripted, offline, labelled as test | — |

OpenRouter calls pin the OpenAI endpoint, disable fallbacks and response-healing, and record the returned serving identity.

## 7. Command reference

```bash
.venv/bin/python simulation/main.py --provider openrouter --shoppers 10 --export-web
.venv/bin/python simulation/main.py --provider openrouter --model gpt-6.1-terra
.venv/bin/python simulation/main.py --provider fake --shoppers 3 --max-rounds 5
# options: --layout, --shoppers, --turn-budget, --concurrency, --prompt baseline|informed, --seed, --requests-per-minute

.venv/bin/python simulation/main.py --replay simulation/runs/RUN.jsonl
.venv/bin/python -m simulation.replay simulation/runs/RUN.jsonl --agent C0001
.venv/bin/python -m simulation.core.export_replay simulation/runs/RUN.jsonl   # --allow-partial / --allow-test

.venv/bin/python -m simulation.evaluation.study prepare|run|report|publish --directory DIR [--kind layout|model|assistance]
.venv/bin/python simulation/evaluation/dashboard.py publish|verify
.venv/bin/python simulation/evaluation/guardrails.py --dashboard landing/public/replays/evidence-dashboard.json
```

`study run` is paid; `report` is free (recomputes from logs, no key).

## 8. Evaluation method

A **study** (`evaluation/study.py`) changes one thing at a time:
1. **Prepare**: freeze 10 profiles and lists, layouts, model, prompt, helper version, 120-action limit, seed; save plan with a hash. No model calls.
2. **Run**: check engine fingerprint and inputs before each run; arms in shuffled order.
3. **Keep everything**: failed/stopped runs saved, never silently retried.
4. **Report**: recompute from raw logs; check the model that actually answered matches the request.

Measures: checkout completion, list fulfilment, impulse buys per trip, share of trips with an impulse buy, impulse spend, over-budget checkouts, moves per trip, requests per trip, invalid replies, rejected actions, provider failures, helper adjustment fraction, estimated and provider-reported cost per checkout, latency p50/p95.

Key choices: unfinished shoppers stay in every average; cost per trip = total cost ÷ total finished trips (pooled); unknown cost stays unknown.

**Guardrails** (`evaluation/guardrails.py`) label each shopper pass / review / fail. Fail: never checked out, provider error, allergen in an unplanned buy, mostly invalid actions. Review: some invalid actions, loops or stuck 30+ turns, over budget, list partly unbought, impulse-tier or diet violations. Pass only means nothing was flagged.

## 9. Current Evidence (view `openrouter_v3`, Python-computed)

Ten fixed shoppers, one run per cell, 120-action limit. 8 runs, 80 trips.

| Model | Layout | Impulse/trip | Checkout | List bought | Moves/trip | Est. cost/checkout | Invalid replies | p50 latency |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GPT-6 Luna (v3) | A | 1.5 | 100% | 96% | 51.8 | $0.060 | 12 | 1.24 s |
| GPT-6 Luna (v3) | B | 0.4 | 100% | 100% | 43.7 | $0.051 | 9 | 1.24 s |
| GPT-6.1 Terra (v3) | A | 2.2 | 100% | 100% | 42.1 | $0.518 | 0 | 1.98 s |
| GPT-6.1 Terra (v3) | B | 2.0 | 100% | 100% | 32.7 | $0.395 | 0 | 2.02 s |
| Qwen2.5 7B base (Nov 3, v2) | A | 0 | 60% | 28% | 98.2 | $0.094 | 0 | 0.69 s |
| Qwen2.5 7B base (Nov 3, v2) | B | 0 | 90% | 32% | 91.3 | $0.060 | 0 | 0.75 s |
| Qwen2.5 7B fine-tuned (v3) | A | 0.3 | 90% | 36% | 92.1 | $0 API | 35 | 0.97 s |
| Qwen2.5 7B fine-tuned (v3) | B | 0.5 | 100% | 40% | 82.7 | $0 API | 66 | 0.97 s |

Readings: Terra is ~8× more expensive per checkout than Luna, with zero invalid replies and the most impulse buys. Both GPT models buy more impulse items in Layout A (front impulse zone). Qwen base never impulse-buys and wanders; fine-tuning added some impulse buys and raised completion but list fulfilment stays low.

Caveats: one run per cell (descriptive, no CIs); Qwen base row is an earlier run under `guided_nav_v2` that cannot be repeated (context, not same-conditions); the first Luna Layout B attempt aborted after 548 actions (OpenAI content-filter HTTP 400) and is retained but replaced by a re-run; fine-tuned row differs in transport, precision and date. Older Oct 29 direct-OpenAI studies are retained on disk. Source: `landing/public/replays/evidence-dashboard.json`.

## 10. Fine-tuning

- **Method**: QLoRA SFT of Qwen2.5 7B Instruct (base frozen in 4-bit, LoRA adapters trained), loss on answer tokens only.
- **Data (`impulse_v3`)**: no real shopper data, so a **rule-based teacher** drives 35 shoppers × 3 shopping styles × 2 layouts = 210 trips through the real engine. Only actions accepted unchanged become rows: **1,753 train / 292 validation / 284 test**. Split **by shopper** to avoid leakage. The 15 benchmark shoppers are excluded.
- Teacher's unplanned-grab rate by impulse level: 23% / 12% / 4% / 0%, only when time, diet, allergies and budget allow.
- **Run order (Colab A100)**: notebook 01 trains (~2 h) → 02 / 03 run 10 shoppers on Layout A / B (~1 h each). Results return as ZIPs in `data/finetuning/colab_runs/`. `build_colab_notebooks.py` refuses to build if the dataset is stale.
- **Evaluation**: per decision (valid JSON, legal action, teacher agreement, list/checkout recall, impulse precision/recall) and whole trips (computed by Python). Whole-trip results count more: one wrong turn leads to unseen states.
- History: `finetuning_demo/` (352 rows, movement-heavy) → `impulse_v2` → `impulse_v3`. A Nov 4 pilot adapter is used for local Mac runs.
- Fair comparison: same base model with and without adapter, same rules.

## 11. Local Mac inference

- **MLX** (recommended): ~21 s per decision on an M3 Pro. **MPS** (PyTorch + Quanto int4): ~114 s per decision. Each measured once.
- Server on `127.0.0.1` only, one generation at a time, no paid-API or CPU fallback, no prompt truncation (too long = error).
- Adapter hash, base revision, tokenizer and package versions are frozen in each run. Local runs are a distinct deployment, not bit-identical to Colab or hosted.
- Partial local studies (Nov 4 MPS, Nov 16 MPS/MLX) were stopped and retained.

## 12. Website (`landing/`)

| Route | What it shows |
| --- | --- |
| `/` | Landing page |
| `/lab` | Pick layout, model, 10–15 shoppers and start a live run streamed from Python |
| `/replays` | Fixed, documented selection (`landing/data/replay-selection.json`): best two completed runs per model per layout by list fulfilment and failed actions, never by impulse outcome |
| `/evaluation` | Evidence: at-a-glance bars, Python-written highlights, one compact table |
| `/present` | Presentation deck (`landing/present/Deck.tsx`) |
| `/api/simulation/[...path]` | Proxy to the Python live server |

React may filter recorded grabs for display (e.g. off-list highlights) but never computes evidence numbers, creates purchases or outcomes. Reconnecting never starts a new run. No recording = honest empty state.

## 13. Testing and CI

```bash
.venv/bin/python -m unittest discover -s simulation/tests
npm run typecheck --prefix landing && npm run lint --prefix landing && npm run build --prefix landing
npm run verify:replay --prefix landing   # TypeScript replay matches every Python fixture frame
```

CI (`offline-evaluation.yml`) also runs `verify:live`, `verify:live-session`, `verify:history`, `verify:study`, `verify:matrix`, `verify:dashboard`, a full offline workflow at 10 and 15 shoppers on both layouts, and a five-repetition fake-provider campaign. **No real API calls in CI.** Tests check software, not model quality or realism.

## 14. Project rules (for any agent working here)

- Python is the only authority; React only displays.
- Never delete, relabel or "fix" historical recordings; keep failed and stopped attempts. (One exception: the Nov 16 rename of assist policy IDs to `guided_nav_*`.)
- No paid runs (OpenAI, OpenRouter) without explicit user authorisation.
- Don't edit `agents/prompts.py`, `core/` or `evaluation/study.py` while a study is running (engine fingerprint).
- Freeze model ID and price snapshot per run; never relabel a run's model.
- Never print credentials or put them in exports.
- Pending decision (not implemented): products visible/grabbable only from a cell adjacent to the product's own cell, as a new frozen rule version.

## 15. Timeline of key decisions

| Date (2026) | Event |
| --- | --- |
| Oct 29 | Direct-OpenAI Luna/Terra layout and model studies; provider credits ran out; matrix incomplete. |
| Nov 2–3 | OpenRouter migration; Qwen2.5 7B base runs on A and B (`guided_nav_v2`). |
| Nov 4 | Pilot QLoRA adapter served locally on MPS; partial study (38 decisions). |
| Nov 8 | MLX study of pilot adapter. |
| Nov 16 | Policy rename to `guided_nav_*`; impulse-focused UI; stopped MPS/MLX replacement studies retained. |
| Nov 17 | `guided_nav_v3` + impulse-aware prompt; Luna/Terra v3 studies; Luna B re-run; Qwen base OpenRouter run 404 (retained). |
| Nov 18 | `impulse_v3` fine-tuned Qwen run on Colab for A and B; Layout A replicate/seed studies for Luna and Terra. |
| Nov 20–22 | README screenshots; deck trimmed to 13 slides. |

## 16. Limits and honest answers

- Synthetic shoppers on a grid: no crowds, queues or stock-outs; no ground truth for "realistic".
- "Impulse buy" means "not on the list", not a verified psychological impulse.
- One run per cell; helper tuned on the same 10 profiles that are reported.
- Different providers, dates and quantization add non-model differences.
- Seeds fix run order, not model answers; reproducibility comes from frozen conditions and recomputable analysis.
- Next steps with more budget: repeats with confidence intervals, helper on/off study, held-out profiles, validating the impulse measure against real shopping data.

## 17. Agent instruction block

> You are answering questions about `parthav09/Simply`, an LLM shopper simulation that measures impulse buys across models and two store layouts.
>
> Source of truth order: Python code in `simulation/` → `evidence-dashboard.json` for numbers → docs (`simulation/docs/*.md`, `data/finetuning/README.md`) → `AGENTS.md` for decision history.
>
> Core rule: model suggests, Python decides, React displays. Distinguish model behaviour from navigation-helper behaviour, base Qwen from fine-tuned Qwen, hosted from local runs, and `guided_nav_v2` from `v3` runs.
>
> Quote evidence numbers only from Python outputs, state they are one run per cell and descriptive, and say which date, transport and policy produced them. Never suggest launching paid runs without the user's authorisation.

[Key files: `simulation/docs/architecture.md`, `simulation/docs/evals.md`, `simulation/docs/interview-guide.md`, `simulation/docs/local-qwen.md`, `data/finetuning/README.md`, `AGENTS.md`.]
