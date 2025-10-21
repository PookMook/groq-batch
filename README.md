## groq-batch

Local, Bun + TypeScript workflow and CLI for managing Groq Batch API workloads (chat completions now, audio later). Reference: [Groq Batch API docs](https://console.groq.com/docs/batch).

### Quickstart

1. Install Bun and deps

```bash
bun install
```

2. Create your `.env` (repo local)

```bash
cp .env.example .env
```

Edit `.env` and set `GROQ_API_KEY` (and optional settings described below). `.env` is already ignored by git.

3. Prepare your data folders

```bash
mkdir -p data/preprocessing data/payloads data/eval hooks
```

### Environment variables

- `GROQ_API_KEY` (required)
- `BATCH_WINDOW` (default `24h`) — allowed range 24h–7d
- `BATCH_CHUNK_SIZE` (default `500`) — requests per JSONL file / batch part
- `TEST_MODELS` — comma-separated models for sync tests (e.g., `llama-3.3-70b-versatile,llama-3.1-8b-instant`)
- `GENERATE_MODEL` — model for generation tasks (falls back to `MODEL` or `CHAT_MODEL` if not set)
- `EVAL_JUDGE_MODEL` — model used as LLM-judge
- `EVAL_RUBRIC` — freeform rubric text (quoted). See `docs/llm/rubric-template.md` for a recommended template.
- `EVAL_SCORE_MAX` — default `100`
- `EVAL_TEMPERATURE` — default `0.7`

You can override the API key per command with `--api-key`.

### Data layout

```
data/
  preprocessing/
    {date}-{human-name}/
      payload-1.jsonl
      payload-2.jsonl
      manifest.json
  payloads/
    {groq_batch_id}/{custom_id}.json
  eval/
    {batch_namespace}/scoreOutOf{SCORE}-{provider}-{hash}.md
hooks/
  onFirstRetrieve.ts
  onEveryRetrieve.ts
```

Notes:

- Keep all state within `data/preprocessing/{date}-{human-name}`.
- One logical batch can be split into multiple `payload-*.jsonl` files.
- Per-message raw outputs are written to `data/payloads/{groq_batch_id}/{custom_id}.json`.

### CLI commands

- `groq-batch init` — scaffold folders and `.env.example`
- `groq-batch keys` — print effective config and validate credentials
- `groq-batch test [--models m1,m2] [--namespace name] [--no-judge-raw]` — small sync tests, LLM-judge scoring; prompts generated from `src/user/generate.ts` (activity plans for retirement communities). With `--no-judge-raw`, raw evaluator JSON is not saved under `data/eval/{ns}/judge/` and not linked in the report.
- `groq-batch generate --namespace 2025-10-26-senior-retirement-activity --input vars.json` — stage JSONL (or call helper from your own script)
- `groq-batch send --namespace ... [--window 24h] [--chunk-size 500]` — estimate cost, confirm, submit, update manifest
- `groq-batch status --namespace ...` — show per-part statuses
- `groq-batch collect --namespace ... [--delete-remote]` — download results once, write per-message files, run hooks
- `groq-batch resubmit --namespace ...` — resubmit expired/unprocessed items

All commands are repo-local. Add `--json` for machine-readable output and `--verbose` for more logs.

### Workflow

1. Author prompts and variables (JSON arrays)

- You own the generation script; this repo provides a helper to serialize requests to JSONL compliant with Groq Batch API.

2. Stage payloads and manifest

- Use namespace like `2025-10-26-senior-retirement-activity` and create `payload-1.jsonl`, `payload-2.jsonl`, plus `manifest.json`.
- Each JSONL line must include `custom_id`, `method`, `url`, and `body` as required by the API.

3. Send batches

- Default chunk size is 500; configurable via `.env`.
- The tool estimates cost and asks for confirmation before sending.
- Writes Groq `batch_id`s and statuses into `manifest.json`.

4. Collect results (cron-friendly)

- No polling loop; run `collect` periodically.
- Completed batches are downloaded once; per-message files are written under `data/payloads/{batch_id}`.
- Hooks `onFirstRetrieve` and `onEveryRetrieve` are invoked for downstream processing.
- Expired batches are printed; use `resubmit` to retry unprocessed items.

5. Evaluate (optional)

- Run `test` to try prompt/model combinations and score them with an LLM-judge. Edit prompts in `src/user/test.ts`.
- Set `EVAL_RUBRIC` to a clear rubric; see `docs/llm/rubric-template.md` for a ready-to-use template. Scores are 0–100 via weighted 0–10 criteria.
- A leaderboard markdown is written to `data/eval/{batch_namespace}/...` with raw responses and the judge’s notes.

### Notes

- Local filesystem only. Add your own remote writes in hooks if needed.
- MIT licensed.

### Links

- Groq Batch API: [console.groq.com/docs/batch](https://console.groq.com/docs/batch)
