import { describe, expect, it } from "vitest";
import {
  generateInviteCode,
  INVITE_ALPHABET,
  INVITE_CODE_PATTERN,
  normalizeInviteCode,
} from "@/lib/invite-code";

describe("invite codes", () => {
  it("use 32 unambiguous symbols: 60 bits in 12 characters", () => {
    expect(new Set(INVITE_ALPHABET).size).toBe(32);
    expect(INVITE_ALPHABET).not.toMatch(/[IO01]/);
    for (let i = 0; i < 200; i++) expect(generateInviteCode()).toMatch(INVITE_CODE_PATTERN);
  });

  it("map every byte value onto the alphabet without bias", () => {
    const all = generateInviteCode(() => Uint8Array.from({ length: 12 }, (_, i) => i * 32 + i));
    expect(all).toBe("ABCD-EFGH-JKLM");
    expect(generateInviteCode(() => new Uint8Array(12).fill(255))).toBe("9999-9999-9999");
  });

  it("normalise what people type or scan, and refuse anything else", () => {
    expect(normalizeInviteCode(" k7mp 2qxr-9fta ")).toBe("K7MP-2QXR-9FTA");
    expect(normalizeInviteCode("K7MP2QXR9FTA")).toBe("K7MP-2QXR-9FTA");
    expect(normalizeInviteCode("K7MP-2QXR-9FT")).toBeNull(); // too short
    expect(normalizeInviteCode("K7MP-2QXR-9FT0")).toBeNull(); // 0 is not in the alphabet
    expect(normalizeInviteCode("'; drop table--")).toBeNull();
  });
});
