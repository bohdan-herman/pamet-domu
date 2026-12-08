-- Identity tables for Better Auth (ADR 0006), reachable only by auth_svc
-- (ADR 0004 § 8): app_user has no privilege on them, and RLS admits auth_svc
-- alone. Column names follow Better Auth 1.7's core schema; ids come from
-- gen_random_uuid() (advanced.database.generateId = "uuid").

-- ─── updated_at for writes that bypass Prisma (security-definer functions) ──
create function app_private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ─── Tables ────────────────────────────────────────────────────────────────
CREATE TABLE "auth_users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "auth_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "account_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "id_token" TEXT,
    "access_token_expires_at" TIMESTAMPTZ(6),
    "refresh_token_expires_at" TIMESTAMPTZ(6),
    "scope" TEXT,
    "password" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_accounts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "auth_verifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_verifications_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "auth_users_email_key" ON "auth_users"("email");
CREATE UNIQUE INDEX "auth_sessions_token_key" ON "auth_sessions"("token");
CREATE INDEX "auth_sessions_user_id_idx" ON "auth_sessions"("user_id");
CREATE INDEX "auth_accounts_user_id_idx" ON "auth_accounts"("user_id");
CREATE UNIQUE INDEX "auth_accounts_provider_id_account_id_key" ON "auth_accounts"("provider_id", "account_id");
CREATE INDEX "auth_verifications_identifier_idx" ON "auth_verifications"("identifier");

ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_accounts" ADD CONSTRAINT "auth_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

create trigger set_updated_at before update on public.auth_users
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.auth_sessions
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.auth_accounts
  for each row execute function app_private.set_updated_at();
create trigger set_updated_at before update on public.auth_verifications
  for each row execute function app_private.set_updated_at();

-- ─── RLS: enabled and forced; only auth_svc has a policy ───────────────────
alter table public.auth_users enable row level security;
alter table public.auth_users force row level security;
alter table public.auth_sessions enable row level security;
alter table public.auth_sessions force row level security;
alter table public.auth_accounts enable row level security;
alter table public.auth_accounts force row level security;
alter table public.auth_verifications enable row level security;
alter table public.auth_verifications force row level security;

create policy auth_users_svc on public.auth_users for all to auth_svc using (true) with check (true);
create policy auth_sessions_svc on public.auth_sessions for all to auth_svc using (true) with check (true);
create policy auth_accounts_svc on public.auth_accounts for all to auth_svc using (true) with check (true);
create policy auth_verifications_svc on public.auth_verifications for all to auth_svc using (true) with check (true);

grant select, insert, update, delete on
  public.auth_users, public.auth_sessions, public.auth_accounts, public.auth_verifications
to auth_svc;

-- Prisma's migration history lives in public too. Only the owner (which
-- bypasses RLS: superuser locally, BYPASSRLS on Neon) touches it; forcing RLS
-- keeps "every table in public has forced RLS" true without an exception.
alter table public._prisma_migrations enable row level security;
alter table public._prisma_migrations force row level security;
