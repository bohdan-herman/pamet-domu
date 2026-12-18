// node scripts/mcp-ci-token.ts <mcp-url>
// Prints an MCP access token for the CI contract check (M6.7): the full
// client journey against the deployed preview (discovery, DCR, PKCE with
// `resource`, sign-in and consent in headless Chromium, code exchange) for a
// dedicated preview account with one building, from MCP_CI_EMAIL and
// MCP_CI_PASSWORD. The token goes to stdout only; the workflow masks it.
// Requests are granted too, so the step-up path is not what CI exercises.
import { chromium } from "@playwright/test";
import {
  authorizeInBrowser,
  authorizeRequest,
  discover,
  exchangeCode,
  registerClient,
} from "./lib/mcp-oauth-client.ts";

const mcpUrl = process.argv[2];
const email = process.env.MCP_CI_EMAIL;
const password = process.env.MCP_CI_PASSWORD;
if (!mcpUrl || !email || !password) {
  console.error("usage: MCP_CI_EMAIL=… MCP_CI_PASSWORD=… node scripts/mcp-ci-token.ts <mcp-url>");
  process.exit(2);
}

const { as } = await discover(mcpUrl);
const clientId = await registerClient(as, "CI contract check");
const authorize = authorizeRequest(as, clientId, mcpUrl);
const browser = await chromium.launch();
try {
  const callback = await authorizeInBrowser(browser, authorize.url, {
    email,
    password,
    allowWrite: true,
  });
  const code = callback.searchParams.get("code");
  if (!code || callback.searchParams.get("state") !== authorize.state)
    throw new Error("authorization failed");
  const tokens = await exchangeCode(as, {
    code,
    clientId,
    verifier: authorize.verifier,
    resource: mcpUrl,
  });
  process.stdout.write(tokens.access_token);
} finally {
  await browser.close();
}
