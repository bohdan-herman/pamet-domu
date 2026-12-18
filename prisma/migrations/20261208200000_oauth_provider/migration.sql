-- OAuth 2.1 authorization server for MCP (ADR 0010; M1.7 spike, used in M6):
-- the tables of @better-auth/oauth-provider 1.7.30 and of the jwt() plugin.
-- Like the identity tables they belong to Better Auth alone: RLS enabled and
-- forced, a policy for auth_svc only, no privilege for app_user. Tokens are
-- stored hashed by the plugin; JWKS private keys are encrypted with
-- BETTER_AUTH_SECRET. The Worker uses them only when MCP_OAUTH=on.

-- CreateTable
CREATE TABLE "auth_oauth_clients" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" TEXT NOT NULL,
    "client_secret" TEXT,
    "client_discovery_id" TEXT,
    "disabled" BOOLEAN DEFAULT false,
    "skip_consent" BOOLEAN,
    "enable_end_session" BOOLEAN,
    "subject_type" TEXT,
    "scopes" TEXT[],
    "client_credentials_scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "user_id" UUID,
    "created_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6),
    "name" TEXT,
    "uri" TEXT,
    "icon" TEXT,
    "contacts" TEXT[],
    "tos" TEXT,
    "policy" TEXT,
    "software_id" TEXT,
    "software_version" TEXT,
    "software_statement" TEXT,
    "redirect_uris" TEXT[],
    "post_logout_redirect_uris" TEXT[],
    "backchannel_logout_uri" TEXT,
    "backchannel_logout_session_required" BOOLEAN,
    "token_endpoint_auth_method" TEXT,
    "application_type" TEXT,
    "jwks" TEXT,
    "jwks_uri" TEXT,
    "grant_types" TEXT[],
    "response_types" TEXT[],
    "require_pkce" BOOLEAN,
    "dpop_bound_access_tokens" BOOLEAN DEFAULT false,
    "reference_id" TEXT,
    "metadata" TEXT,

    CONSTRAINT "auth_oauth_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_oauth_resources" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "identifier" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "access_token_ttl" INTEGER,
    "refresh_token_ttl" INTEGER,
    "signing_algorithm" TEXT,
    "signing_key_id" TEXT,
    "allowed_scopes" TEXT[],
    "custom_claims" TEXT,
    "dpop_bound_access_tokens_required" BOOLEAN DEFAULT false,
    "disabled" BOOLEAN DEFAULT false,
    "created_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6),
    "policy_version" INTEGER DEFAULT 1,
    "metadata" TEXT,

    CONSTRAINT "auth_oauth_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_oauth_client_resources" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" TEXT NOT NULL,
    "resource_id" TEXT NOT NULL,
    "metadata" TEXT,
    "created_at" TIMESTAMPTZ(6),

    CONSTRAINT "auth_oauth_client_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_oauth_refresh_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "token" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "session_id" UUID,
    "user_id" UUID NOT NULL,
    "reference_id" TEXT,
    "authorization_code_id" TEXT,
    "resources" TEXT[],
    "requested_user_info_claims" TEXT[],
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked" TIMESTAMPTZ(6),
    "rotated_at" TIMESTAMPTZ(6),
    "rotation_replay_response" TEXT,
    "rotation_replay_expires_at" TIMESTAMPTZ(6),
    "auth_time" TIMESTAMPTZ(6),
    "confirmation" TEXT,
    "scopes" TEXT[],

    CONSTRAINT "auth_oauth_refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_oauth_access_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "token" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "session_id" UUID,
    "user_id" UUID,
    "reference_id" TEXT,
    "authorization_code_id" TEXT,
    "resources" TEXT[],
    "requested_user_info_claims" TEXT[],
    "refresh_id" UUID,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked" TIMESTAMPTZ(6),
    "confirmation" TEXT,
    "scopes" TEXT[],

    CONSTRAINT "auth_oauth_access_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_oauth_consents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" TEXT NOT NULL,
    "user_id" UUID,
    "reference_id" TEXT,
    "resources" TEXT[],
    "requested_user_info_claims" TEXT[],
    "scopes" TEXT[],
    "created_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "auth_oauth_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_oauth_client_assertions" (
    "id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "auth_oauth_client_assertions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_jwks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "public_key" TEXT NOT NULL,
    "private_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL,
    "expires_at" TIMESTAMPTZ(6),
    "alg" TEXT,
    "crv" TEXT,

    CONSTRAINT "auth_jwks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auth_oauth_clients_client_id_key" ON "auth_oauth_clients"("client_id");

-- CreateIndex
CREATE INDEX "auth_oauth_clients_user_id_idx" ON "auth_oauth_clients"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_oauth_resources_identifier_key" ON "auth_oauth_resources"("identifier");

-- CreateIndex
CREATE INDEX "auth_oauth_client_resources_client_id_idx" ON "auth_oauth_client_resources"("client_id");

