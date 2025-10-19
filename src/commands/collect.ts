import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type AppConfig } from "../lib/config.ts";
import { readManifest, writeManifest } from "../lib/manifest.ts";
import { retrieveFile } from "../lib/groq.ts";

async function readBlobAsText(blob: Blob): Promise<string> {
  const buf = Buffer.from(await blob.arrayBuffer());
  return buf.toString("utf8");
}

export async function runCollect(args: string[], cfg: AppConfig) {
  if (!cfg.apiKey)
    throw new Error("GROQ_API_KEY missing; set in .env or use --api-key");
  const nsIdx = args.indexOf("--namespace");
  const ns = nsIdx >= 0 ? args[nsIdx + 1] : null;
  if (!ns) throw new Error("--namespace is required");
  const manifest = readManifest(ns);
  if (!manifest) throw new Error("manifest.json not found");

  const deleteRemote = args.includes("--delete-remote");

  const outputsDir = join(process.cwd(), "data", "payloads");
  if (!existsSync(outputsDir)) mkdirSync(outputsDir, { recursive: true });

  const summary: { completed: string[]; expired: string[] } = {
    completed: [],
    expired: [],
  };

  for (const part of manifest.parts) {
    if (!part.batch_id) continue;
    if (part.status === "completed" && part.output_file_id) {
      // Pull once per batch_id; write per-message files
      const batchDir = join(outputsDir, part.batch_id);
      if (!existsSync(batchDir)) mkdirSync(batchDir, { recursive: true });

      const blob = await retrieveFile({
        apiKey: cfg.apiKey,
        fileId: part.output_file_id,
      });
      const text = await readBlobAsText(blob);
      const lines = text.split("\n").filter(Boolean);
      for (const line of lines) {
        try {
          const obj = JSON.parse(line);
          const customId: string | undefined =
            obj?.custom_id ?? obj?.request?.custom_id;
          if (!customId) continue;
          const outPath = join(batchDir, `${customId}.json`);
          const existed = existsSync(outPath);
          if (!existed)
            writeFileSync(outPath, JSON.stringify(obj, null, 2) + "\n", "utf8");

          // Update manifest for this request
          const req = manifest.requests.find((r) => r.custom_id === customId);
          if (req) {
            if (!req.retrieved_file) {
              // First retrieve hook placeholder (example)
              // import user hook if present
              try {
                const mod = await import(
                  `${process.cwd()}/hooks/onFirstRetrieve.ts`
                ).catch(() => null);
                if (mod?.onFirstRetrieve)
                  await mod.onFirstRetrieve(obj, {
                    namespace: ns,
                    batchId: part.batch_id!,
                    customId,
                    manifestPath: "",
                  });
              } catch {}
            }
            // Every retrieve hook placeholder
            try {
              const mod2 = await import(
                `${process.cwd()}/hooks/onEveryRetrieve.ts`
              ).catch(() => null);
              if (mod2?.onEveryRetrieve)
                await mod2.onEveryRetrieve(obj, {
                  namespace: ns,
                  batchId: part.batch_id!,
                  customId,
                  manifestPath: "",
                });
            } catch {}

            req.status = "completed";
            req.processed_at = Math.floor(Date.now() / 1000);
            req.retrieved_file = join(
              "data",
              "payloads",
              part.batch_id!,
              `${customId}.json`
            );
          }
        } catch {}
      }
      summary.completed.push(part.batch_id);
      // Optionally delete remote - not implemented here; placeholder for future
      if (deleteRemote) {
        // Could call file delete endpoint when available/desired
      }
    } else if (part.status === "expired") {
      summary.expired.push(part.batch_id);
    }
  }

  writeManifest(ns, manifest);
  console.log(JSON.stringify({ namespace: ns, summary }, null, 2));
}
