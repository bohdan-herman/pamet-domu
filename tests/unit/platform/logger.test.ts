import { describe, expect, it } from "vitest";
import { createLogger, redact, scrubString, serializeError } from "@/server/platform/logger";

function capture() {
  const lines: { line: Record<string, unknown>; level: string }[] = [];
  const sink = (line: string, level: string) => lines.push({ line: JSON.parse(line), level });
  return { lines, sink };
}

describe("createLogger", () => {
  it("writes one JSON line with level, message, time and fields", () => {
    const { lines, sink } = capture();
    createLogger({ requestId: "r1" }, sink).info("request", { status: 200, durationMs: 12 });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe("info");
    expect(lines[0]?.line).toMatchObject({
      level: "info",
      msg: "request",
      requestId: "r1",
      status: 200,
    });
    expect(Date.parse(String(lines[0]?.line.time))).not.toBeNaN();
  });

  it("merges child fields over the parent's", () => {
    const { lines, sink } = capture();
    createLogger({ a: 1, b: 1 }, sink).child({ b: 2, userHash: "abc" }).warn("x");
    expect(lines[0]?.line).toMatchObject({ a: 1, b: 2, userHash: "abc", level: "warn" });
  });

  it("redacts denylisted fields at any depth and in any case style", () => {
    const { lines, sink } = capture();
    createLogger({}, sink).error("x", {
      email: "jana@example.cz",
      nested: { Authorization: "Bearer abc", "set-cookie": "s=1", question: "Kdo dluží?" },
      list: [{ access_token: "t" }],
    });
    expect(lines[0]?.line).toMatchObject({
      email: "[redacted]",
      nested: { Authorization: "[redacted]", "set-cookie": "[redacted]", question: "[redacted]" },
      list: [{ access_token: "[redacted]" }],
    });
  });
});

describe("scrubString", () => {
  it("removes e-mails, bearer tokens, JWTs and URL credentials from free text", () => {
    const out = scrubString(
      "user jana.vlckova@example.cz sent Bearer abc.DEF-123 with eyJhbGciOi.eyJzdWIiOi.sig " +
        "to postgresql://app_user:s3cret@db.example.com/neondb, password=hunter2; api_key: k-123",
    );
    expect(out).not.toMatch(/jana|abc\.DEF|eyJhbGciOi|s3cret|hunter2|k-123/);
    expect(out).toContain("[email]");
    expect(out).toContain("Bearer [redacted]");
    expect(out).toContain("[jwt]");
    expect(out).toContain("postgresql://[redacted]@db.example.com/neondb");
  });
});

describe("redact", () => {
  it("serialises errors without stacks and keeps Postgres codes", () => {
    const error = Object.assign(new Error("duplicate key for jana@example.cz"), { code: "23505" });
    expect(redact({ error })).toEqual({
      error: { name: "Error", message: "duplicate key for [email]", code: "23505" },
    });
    expect(serializeError(new TypeError("x"))).toEqual({ name: "TypeError", message: "x" });
  });

  it("truncates deep structures", () => {
    const deep = { a: { b: { c: { d: { e: { f: 1 } } } } } };
    expect(JSON.stringify(redact(deep))).toContain("[truncated]");
  });

  it("passes numbers, booleans and null through", () => {
    expect(redact({ n: 1, b: true, z: null })).toEqual({ n: 1, b: true, z: null });
  });
});
