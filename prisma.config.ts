import { defineConfig } from "prisma/config";
import { LOCAL_OWNER_URL } from "./scripts/lib/db-admin.ts";

// Prisma Migrate is the only tool that connects as the database owner
// (ADR 0005). The Worker never reads this file. Without DATABASE_URL_OWNER the
// commands target the local Docker database (docker-compose.yml), never a
// cloud branch.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL_OWNER || LOCAL_OWNER_URL },
});
