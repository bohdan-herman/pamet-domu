import { describe, expect, it } from "vitest";
import { dbErrorInfo } from "@/server/db/errors";

describe("dbErrorInfo", () => {
  it("reads the SQLSTATE and hint Prisma's driver adapter keeps in meta", () => {
    const error = Object.assign(new Error("x"), {
      code: "P2039",
      meta: {
        modelName: "Membership",
        driverAdapterError: {
          cause: { originalCode: "P0001", hint: "last_board_member", message: "a building needs…" },
        },
      },
    });
    expect(dbErrorInfo(error)).toEqual({ sqlState: "P0001", hint: "last_board_member" });
  });

  it("returns nothing for errors that are not database errors", () => {
    expect(dbErrorInfo(new Error("network"))).toEqual({});
    expect(dbErrorInfo(null)).toEqual({});
  });
});
