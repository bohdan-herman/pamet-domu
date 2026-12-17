import { describe, expect, it } from "vitest";
import { SignUpInput } from "@/features/auth/schemas";

const base = { name: "Jana", password: "correct horse battery" };

describe("SignUpInput", () => {
  it("accepts an ordinary address", () => {
    expect(SignUpInput.safeParse({ ...base, email: "Jana@Example.cz" }).success).toBe(true);
  });

  it("refuses the demo's reserved domain, whatever the case (security review L5)", () => {
    expect(SignUpInput.safeParse({ ...base, email: "marek.template@demo.invalid" }).success).toBe(
      false,
    );
    expect(SignUpInput.safeParse({ ...base, email: "JANA.X@DEMO.INVALID" }).success).toBe(false);
  });
});
