import "server-only";
import { z } from "zod";

/**
 * The Postgres error behind a Prisma error (driver adapters put it under
 * meta.driverAdapterError.cause). The data layer maps SQLSTATEs and the
 * hints our functions raise (e.g. `last_board_member`) to result codes.
 */
const PrismaDriverError = z.object({
  meta: z.object({
    driverAdapterError: z.object({
      cause: z.object({ originalCode: z.string().optional(), hint: z.string().optional() }),
    }),
  }),
});

export interface DbErrorInfo {
  sqlState?: string;
  hint?: string;
}

export function dbErrorInfo(error: unknown): DbErrorInfo {
  const parsed = PrismaDriverError.safeParse(error);
  if (!parsed.success) return {};
  const { originalCode, hint } = parsed.data.meta.driverAdapterError.cause;
  return { sqlState: originalCode, hint };
}

export const SQLSTATE = {
  raised: "P0001", // raise exception in our functions and triggers
  insufficientPrivilege: "42501", // no grant, or a row-level security check
  uniqueViolation: "23505",
  foreignKeyViolation: "23503",
} as const;
