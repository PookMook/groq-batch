## LLM Guide for groq-batch

Purpose: Provide a concise, machine-friendly outline of how to structure data and run workflows for Groq Batch API (chat completions first). Reference: [Groq Batch API docs](https://console.groq.com/docs/batch).

### Environment

- `GROQ_API_KEY` — required
- `BATCH_WINDOW` — default `24h`
- `BATCH_CHUNK_SIZE` — default `500`
- `TEST_MODELS` — CSV of models for sync testing
- `GENERATE_MODEL` — model for generation tasks (falls back to `MODEL` or `CHAT_MODEL` if not set)
- `EVAL_JUDGE_MODEL` — judge model id
- `EVAL_RUBRIC` — rubric text
- `EVAL_SCORE_MAX` — default `100`
- `EVAL_TEMPERATURE` — default `0.7`

Override API key per run with `--api-key`.

### Directories

```
data/
  preprocessing/{date}-{human-name}/
    payload-1.jsonl
    manifest.json
  payloads/{groq_batch_id}/{custom_id}.json
  eval/{namespace}/scoreOutOf{SCORE}-{provider}-{hash}.md
hooks/
  onFirstRetrieve.ts
  onEveryRetrieve.ts
```

### JSONL Lines (submit to /v1/chat/completions)

Each line is a JSON object with the required fields:

```json
{
  "custom_id": "KEY",
  "method": "POST",
  "url": "/v1/chat/completions",
  "body": {
    "model": "MODEL",
    "messages": [
      { "role": "system", "content": "You are a helpful assistant." },
      { "role": "user", "content": "PROMPT" }
    ]
  }
}
```

`custom_id` should encode variables that created the prompt (sortable and unique).

### Manifest (per namespace)

`data/preprocessing/{namespace}/manifest.json` tracks parts (files), batch IDs, and each request.

```json
{
  "namespace": "{namespace}",
  "parts": [
    {
      "part": 1,
      "file": "payload-1.jsonl",
      "batch_id": null,
      "status": "submitted|in_progress|completed|failed|expired"
    }
  ],
  "requests": [
    {
      "custom_id": "KEY",
      "part": 1,
      "status": "queued|completed|failed|expired",
      "processed_at": null,
      "retrieved_file": null
    }
  ]
}
```

### CLI

- `groq-batch init`
- `groq-batch keys`
- `groq-batch test [--models m1,m2] [--namespace name] [--no-judge-raw]` (prompts generated from `src/user/generate.ts` for activity plans). With `--no-judge-raw`, raw evaluator JSON is not saved under `data/eval/{ns}/judge/` and not linked in the report.

### Evaluator Rubric

For stable scoring, set `EVAL_RUBRIC` to a clear, compact rubric. See `docs/llm/rubric-template.md` for a recommended template designed for 0–10 weighted scoring and a 0–100 final integer.

- `groq-batch generate --namespace {ns} --input vars.json`
- `groq-batch send --namespace {ns} [--window 24h] [--chunk-size 500]`
- `groq-batch status --namespace {ns}`
- `groq-batch collect --namespace {ns} [--delete-remote]`
- `groq-batch resubmit --namespace {ns}`

### Workflow Summary

1. Generate an array of variables; render prompts; stage JSONL lines with `custom_id` encoding variables.
2. Save under `data/preprocessing/{namespace}/payload-*.jsonl`. Create/update `manifest.json`.
3. Send: estimate cost → confirm → create Batch jobs → record `batch_id`s in manifest.
4. Collect (cron): check statuses, download outputs once, write `data/payloads/{batch_id}/{custom_id}.json`.
5. Hooks: invoke `onFirstRetrieve` (once) and `onEveryRetrieve` (always) per message.
6. Expired: display; use `resubmit` to retry unprocessed items.
7. Test/Eval: run sync tests over models × prompts; judge with LLM; write leaderboard markdown in `data/eval/{namespace}`.

### Hooks Signatures

```ts
export async function onFirstRetrieve(
  result: unknown,
  context: {
    namespace: string;
    batchId: string;
    customId: string;
    manifestPath: string;
  }
) {}
export async function onEveryRetrieve(
  result: unknown,
  context: {
    namespace: string;
    batchId: string;
    customId: string;
    manifestPath: string;
  }
) {}
```

### Notes

- Local filesystem only; remote writes go in hooks.
- No polling loop; execution is cron-friendly.
- MIT license.
