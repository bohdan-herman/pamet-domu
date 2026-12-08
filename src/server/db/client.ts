import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

export type Db = PrismaClient;

export interface PoolOptions {
  /** Connections per client. Workers allow six open sockets per invocation. */
  max?: number;
  /**
   * Uses per connection before it is closed. 1 in the Worker: a connection
   * must never outlive the request that opened it (OpenNext DB guide).
   */
  maxUses?: number;
}

/** A new client per request (ADR 0003); never a module-scope pool. */
export function createDb(connectionString: string, pool: PoolOptions = {}): Db {
  const adapter = new PrismaPg({
    connectionString,
    max: pool.max ?? 5,
    maxUses: pool.maxUses ?? 1,
  });
  return new PrismaClient({ adapter });
}
