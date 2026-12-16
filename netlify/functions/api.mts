import type { Config, Context } from "@netlify/functions";
import { handleApi } from "../../lib/api.mjs";

export default async (req: Request, context: Context) => handleApi(req, context);

export const config: Config = { path: "/api/*" };
