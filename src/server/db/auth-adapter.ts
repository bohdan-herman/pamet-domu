import "server-only";
import { prismaAdapter } from "better-auth/adapters/prisma";
import type { Db } from "./client";

/** Better Auth's database adapter over the auth_svc Prisma client (ADR 0006). */
export const authAdapter = (db: Db) => prismaAdapter(db, { provider: "postgresql" });
