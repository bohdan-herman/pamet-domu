import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { after } from "next/server";
import { PrismaClient } from "@/generated/prisma/client";

export type Db = PrismaClient;

export interface PoolOptions {
  /** Connections per client. Workers allow six open sockets per invocation. */
  max?: number;
  /** Uses per connection before it is closed; unbounded by default. */
  maxUses?: number;
}

/** A new client with its own pool (ADR 0003); never a module-scope pool. */
export function createDb(connectionString: string, pool: PoolOptions = {}): Db {
  const adapter = new PrismaPg({
    connectionString,
    max: pool.max ?? 5,
    ...(pool.maxUses === undefined ? {} : { maxUses: pool.maxUses }),
  });
  return new PrismaClient({ adapter });
}

/**
 * The client of one request. Its connections are reused by every
 * transaction of the request (each new one costs a TLS and SCRAM handshake
 * with the Neon pooler: ≈ 100 ms wall and tens of ms CPU on preview) and are
 * closed once the response is sent, so none outlives the request that opened
 * it (OpenNext database guide). Call it once per request (React cache).
 */
export function createRequestDb(connectionString: string): Db {
  const db = createDb(connectionString);
  after(() => db.$disconnect());
  return db;
}
