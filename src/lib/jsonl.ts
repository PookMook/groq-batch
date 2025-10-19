import { writeFileSync } from "node:fs";

export function toJsonl(lines: unknown[]): string {
  return lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
}

export function writeJsonl(path: string, lines: unknown[]) {
  writeFileSync(path, toJsonl(lines), "utf8");
}
