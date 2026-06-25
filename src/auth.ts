import { betterAuth } from "better-auth";
import { oAuthProxy, genericOAuth } from "better-auth/plugins";
import { memoryAdapter } from "better-auth/adapters/memory";

/**
 * Standalone OAuth/SSO callback proxy.
 *
 * This instance exists only to receive the IdP callback at ONE stable URL,
 * perform the token exchange, encrypt the profile, and redirect it back to
 * whichever preview/dev environment started the flow. It does NOT store users —
 * the originating environment writes the user/session to its own database.
 *
 * Uses Better Auth's pure-JS in-memory adapter: no native modules, no compile
 * step, nothing persisted. The proxy flow never writes a user/session row.
 */

const env = (k: string, fallback?: string) => process.env[k] ?? fallback;
const required = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing required env var: ${k}`);
  return v;
};

const PROXY_URL = required("PROXY_URL"); // e.g. https://auth-proxy.dev.example.com

// --- Social providers (toggled by presence of client id/secret) ------------
const socialProviders: Record<string, { clientId: string; clientSecret: string }> = {};
if (env("GITHUB_CLIENT_ID") && env("GITHUB_CLIENT_SECRET")) {
  socialProviders.github = {
    clientId: required("GITHUB_CLIENT_ID"),
    clientSecret: required("GITHUB_CLIENT_SECRET"),
  };
}
if (env("GOOGLE_CLIENT_ID") && env("GOOGLE_CLIENT_SECRET")) {
  socialProviders.google = {
    clientId: required("GOOGLE_CLIENT_ID"),
    clientSecret: required("GOOGLE_CLIENT_SECRET"),
  };
}

// --- Generic OIDC provider (Okta, Azure AD, Auth0, Keycloak, etc.) ----------
// Configured via OIDC_* env vars. Provider id defaults to "sso".
const genericConfig = [];
if (env("OIDC_CLIENT_ID") && env("OIDC_DISCOVERY_URL")) {
  genericConfig.push({
    providerId: env("OIDC_PROVIDER_ID", "sso")!,
    clientId: required("OIDC_CLIENT_ID"),
    clientSecret: env("OIDC_CLIENT_SECRET", "")!,
    discoveryUrl: required("OIDC_DISCOVERY_URL"),
    scopes: env("OIDC_SCOPES", "openid email profile")!.split(/[ ,]+/),
  });
}

export const auth = betterAuth({
  database: memoryAdapter({}), // pure-JS, boot-only; proxy flow writes nothing
  baseURL: PROXY_URL,
  secret: required("BETTER_AUTH_SECRET"),

  socialProviders,

  trustedOrigins: env("TRUSTED_ORIGINS", "")!
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),

  plugins: [
    ...(genericConfig.length ? [genericOAuth({ config: genericConfig })] : []),
    oAuthProxy({
      productionURL: PROXY_URL,
      currentURL: PROXY_URL,
    }),
  ],
});
