## groq-batch Implementation Plan

This document describes the end-to-end plan to implement a Bun + TypeScript CLI and filesystem workflow for managing Groq Batch API workloads for chat completions, with a path to later support audio transcription/translation. Reference: [Groq Batch API docs](https://console.groq.com/docs/batch).

### Goals

- Provide a local, repo-scoped CLI to:
  - Load and validate Groq API keys and config from `.env`, with `--api-key` override
  - Run small synchronous tests across multiple models and prompts with LLM-judge evaluation
  - Generate large request sets (user-provided, via JSON arrays), staging JSONL for batch submission
  - Submit request JSONL files to Groq Batch API in chunks (default 500 lines)
  - Track state and store results in a clear, sortable directory structure
  - Collect completed batch outputs, write per-message payload files, and trigger hooks
  - Resubmit expired/unprocessed items
  - Estimate cost prior to submission and prompt for confirmation

### Non-Goals (initial version)

- Remote storage (S3/DB) — to be integrated by user code via hooks
- Audio endpoints (planned later)
- Live polling — collection is designed for cron execution

### Tech Stack

- Runtime: Bun + TypeScript
- File formats: JSON, JSONL, Markdown
- Local-only filesystem persistence (no DB). MIT license.

---

## Directory Layout

```
data/
  preprocessing/
    {date}-{human-name}/
      payload-1.jsonl
      payload-2.jsonl
      manifest.json            # Tracks batch parts, Groq batch IDs, statuses, per-request index
  payloads/
    {groq_batch_id}/
      {custom_id}.json        # Raw per-message output for sorting and downstream processing
  eval/
    {batch_namespace}/
      scoreOutOf{SCORE}-{provider}-{hash}.md
hooks/
  onFirstRetrieve.ts          # Example hook, called once per message when first collected
  onEveryRetrieve.ts          # Example hook, called every time a message is collected
```

Notes:

- "{date}-{human-name}" is user-chosen, human-friendly (e.g., `2025-10-26-senior-retirement-activity`).
- A single logical batch may be split into multiple JSONL files (sub-batches) to respect size limits.
- All workflow state is co-located in the `data/preprocessing/{date}-{human-name}` folder.

---

## Environment Configuration

`.env` (local only, ignored by git) with an example at `.env.example`:

- `GROQ_API_KEY`: required
- `BATCH_WINDOW`: default `24h` (valid range: `24h`–`7d`)
- `BATCH_CHUNK_SIZE`: default `500`
- `TEST_MODELS`: comma-separated model IDs for sync tests (e.g., `llama-3.3-70b-versatile,llama-3.1-8b-instant`)
- `EVAL_JUDGE_MODEL`: model id used as the LLM-judge
- `EVAL_RUBRIC`: freeform rubric text (quoted) used by judge
- `EVAL_SCORE_MAX`: default `100`

CLI supports `--api-key` which overrides `GROQ_API_KEY` for that invocation.

---

## Request and State Formats

### Generation Input (user-defined)

- Source: JSON arrays. Users author their generation script to produce an array of parameter objects used to render prompts.
- A helper function will be provided by this repo to stage requests into JSONL compliant with Groq Batch API.

### JSONL Request Lines (Batch API)

Each line is a POST to `/v1/chat/completions` with a unique `custom_id`. Include variables that created the message in the `custom_id` or a structured key.

Example line (single JSONL line):

```json
{
  "custom_id": "usr123|segA|promptV2|000001",
  "method": "POST",
  "url": "/v1/chat/completions",
  "body": {
    "model": "llama-3.1-8b-instant",
    "messages": [
      { "role": "system", "content": "You are a helpful assistant." },
      { "role": "user", "content": "<rendered prompt text>" }
    ],
    "temperature": 0.7,
    "max_tokens": 1024 * 8
  }
}
```

### Manifest Structure

`data/preprocessing/{date}-{human-name}/manifest.json` holds both batch-part metadata and request indices.

```json
{
  "namespace": "2025-10-26-senior-retirement-activity",
  "created_at": 1761446400,
  "chunk_size": 500,
  "completion_window": "24h",
  "parts": [
    {
      "part": 1,
      "file": "payload-1.jsonl",
      "batch_id": "batch_...",
      "status": "submitted|in_progress|completed|failed|expired",
      "output_file_id": null,
      "error_file_id": null,
      "submitted_at": 1761446500,
      "finalized_at": null
    }
  ],
  "requests": [
    {
      "custom_id": "usr123|segA|promptV2|000001",
      "part": 1,
      "status": "queued|completed|failed|expired",
      "processed_at": null,
      "retrieved_file": null,
      "metadata": {
        "key": "usr123|segA|promptV2|000001"
      }
    }
  ]
}
```

Notes:

- `custom_id` encodes the variables used in generation for easy sorting.
- `requests` enables direct mapping from `custom_id` → `part` → `batch_id` and later to payload file.

---

## CLI Design

Command surface (repo-local):

- `groq-batch init` — create folders and `.env.example`
- `groq-batch keys` — print effective config; verify `GROQ_API_KEY`
- `groq-batch test --prompts path --models m1,m2 --max-tokens 1024 * 8 --temperature 0.7` — synchronous experiments; supports `--models` or env `TEST_MODELS`
- `groq-batch generate --namespace 2025-10-26-senior-retirement-activity --input path/to.json --template path/to.tmpl` — user script typically imports a helper to stage JSONL; this command is a thin wrapper (optional)
- `groq-batch send --namespace ... [--window 24h] [--chunk-size 500] [--estimate-only]` — split JSONL into parts, estimate cost, display prompt, submit if confirmed, write `manifest.json`
- `groq-batch status --namespace ...` — show per-part statuses (supports multi-batch query per docs)
- `groq-batch collect --namespace ... [--delete-remote]` — fetch completed batch outputs, write per-message payload JSON files, invoke hooks
- `groq-batch results --namespace ... --open` — summarize counts and locations
- `groq-batch resubmit --namespace ...` — resubmit expired/unprocessed items, append new parts to manifest
- `groq-batch clean --namespace ...` — optional, prune temp files

Global flags: `--api-key`, `--json`, `--verbose`, `--concurrency`, `--dir`.

---

## Synchronous Tests and LLM-Judge Evaluation

Workflow:

1. User provides a set of prompts and a set of model IDs.
2. The tool runs sync completions for the Cartesian product (models × prompts).
3. Responses are scored by an LLM-judge using `EVAL_JUDGE_MODEL`, a rubric (`EVAL_RUBRIC`), and `EVAL_SCORE_MAX`.
4. Produce a mini leaderboard and detailed markdown report per run at `data/eval/{batch_namespace}/scoreOutOf{SCORE}-{provider}-{hash}.md`.

Leaderboard content (example):

- Header table with model, average score, N, max/min
- Per-prompt rows with scores
- Collapsed sections with raw responses
- Judge notes with rubric and reasoning

---

## Submission Flow

1. Load `payload-*.jsonl` from the namespace directory.
2. Chunk (or validate existing chunks) to `BATCH_CHUNK_SIZE` (default 500 lines/file).
3. Estimate cost using model pricing and token heuristics; prompt user to confirm before submit.
4. Create Groq Batch jobs per file with `completion_window = BATCH_WINDOW`.
5. Write/update `manifest.json` with `batch_id`, timestamps, and initial statuses.
6. Optionally attach metadata like `namespace`, `part`, and `experiment` tags.

---

## Collection Flow (cron-friendly, no polling loop)

1. Read `manifest.json` and pick parts not yet finalized.
2. For each `batch_id`, query status (supports multi-id per request per docs) and update manifest.
3. If completed, download output file once, parse JSONL results:
   - Write one JSON file per message to `data/payloads/{batch_id}/{custom_id}.json` (raw response object)
   - Update the corresponding `requests` entries: `status`, `processed_at`, and `retrieved_file`
4. Run hooks:
   - `onFirstRetrieve(result, context)` — only if `retrieved_file` was null before this run
   - `onEveryRetrieve(result, context)` — always
5. If a batch expired, print it in the summary; user can run `resubmit` to retry unprocessed items.

Hook context includes `{ namespace, batchId, customId, manifestPath }`.

---

## Resubmission Flow

- Scan `manifest.json` for `requests` with `failed|expired` and not yet `processed_at`.
- Stage those lines into new `payload-N.jsonl` parts and submit as a new set of Batch jobs.
- Append to `parts[]` and keep a consistent history.

---

## Safety and Cost Controls

- Before any submission, display estimated cost and require explicit confirmation.
- No rate limiting is enforced by the tool for Batch API; rely on Groq batch limits.
- `collect --delete-remote` optionally deletes remote files after successful retrieval.
- Never re-download outputs that are already present locally.

---

## Example Hook Signatures

```ts
// hooks/onFirstRetrieve.ts
export async function onFirstRetrieve(
  result: unknown,
  context: {
    namespace: string;
    batchId: string;
    customId: string;
    manifestPath: string;
  }
) {
  // Example: write to console; users can replace with DB/S3 export, etc.
}

// hooks/onEveryRetrieve.ts
export async function onEveryRetrieve(
  result: unknown,
  context: {
    namespace: string;
    batchId: string;
    customId: string;
    manifestPath: string;
  }
) {
  // Example: no-op, or dedup logic by embedding similarity
}
```

---

## Implementation Milestones

1. Scaffolding
   - Create folders: `data/preprocessing`, `data/payloads`, `data/eval`, `hooks`
   - Add `.env.example`, doc files, MIT license confirmation
2. Config + Key Loader
   - Utility to load `.env` into config object; `--api-key` override
3. CLI Shell
   - Command parsing, global flags, structured logging, JSON output option
4. Test + Eval
   - Sync completions runner; judge scoring; markdown leaderboard
5. Generation Helper
   - Helper to serialize JSON array inputs into Groq-compliant JSONL with `custom_id`
6. Submission
   - Chunking, cost estimation, batch creation, manifest update
7. Collection
   - Multi-batch status checks, output download, per-message file writing, hooks
8. Resubmission
   - Expired/failed requests regrouping and re-sending
9. Polish
   - Docs, examples, validations, errors, verbose logs

---

## Future Enhancements

- Audio endpoints support
- Remote storage adapters (S3, databases)
- More robust pricing estimation (tokenization heuristics per model)
- Retry strategies and partial-failure analytics
