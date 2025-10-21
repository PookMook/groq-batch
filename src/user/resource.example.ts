export const prices = ["free", "cheap", "costly"] as const;
export const roomSizes = [] as const;
export const careLevels = [] as const;
export const wellnessDimensions = [] as const;
export const timesOfDay = [] as const;
export const programTypes = [] as const;
export const staffingOptions = [] as const;
export const month = "december" as const;

// Curated hobby pool to sample from; expand as desired
export const hobbyPool = "".split(", ");

export const SYSTEM_PROMPT = `You create structured activity plans for retirement communities and must return EXACTLY one JSON object—no prose, no markdown, no backticks—just JSON that strictly conforms to the schema below.
`;
