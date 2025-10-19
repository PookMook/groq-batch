export type TestPrompt = {
  name: string;
  system?: string;
  user: string;
};

// Users should edit this list to add/remove prompts for sync testing.
export function getTestPrompts(): TestPrompt[] {
  return [
    {
      name: "chair-yoga",
      system:
        "You are a helpful assistant that writes precise, structured activity plans.",
      user: "Design a clear, step-by-step chair yoga plan for independent residents (30m), including materials, setup, facilitation, safety, adaptations, and outcomes.",
    },
    {
      name: "watercolor-workshop",
      system:
        "You are a helpful assistant that writes precise, structured activity plans.",
      user: "Create a watercolor workshop plan (45m) for assisted living: list materials, setup, step flow, safety, accessibility, and measurable outcomes.",
    },
  ];
}
