// Better Auth on the auth_svc connection (ADR 0006): UUID ids from Postgres,
// the profile trigger, generic sign-in errors, sessions that live in the
// database and die on sign-out. Runs the real library and Prisma adapter.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createAuth } from "@/server/auth/better-auth";
import { createDb } from "@/server/db/client";
import { ownerQuery, testDb } from "../support/db";

const db = createDb(testDb().authUrl, { max: 2, maxUses: Number.POSITIVE_INFINITY });
const auth = createAuth({ db, secret: "t".repeat(32), baseURL: "http://localhost:8792" });
afterAll(() => db.$disconnect());

const password = "correct horse battery";
const cookieFrom = (headers: Headers) => (headers.get("set-cookie") ?? "").split(";")[0] ?? "";

describe("Better Auth on auth_svc", () => {
  it("signs up with a database UUID, a scrypt hash and a profile copy", async () => {
    const email = `${randomUUID()}@test.invalid`;
    const { headers, response } = await auth.api.signUpEmail({
      body: { name: "Jana Vlčková", email, password },
      returnHeaders: true,
    });
    const userId = response.user.id;
    expect(userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(cookieFrom(headers)).toMatch(/^pd\.session_token=/);
    expect(
      await ownerQuery(`select display_name, email from profiles where id = $1`, [userId]),
    ).toEqual([{ display_name: "Jana Vlčková", email }]);
    const [account] = await ownerQuery<{ provider_id: string; password: string }>(
      `select provider_id, password from auth_accounts where user_id = $1`,
      [userId],
    );
    expect(account?.provider_id).toBe("credential");
    expect(account?.password).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/); // salt:scrypt(N=16384, r=16)
    expect(account?.password).not.toContain(password);
  });

  it("answers a wrong password and an unknown e-mail with the same error", async () => {
    const email = `${randomUUID()}@test.invalid`;
    await auth.api.signUpEmail({ body: { name: "X", email, password } });
    const attempt = (body: { email: string; password: string }) =>
      auth.api.signInEmail({ body }).then(
        () => "signed in",
        (error: { status?: string; body?: { code?: string } }) =>
          `${error.status}:${error.body?.code}`,
      );
    const wrong = await attempt({ email, password: "wrong password!" });
    const unknown = await attempt({ email: `${randomUUID()}@test.invalid`, password });
    expect(wrong).toBe("UNAUTHORIZED:INVALID_EMAIL_OR_PASSWORD");
    expect(unknown).toBe(wrong);
  });

  it("validates the session against the database and deletes it on sign-out", async () => {
    const email = `${randomUUID()}@test.invalid`;
    await auth.api.signUpEmail({ body: { name: "Y", email, password } });
    const { headers } = await auth.api.signInEmail({
      body: { email, password },
      returnHeaders: true,
    });
    const cookie = new Headers({ cookie: cookieFrom(headers) });

    expect((await auth.api.getSession({ headers: cookie }))?.user.email).toBe(email);
    await auth.api.signOut({ headers: cookie });
    expect(await auth.api.getSession({ headers: cookie })).toBeNull();
  });

  it("refuses a password shorter than the policy", async () => {
    await expect(
      auth.api.signUpEmail({
        body: { name: "Z", email: `${randomUUID()}@test.invalid`, password: "short" },
      }),
    ).rejects.toMatchObject({ body: { code: "PASSWORD_TOO_SHORT" } });
  });
});
