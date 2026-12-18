import { describe, expect, it } from "vitest";
import { stubTitle } from "@/server/chat/stub-model";

describe("stubTitle (design review M8, p-5)", () => {
  it("writes the page as s. in Czech and leaves English alone", () => {
    expect(stubTitle("cs", "Stanovy · Čl. 14 · p. 2 (superseded)")).toBe(
      "Stanovy · Čl. 14 · s. 2 (nahrazeno)",
    );
    expect(stubTitle("en", "Stanovy · p. 5")).toBe("Stanovy · p. 5");
  });
});
