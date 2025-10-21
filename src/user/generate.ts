import {
  hobbyPool,
  careLevels,
  roomSizes,
  wellnessDimensions,
  timesOfDay,
  programTypes,
  staffingOptions,
  month,
  prices,
  SYSTEM_PROMPT,
} from "./resource";

export function generate(count = 100): {
  custom_id: string;
  system: string;
  user: string;
}[] {
  function randomChoice<T>(arr: readonly [T, ...T[]]): T {
    const idx = Math.floor(Math.random() * arr.length);
    return arr[idx]!;
  }

  function randomInt(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function pickHobbies(): string[] {
    const count = randomInt(1, 3);
    const shuffled = [...hobbyPool].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, count);
  }

  const seen = new Set<string>();
  const requests: any[] = [];
  const maxAttempts = count * 10;
  let attempts = 0;

  while (requests.length < count && attempts < maxAttempts) {
    attempts++;
    const price = randomChoice(prices);
    const roomSize = randomChoice(roomSizes);
    const careLevel = randomChoice(careLevels);
    const wellnessDimension = randomChoice(wellnessDimensions);
    const timeOfDay = randomChoice(timesOfDay);
    const secretlyPhysical = Math.random() < 0.5;
    const programType = randomChoice(programTypes);
    const staffing = randomChoice(staffingOptions);
    const hobbies = pickHobbies();

    const key = [
      price,
      roomSize,
      careLevel,
      month,
      wellnessDimension,
      timeOfDay,
      secretlyPhysical ? "sp" : "nsp",
      programType,
      staffing,
      hobbies[0],
    ].join("|");

    if (seen.has(key)) continue;
    seen.add(key);
    const userPrompt =
      `Design an entirely new activity. Requirements: price is ${price}; room size is ${roomSize}; ` +
      `care level is ${careLevel}; month is ${month}; wellness dimension is ${wellnessDimension}; ` +
      `time of day is ${timeOfDay}; program type is ${programType}; staffing is ${staffing}; ` +
      `${
        secretlyPhysical
          ? "it is secretly physical"
          : "it is not secretly physical"
      }; ` +
      `relate it to the following hobbies: ${hobbies.join(", ")}.`;

    requests.push({
      custom_id: key,
      system: SYSTEM_PROMPT,
      user: userPrompt,
    });
    if (requests.length >= count) break;
  }

  return requests;
}
