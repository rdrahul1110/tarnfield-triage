import { renderErrorPage } from "./lib/error-page";

type ServerEntry = { fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response };
let entry: ServerEntry | undefined;
async function getEntry(): Promise<ServerEntry> {
  if (!entry) { const m = await import("@tanstack/react-start/server-entry"); entry = (m.default ?? m) as ServerEntry; }
  return entry;
}
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try { return await (await getEntry()).fetch(request, env, ctx); } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), { status: 500, headers: { "content-type": "text/html; charset=utf-8" } });
    }
  },
};