-- CreateIndex
CREATE INDEX "auth_oauth_client_resources_resource_id_idx" ON "auth_oauth_client_resources"("resource_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_oauth_refresh_tokens_token_key" ON "auth_oauth_refresh_tokens"("token");

-- CreateIndex
CREATE INDEX "auth_oauth_refresh_tokens_client_id_idx" ON "auth_oauth_refresh_tokens"("client_id");

-- CreateIndex
CREATE INDEX "auth_oauth_refresh_tokens_session_id_idx" ON "auth_oauth_refresh_tokens"("session_id");

-- CreateIndex
CREATE INDEX "auth_oauth_refresh_tokens_user_id_idx" ON "auth_oauth_refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "auth_oauth_refresh_tokens_authorization_code_id_idx" ON "auth_oauth_refresh_tokens"("authorization_code_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_oauth_access_tokens_token_key" ON "auth_oauth_access_tokens"("token");

-- CreateIndex
CREATE INDEX "auth_oauth_access_tokens_client_id_idx" ON "auth_oauth_access_tokens"("client_id");

-- CreateIndex
CREATE INDEX "auth_oauth_access_tokens_session_id_idx" ON "auth_oauth_access_tokens"("session_id");

-- CreateIndex
CREATE INDEX "auth_oauth_access_tokens_user_id_idx" ON "auth_oauth_access_tokens"("user_id");

-- CreateIndex
CREATE INDEX "auth_oauth_access_tokens_authorization_code_id_idx" ON "auth_oauth_access_tokens"("authorization_code_id");

-- CreateIndex
CREATE INDEX "auth_oauth_access_tokens_refresh_id_idx" ON "auth_oauth_access_tokens"("refresh_id");

-- CreateIndex
CREATE INDEX "auth_oauth_consents_client_id_idx" ON "auth_oauth_consents"("client_id");

-- CreateIndex
CREATE INDEX "auth_oauth_consents_user_id_idx" ON "auth_oauth_consents"("user_id");

-- AddForeignKey
ALTER TABLE "auth_oauth_clients" ADD CONSTRAINT "auth_oauth_clients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_oauth_client_resources" ADD CONSTRAINT "auth_oauth_client_resources_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "auth_oauth_clients"("client_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_oauth_client_resources" ADD CONSTRAINT "auth_oauth_client_resources_resource_id_fkey" FOREIGN KEY ("resource_id") REFERENCES "auth_oauth_resources"("identifier") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_oauth_refresh_tokens" ADD CONSTRAINT "auth_oauth_refresh_tokens_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "auth_oauth_clients"("client_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_oauth_refresh_tokens" ADD CONSTRAINT "auth_oauth_refresh_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "auth_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_oauth_refresh_tokens" ADD CONSTRAINT "auth_oauth_refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_oauth_access_tokens" ADD CONSTRAINT "auth_oauth_access_tokens_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "auth_oauth_clients"("client_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_oauth_access_tokens" ADD CONSTRAINT "auth_oauth_access_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "auth_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_oauth_access_tokens" ADD CONSTRAINT "auth_oauth_access_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_oauth_access_tokens" ADD CONSTRAINT "auth_oauth_access_tokens_refresh_id_fkey" FOREIGN KEY ("refresh_id") REFERENCES "auth_oauth_refresh_tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_oauth_consents" ADD CONSTRAINT "auth_oauth_consents_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "auth_oauth_clients"("client_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_oauth_consents" ADD CONSTRAINT "auth_oauth_consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── RLS: enabled and forced; only auth_svc has a policy ───────────────────
alter table public.auth_oauth_clients enable row level security;
alter table public.auth_oauth_clients force row level security;
alter table public.auth_oauth_resources enable row level security;
alter table public.auth_oauth_resources force row level security;
alter table public.auth_oauth_client_resources enable row level security;
alter table public.auth_oauth_client_resources force row level security;
alter table public.auth_oauth_refresh_tokens enable row level security;
alter table public.auth_oauth_refresh_tokens force row level security;
alter table public.auth_oauth_access_tokens enable row level security;
alter table public.auth_oauth_access_tokens force row level security;
alter table public.auth_oauth_consents enable row level security;
alter table public.auth_oauth_consents force row level security;
alter table public.auth_oauth_client_assertions enable row level security;
alter table public.auth_oauth_client_assertions force row level security;
alter table public.auth_jwks enable row level security;
alter table public.auth_jwks force row level security;

create policy auth_oauth_clients_svc on public.auth_oauth_clients for all to auth_svc using (true) with check (true);
create policy auth_oauth_resources_svc on public.auth_oauth_resources for all to auth_svc using (true) with check (true);
create policy auth_oauth_client_resources_svc on public.auth_oauth_client_resources for all to auth_svc using (true) with check (true);
create policy auth_oauth_refresh_tokens_svc on public.auth_oauth_refresh_tokens for all to auth_svc using (true) with check (true);
create policy auth_oauth_access_tokens_svc on public.auth_oauth_access_tokens for all to auth_svc using (true) with check (true);
create policy auth_oauth_consents_svc on public.auth_oauth_consents for all to auth_svc using (true) with check (true);
create policy auth_oauth_client_assertions_svc on public.auth_oauth_client_assertions for all to auth_svc using (true) with check (true);
create policy auth_jwks_svc on public.auth_jwks for all to auth_svc using (true) with check (true);

grant select, insert, update, delete on
  public.auth_oauth_clients, public.auth_oauth_resources, public.auth_oauth_client_resources,
  public.auth_oauth_refresh_tokens, public.auth_oauth_access_tokens, public.auth_oauth_consents,
  public.auth_oauth_client_assertions, public.auth_jwks
to auth_svc;
