// The drive search's pure parts (QA-01…QA-03): the text query folds
// diacritics and keeps letters and digits only; a LIKE pattern matches the
// user's `%`, `_` and `\` literally.
import { describe, expect, it } from "vitest";
import { driveTsQuery } from "@/server/dal/documents";
import { likeLiteral, likeWords } from "@/server/dal/search";

describe("driveTsQuery", () => {
  it("folds case and diacritics and requires every word as a prefix", () => {
    expect(driveTsQuery("Revize VÝTAHU 2019")).toBe("revize:* & vytahu:* & 2019:*");
  });

  it("drops punctuation and operators, so the tsquery is always valid", () => {
    expect(driveTsQuery("kotel & !(plyn) | 'x':*")).toBe("kotel:* & plyn:* & x:*");
    expect(driveTsQuery("%_")).toBe("");
  });

  it("keeps at most eight distinct words", () => {
    expect(driveTsQuery("a a b c d e f g h i j").split(" & ")).toHaveLength(8);
  });
});

describe("likeLiteral", () => {
  it("escapes the LIKE wildcards and the escape character", () => {
    expect(likeLiteral("100%")).toBe("100\\%");
    expect(likeLiteral("sken_2019")).toBe("sken\\_2019");
    expect(likeLiteral("a\\b")).toBe("a\\\\b");
    expect(likeLiteral("výtah")).toBe("výtah");
  });
});

describe("likeWords", () => {
  it("folds, splits on white space, drops repeats and escapes each word (QA-12)", () => {
    expect(likeWords("  Smlouva  VÝTAHU smlouva ")).toEqual(["smlouva", "vytahu"]);
    expect(likeWords("100% k_la")).toEqual(["100\\%", "k\\_la"]);
    expect(likeWords("   ")).toEqual([]);
  });

  it("keeps at most eight words", () => {
    expect(likeWords("a b c d e f g h i j")).toHaveLength(8);
  });
});
