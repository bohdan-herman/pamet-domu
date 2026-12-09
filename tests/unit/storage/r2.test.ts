import { describe, expect, it } from "vitest";
import { documentKey } from "@/server/storage/keys";
import { parseRange, r2Origin } from "@/server/storage/r2";

const B = "0b9a4c8e-3f12-4a7e-9d61-2c5b8e7f1a30";
const D = "7d2e6f10-5a4b-4c3d-8e9f-0a1b2c3d4e5f";

describe("documentKey (ADR 0007)", () => {
  it("is made of ids only", () => {
    expect(documentKey(B, D, 1)).toBe(`b/${B}/d/${D}/v1.pdf`);
  });

  it("refuses anything that is not an id or a version", () => {
    expect(() => documentKey("../etc", D, 1)).toThrow();
    expect(() => documentKey(B, "Jana Nováková", 1)).toThrow();
    expect(() => documentKey(B, D, 0)).toThrow();
  });
});

describe("r2Origin", () => {
  it("names the EU jurisdiction endpoint when the bucket is in the EU", () => {
    expect(r2Origin({ accountId: "abc", jurisdiction: "eu" })).toBe(
      "https://abc.eu.r2.cloudflarestorage.com",
    );
    expect(r2Origin({ accountId: "abc", jurisdiction: "default" })).toBe(
      "https://abc.r2.cloudflarestorage.com",
    );
  });
});

describe("parseRange", () => {
  it("returns null without a header", () => {
    expect(parseRange(null, 100)).toBeNull();
  });

  it.each([
    ["bytes=0-9", { offset: 0, length: 10 }],
    ["bytes=90-", { offset: 90, length: 10 }],
    ["bytes=90-500", { offset: 90, length: 10 }],
    ["bytes=-20", { offset: 80, length: 20 }],
    ["bytes=-500", { offset: 0, length: 100 }],
  ])("%s of 100 bytes", (header, range) => {
    expect(parseRange(header, 100)).toEqual(range);
  });

  it.each(["bytes=100-", "bytes=5-4", "bytes=-0", "bytes=-", "bytes=0-1,5-6", "items=0-1"])(
    "%s is not satisfiable",
    (header) => {
      expect(parseRange(header, 100)).toBe("invalid");
    },
  );
});
