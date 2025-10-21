export type CreateBatchResponse = {
  id: string;
};

export async function createBatch(opts: {
  apiKey: string;
  inputFileId: string;
  completionWindow: string; // e.g., "24h"
  endpoint: "/v1/chat/completions";
  metadata?: Record<string, unknown>;
}): Promise<CreateBatchResponse> {
  const res = await fetch("https://api.groq.com/openai/v1/batches", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${opts.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      input_file_id: opts.inputFileId,
      endpoint: opts.endpoint,
      completion_window: opts.completionWindow,
      metadata: opts.metadata ?? undefined,
    }),
  });
  if (!res.ok)
    throw new Error(`createBatch failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as CreateBatchResponse;
}

export async function uploadFile(opts: {
  apiKey: string;
  filename: string;
  content: Blob;
}): Promise<{ id: string }> {
  const form = new FormData();
  form.append("purpose", "batch");
  form.append("file", opts.content, opts.filename);
  const res = await fetch("https://api.groq.com/openai/v1/files", {
    method: "POST",
    headers: { Authorization: `Bearer ${opts.apiKey}` },
    body: form,
  });
  if (!res.ok)
    throw new Error(`uploadFile failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as { id: string };
}

export async function listBatches(opts: {
  apiKey: string;
  ids?: string[];
  cursor?: string;
}): Promise<any> {
  const url = new URL("https://api.groq.com/openai/v1/batches");
  if (opts.ids && opts.ids.length)
    opts.ids.forEach((id) => url.searchParams.append("id", id));
  if (opts.cursor) url.searchParams.set("cursor", opts.cursor);
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${opts.apiKey}` },
  });
  if (!res.ok)
    throw new Error(`listBatches failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export async function retrieveFile(opts: {
  apiKey: string;
  fileId: string;
}): Promise<string> {
  const res = await fetch(
    `https://api.groq.com/openai/v1/files/${opts.fileId}/content`,
    {
      headers: { Authorization: `Bearer ${opts.apiKey}` },
    }
  );
  if (!res.ok)
    throw new Error(`retrieveFile failed: ${res.status} ${await res.text()}`);
  // Return text content to avoid depending on DOM Blob types in Node/Bun typings
  const ab = await res.arrayBuffer();
  return Buffer.from(ab).toString("utf8");
}

export async function chatCompletions(opts: {
  apiKey: string;
  model: string;
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  max_tokens?: number;
  // When provided, enables JSON mode in compatible models
  response_format?: { type: "json_object" } | { type: "text" };
  // If false, do not merge reasoning with content (use content only)
  combineReasoning?: boolean;
  // Optional deterministic seed if the backend supports it
  seed?: number;
}): Promise<{ content: string; raw: any }> {
  const { default: Groq } = await import("groq-sdk");
  const groq = new (Groq as any)({ apiKey: opts.apiKey });
  const resp = await groq.chat.completions.create({
    model: opts.model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.7,
    max_tokens: opts.max_tokens ?? 512,
    response_format: opts.response_format,
    seed: opts.seed,
    stream: false,
  });
  const message = resp?.choices?.[0]?.message;
  // Handle both regular and reasoning models (reasoning models use "reasoning" field)
  const content = message?.content ?? "";
  const reasoning = message?.reasoning ?? "";
  // Combine reasoning and content; some models only populate one field
  const fullResponse =
    opts.combineReasoning === false
      ? content
      : reasoning
      ? `${reasoning}${content}`
      : content;
  return { content: fullResponse, raw: resp };
}
