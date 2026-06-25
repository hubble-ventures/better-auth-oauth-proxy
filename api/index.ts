import { handle } from "hono/vercel";
import app from "../src/app.js";

// Better Auth uses Node crypto — run on the Node runtime, not Edge.
export const runtime = "nodejs";

export default handle(app);
