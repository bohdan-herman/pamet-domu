import { describe, expect, it } from "vitest";
import {
  CreateUploadInput,
  DriveSearch,
  SetPublishedInput,
  SetVisibilityInput,
} from "@/features/documents/schemas";
import { PDF_MAX_BYTES } from "@/lib/pdf-file";

const B = "0b9a4c8e-3f12-4a7e-9d61-2c5b8e7f1a30";
const D = "7d2e6f10-5a4b-4c3d-8e9f-0a1b2c3d4e5f";
const U = "5c4b3a29-1817-4615-9413-121110090807";

const upload = {
  buildingId: B,
  fileName: "Stanovy 2024.pdf",
  contentType: "application/pdf",
  sizeBytes: 1024,
  sha256: "a".repeat(64),
  visibility: "owners",
};

describe("CreateUploadInput (TB3 D/T)", () => {
  it("accepts a declared PDF within the limits", () => {
    expect(CreateUploadInput.safeParse(upload).success).toBe(true);
  });

  it.each([
    ["another content type", { contentType: "text/html" }],
    ["an empty file", { sizeBytes: 0 }],
    ["a file over 20 MiB", { sizeBytes: PDF_MAX_BYTES + 1 }],
    ["a malformed hash", { sha256: "A".repeat(64) }],
    ["a unit without the unit audience", { unitId: U }],
    ["the unit audience without a unit", { visibility: "unit" }],
    ["a building that is not an id", { buildingId: "1" }],
  ])("refuses %s", (_, change) => {
    expect(CreateUploadInput.safeParse({ ...upload, ...change }).success).toBe(false);
  });

  it("accepts a letter for one unit", () => {
    expect(CreateUploadInput.safeParse({ ...upload, visibility: "unit", unitId: U }).success).toBe(
      true,
    );
  });
});

describe("SetVisibilityInput and SetPublishedInput", () => {
  it("ties the unit to the unit audience", () => {
    const ref = { buildingId: B, documentId: D };
    expect(SetVisibilityInput.safeParse({ ...ref, visibility: "board" }).success).toBe(true);
    expect(SetVisibilityInput.safeParse({ ...ref, visibility: "unit" }).success).toBe(false);
    expect(SetVisibilityInput.safeParse({ ...ref, visibility: "unit", unitId: U }).success).toBe(
      true,
    );
  });

  it("reads the form's string boolean", () => {
    const ref = { buildingId: B, documentId: D };
    expect(SetPublishedInput.parse({ ...ref, published: "true" }).published).toBe(true);
    expect(SetPublishedInput.parse({ ...ref, published: "false" }).published).toBe(false);
    expect(SetPublishedInput.safeParse({ ...ref, published: "yes" }).success).toBe(false);
  });
});

describe("DriveSearch", () => {
  it("keeps valid filters", () => {
    expect(
      DriveSearch.parse({
        q: " fond oprav ",
        type: "contract",
        year: "2024",
        vis: "unit",
        review: "1",
      }),
    ).toEqual({
      q: "fond oprav",
      type: "contract",
      year: 2024,
      vis: "unit",
      review: "1",
    });
  });

  it("drops malformed ones instead of failing the page", () => {
    expect(
      DriveSearch.parse({
        q: "x".repeat(101),
        type: "secret",
        year: "1066",
        vis: "all",
        review: "yes",
      }),
    ).toEqual({});
  });
});
