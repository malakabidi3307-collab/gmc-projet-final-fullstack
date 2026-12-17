import type { NextRequest } from "next/server";
import { SESSION_COOKIE, backendUnavailable, callBackend, rawCookie, toResponse } from "@/lib/server/backend";
import { forbiddenOrigin, isTrustedOrigin } from "@/lib/server/origin";

// Liste blanche stricte (methode + chemin) : seules les operations utilisees par l'application Web sont relayees.
// Le backend applique de toute facon le RBAC ; ceci reduit en plus la surface exposee au navigateur.
// Rien de l'administration (/admin, /users), de /auth (routes BFF dediees) ni des ecritures de catalogue.
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const ID = "[A-Za-z0-9_-]+";
const rule = (pattern: string) => new RegExp(`^${pattern.replaceAll("ID", ID)}$`);
const ROUTES: Record<Method, RegExp[]> = {
  GET: [
    rule("courses(/ID)?"),
    rule("training-sessions(/ID(/attendance)?)?"),
    rule("enrollments(/ID)?"),
    rule("evaluations(/ID)?"),
    rule("notifications"),
    rule("me/(dashboard|progress|results)"),
    rule("health"),
  ],
  PUT: [rule("training-sessions/ID/attendance"), rule("evaluations/ID/grades")],
  PATCH: [rule("notifications/ID")],
  POST: [rule("notifications/read-all"), rule("enrollments/ID/cancel")],
  DELETE: [],
};
const SEGMENT = /^[A-Za-z0-9_-]+$/;
const WRITE_METHODS = new Set<Method>(["POST", "PUT", "PATCH", "DELETE"]);

type Context = { params: Promise<{ path: string[] }> };

async function forward(request: NextRequest, context: Context, method: Method) {
  const { path } = await context.params;
  const allowed = path.length > 0 && path.every((s) => SEGMENT.test(s)) && ROUTES[method].some((r) => r.test(path.join("/")));
  if (!allowed) {
    return Response.json({ error: { code: "NOT_FOUND", message: "Ressource introuvable." } }, { status: 404 });
  }
  if (WRITE_METHODS.has(method) && !isTrustedOrigin(request)) return forbiddenOrigin();

  const token = rawCookie(request.headers.get("cookie"), SESSION_COOKIE);
  const body = method === "POST" || method === "PUT" || method === "PATCH" ? await request.text() : undefined;
  try {
    return toResponse(
      await callBackend(`/api/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`, {
        method,
        // Seul le cookie de session Web est transmis a Express.
        cookie: token ? `${SESSION_COOKIE}=${token}` : undefined,
        rawBody: body || undefined,
        userAgent: request.headers.get("user-agent") ?? undefined,
      }),
    );
  } catch {
    return backendUnavailable();
  }
}

export const GET = (request: NextRequest, context: Context) => forward(request, context, "GET");
export const POST = (request: NextRequest, context: Context) => forward(request, context, "POST");
export const PUT = (request: NextRequest, context: Context) => forward(request, context, "PUT");
export const DELETE = (request: NextRequest, context: Context) => forward(request, context, "DELETE");
export const PATCH = (request: NextRequest, context: Context) => forward(request, context, "PATCH");
