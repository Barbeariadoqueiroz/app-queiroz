import type { Config } from "@netlify/functions";
import { handleApi } from "../../lib/api.mjs";

export default async (req: Request) => handleApi(req);

export const config: Config = { path: "/api/*" };
