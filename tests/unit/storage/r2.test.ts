import { describe, expect, it } from "vitest";
import { buildingPrefix, documentKey } from "@/server/storage/keys";
import { deletePrefix, parseRange, r2Origin } from "@/server/storage/r2";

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

describe("buildingPrefix", () => {
  it("is the building's own folder, for a UUID only", () => {
    expect(buildingPrefix(B)).toBe(`b/${B}/`);
    expect(() => buildingPrefix("../x")).toThrow();
  });
});

describe("deletePrefix (M7 demo purge)", () => {
  const PREFIX = "b/0b5c7a4e-4c3e-4f7a-9a59-2d0f3f7f0c11/";

  it("deletes every object under a building prefix, page by page", async () => {
    const deleted: string[][] = [];
    const pages = [
      { objects: [{ key: `${PREFIX}d/1/v1.pdf` }], truncated: true, cursor: "c1" },
      { objects: [{ key: `${PREFIX}d/2/v1.pdf` }], truncated: false },
    ];
    const cursors: (string | undefined)[] = [];
    const bucket = {
      list: async (options: { cursor?: string }) => {
        cursors.push(options.cursor);
        return pages.shift();
      },
      delete: async (keys: string[]) => {
        deleted.push(keys);
      },
    } as unknown as R2Bucket;
    expect(await deletePrefix(bucket, PREFIX)).toBe(2);
    expect(cursors).toEqual([undefined, "c1"]);
    expect(deleted).toEqual([[`${PREFIX}d/1/v1.pdf`], [`${PREFIX}d/2/v1.pdf`]]);
  });

  it("refuses anything but a building prefix", async () => {
    const bucket = {} as R2Bucket;
    await expect(deletePrefix(bucket, "")).rejects.toThrow("not a building prefix");
    await expect(deletePrefix(bucket, "tpl/")).rejects.toThrow("not a building prefix");
    await expect(deletePrefix(bucket, "b/")).rejects.toThrow("not a building prefix");
  });
});
