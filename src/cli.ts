#!/usr/bin/env bun
import { loadConfig } from "./lib/config.ts";
import { ensureDirs } from "./lib/fs.ts";
import { runGenerate } from "./commands/generate.ts";
import { runSend } from "./commands/send.ts";
import { runStatus } from "./commands/status.ts";
import { runCollect } from "./commands/collect.ts";
import { runResubmit } from "./commands/resubmit.ts";
import { runTest } from "./commands/test.ts";

type CommandHandler = (
  args: string[],
  cfg: Awaited<ReturnType<typeof loadConfig>>
) => Promise<void>;

const commands: Record<string, CommandHandler> = {
  async init(_args, _cfg) {
    await ensureDirs();
    console.log("Initialized data and hooks directories. Created if missing.");
  },
  async keys(_args, cfg) {
    const redactedKey = cfg.apiKey
      ? cfg.apiKey.slice(0, 4) + "..."
      : "<missing>";
    console.log(
      JSON.stringify(
        {
          apiKey: redactedKey,
          batchWindow: cfg.batchWindow,
          batchChunkSize: cfg.batchChunkSize,
          testModels: cfg.testModels,
          evalJudgeModel: cfg.evalJudgeModel,
          evalRubric: cfg.evalRubric,
          evalScoreMax: cfg.evalScoreMax,
          evalTemperature: cfg.evalTemperature,
        },
        null,
        2
      )
    );
  },
  async generate(args, cfg) {
    await runGenerate(args, cfg);
  },
  async test(args, cfg) {
    await runTest(args, cfg);
  },
  async send(args, cfg) {
    await runSend(args, cfg);
  },
  async status(args, cfg) {
    await runStatus(args, cfg);
  },
  async collect(args, cfg) {
    await runCollect(args, cfg);
  },
  async resubmit(args, cfg) {
    await runResubmit(args, cfg);
  },
};

async function main() {
  const [, , cmd, ...args] = process.argv;
  const cfg = await loadConfig(args);
  const handler = commands[cmd ?? ""];
  if (!handler) {
    console.error(
      "Usage: bun run src/cli.ts <init|keys|generate|test|send|status|collect|resubmit> [args]"
    );
    process.exit(1);
  }
  await handler(args, cfg);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
