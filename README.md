# better-auth-oauth-proxy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fhubble-ventures%2Fbetter-auth-oauth-proxy&env=PROXY_URL,BETTER_AUTH_SECRET,TRUSTED_ORIGINS&envDescription=Stable%20proxy%20URL%2C%20a%20shared%20secret%2C%20and%20allowed%20preview%20origins&envLink=https%3A%2F%2Fgithub.com%2Fhubble-ventures%2Fbetter-auth-oauth-proxy%23configuration&project-name=better-auth-oauth-proxy&repository-name=better-auth-oauth-proxy)
[![Container image](https://img.shields.io/badge/ghcr.io-hubble--ventures%2Fbetter--auth--oauth--proxy-blue?logo=docker)](https://github.com/hubble-ventures/better-auth-oauth-proxy/pkgs/container/better-auth-oauth-proxy)

A tiny, standalone [Better Auth](https://better-auth.com) **OAuth/SSO callback proxy** for preview and non-prod environments.

> **Primary deploy target is the self-hosted container** (published to GHCR). Vercel/serverless is an optional alternative — see [Deploy serverless](#deploy-serverless-vercel--others).

OAuth/SSO providers require pre-registered redirect URIs, but preview deployments and local dev have URLs you can't know in advance. This image runs a single Better Auth instance with the [`oAuthProxy`](https://better-auth.com/docs/plugins/oauth-proxy) plugin so you register **one** callback URL with your IdP and route every ephemeral environment's login through it.

It holds **no user state**. It performs the token exchange, encrypts the profile, and redirects it back to the environment that started the flow — which then creates the user/session in its own database.

## How it works

1. A preview env (`pr-123.preview.example.com`) starts login; the redirect URI is set to this proxy, and the origin URL is encrypted into the OAuth `state`.
2. The IdP redirects back to the proxy's single registered callback.
3. The proxy exchanges the code, encrypts the profile, and 302s back to the origin env (encrypted payload in the URL — no DB write here).
4. The origin env decrypts it and creates the user/session in **its own** DB.

No shared database is required between the proxy and the environments — only a shared `BETTER_AUTH_SECRET` and the OAuth client credentials.

## Run

```bash
docker run -p 3000:3000 \
  -e PROXY_URL=https://auth-proxy.dev.example.com \
  -e BETTER_AUTH_SECRET=your-long-random-secret \
  -e TRUSTED_ORIGINS='https://*.preview.example.com,http://localhost:3000' \
  -e OIDC_DISCOVERY_URL=https://your-tenant.okta.com/.well-known/openid-configuration \
  -e OIDC_CLIENT_ID=... \
  -e OIDC_CLIENT_SECRET=... \
  ghcr.io/hubble-ventures/better-auth-oauth-proxy:latest
```

Or with Docker Compose (copy `.env.example` to `.env` first):

```bash
cp .env.example .env   # fill in PROXY_URL, BETTER_AUTH_SECRET, TRUSTED_ORIGINS, providers
docker compose up -d
```

The image is multi-arch (amd64 + arm64), so it runs as-is on any container host — a VM, Fly.io, Railway, Render, ECS, Cloud Run, or a Kubernetes Deployment. Point a stable HTTPS domain at it and you're done.

Register exactly one redirect URI with your IdP:

```
https://auth-proxy.dev.example.com/api/auth/callback/<provider>      # social
https://auth-proxy.dev.example.com/api/auth/oauth2/callback/<id>     # generic OIDC
```

## Configuration

| Env var | Required | Description |
|---|---|---|
| `PROXY_URL` | yes | The single stable URL registered with the IdP. The proxy points at itself. |
| `BETTER_AUTH_SECRET` | yes | Must be **identical** on the proxy and every preview/dev env. |
| `TRUSTED_ORIGINS` | yes | Comma-separated origins the proxy may redirect back to. Wildcards allowed. |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | no | Enables GitHub social login. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | no | Enables Google social login. |
| `OIDC_DISCOVERY_URL` + `OIDC_CLIENT_ID` | no | Enables a generic OIDC/SSO provider. |
| `OIDC_CLIENT_SECRET` | no | OIDC client secret (omit for public clients/PKCE). |
| `OIDC_PROVIDER_ID` | no | Provider id in the callback path. Default `sso`. |
| `OIDC_SCOPES` | no | Default `openid email profile`. |
| `PORT` | no | Default `3000`. |

## Wiring up your apps

In **each** preview/dev environment's Better Auth config, add the plugin pointing at the proxy and share the same secret + OAuth client credentials:

```ts
import { oAuthProxy } from "better-auth/plugins";

export const auth = betterAuth({
  // ...your normal config, your own database...
  plugins: [ oAuthProxy({ productionURL: process.env.PROXY_URL }) ],
});
```

> Note: `oAuthProxy` skips proxying when `productionURL === baseURL`, so production runs untouched.

## Deploy serverless (Vercel & others)

The same `auth` core is wrapped in a small [Hono](https://hono.dev) app (`src/app.ts`), so it runs unchanged on a container **or** any serverless host. Entry points:

| Target | Entry |
|---|---|
| Container / long-lived Node | `src/index.ts` (`@hono/node-server`) |
| Vercel | `api/index.ts` + `vercel.json` |
| Cloudflare / Netlify / Deno / Bun | swap the Hono adapter in a 3-line entry |

### Vercel

```bash
npm i -g vercel
vercel        # link & deploy a preview
vercel --prod
```

`vercel.json` rewrites every path to the function, and `api/index.ts` mounts the Hono app via `hono/vercel` on the Node runtime. Set the same env vars (`PROXY_URL`, `BETTER_AUTH_SECRET`, `TRUSTED_ORIGINS`, provider creds) in the Vercel project, and register `https://<your-vercel-domain>/api/auth/callback/<provider>` with your IdP.

> **Serverless state caveat.** Serverless invocations don't share memory, so the default `memoryAdapter` is per-invocation. The proxy only handles the **single callback request** per flow (the authorize step happens on the originating app), so for the standard cookie/state-in-`state` flow this is fine. If your IdP flow requires Better Auth to persist OAuth state **between** the authorize and callback requests, point it at a shared store instead (e.g. Vercel Postgres, Turso/libSQL, Neon) by swapping the adapter in `src/auth.ts`. On an always-on container this never applies.

## Publishing the image

A GitHub Actions workflow (`.github/workflows/publish.yml`) builds a multi-arch image and pushes to GitHub Container Registry on version tags:

```bash
git tag v1.0.0
git push origin v1.0.0
```

The image lands at `ghcr.io/hubble-ventures/better-auth-oauth-proxy`. Make the package public in the repo's **Packages** settings if you want it pullable without auth.

## Notes & caveats

- Uses Better Auth's pure-JS `memoryAdapter` — **no database, no native modules, no compile step**. It's boot-only; the proxy flow stores nothing.
- The proxy sits in the live redirect path — run it always-on (avoid cold starts).
- Pin your Better Auth version: there have been cross-domain preview regressions ([#4985](https://github.com/better-auth/better-auth/issues/4985)).
- For stricter secret hygiene, set a dedicated proxy secret rather than reusing the main app secret.

## License

MIT
