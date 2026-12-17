import { describe, expect, it } from "vitest";
import { goTarget } from "@/components/nav-keys";

describe("goTarget (g-navigation, design review M8 m-13)", () => {
  const base = "/cs/b/x";

  it("maps the second key of a g sequence to a page", () => {
    expect(goTarget(base, "h", false)).toBe("/cs/b/x");
    expect(goTarget(base, "d", false)).toBe("/cs/b/x/documents");
    expect(goTarget(base, "t", false)).toBe("/cs/b/x/deadlines");
    expect(goTarget(base, "i", true)).toBe("/cs/b/x/inbox");
  });

  it("keeps review for the board and ignores unknown keys", () => {
    expect(goTarget(base, "r", true)).toBe("/cs/b/x/review");
    expect(goTarget(base, "r", false)).toBeNull();
    expect(goTarget(base, "q", true)).toBeNull();
  });
});
