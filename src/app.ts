import { Hono } from "hono";
import { auth } from "./auth.js";

/**
 * Portable core. Better Auth's `auth.handler` is a web-standard
 * (Request) => Response function, so this same Hono app runs unchanged on:
 *   - a long-lived Node container (src/index.ts)
 *   - Vercel / Cloudflare / Netlify / Deno / Bun functions (api/index.ts)
 */
export const app = new Hono();

app.get("/healthz", (c) => c.text("ok"));

app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

export default app;
