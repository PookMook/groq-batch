import { generate } from "./generate";

export type TestPrompt = {
  name: string;
  system?: string;
  user: string;
};

// Users should edit this list to add/remove prompts for sync testing.
export function getTestPrompts(): TestPrompt[] {
  const prompts = generate(5);
  return prompts.map((p) => ({
    name: p.custom_id,
    system: p.system,
    user: p.user,
  }));
}
