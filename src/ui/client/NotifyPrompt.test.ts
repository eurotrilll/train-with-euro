import { describe, expect, it } from "vitest";
import { shouldAsk } from "./NotifyPrompt";

describe("when to ask for notifications", () => {
  const day = 864e5, now = 1_800_000_000_000;
  it("asks right away, once more a week after 'Maybe later', then never", () => {
    expect(shouldAsk({ count: 0, last: 0 }, now)).toBe(true);
    expect(shouldAsk({ count: 1, last: now - 3 * day }, now)).toBe(false);
    expect(shouldAsk({ count: 1, last: now - 7 * day }, now)).toBe(true);
    expect(shouldAsk({ count: 2, last: now - 90 * day }, now)).toBe(false);
  });
});
