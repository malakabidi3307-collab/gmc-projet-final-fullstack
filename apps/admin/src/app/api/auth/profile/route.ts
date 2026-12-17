import type { NextRequest } from "next/server";
import { SESSION_COOKIE, backendUnavailable, callBackend, rawCookie, toResponse } from "@/lib/server/backend";
import { forbiddenOrigin, isTrustedOrigin } from "@/lib/server/origin";

// Route BFF dediee : seul /api/auth/profile est expose, le proxy generique n'ouvre toujours pas /auth.
async function forward(request: NextRequest, method: "GET" | "PATCH") {
  if (method === "PATCH" && !isTrustedOrigin(request)) return forbiddenOrigin();
  const token = rawCookie(request.headers.get("cookie"), SESSION_COOKIE);
  const body = method === "PATCH" ? await request.text() : undefined;
  try {
    return toResponse(
      await callBackend("/api/auth/profile", {
        method,
        // Seul le cookie de session Admin est transmis a Express.
        cookie: token ? `${SESSION_COOKIE}=${token}` : undefined,
        rawBody: body || undefined,
        userAgent: request.headers.get("user-agent") ?? undefined,
      }),
    );
  } catch {
    return backendUnavailable();
  }
}

export const GET = (request: NextRequest) => forward(request, "GET");
export const PATCH = (request: NextRequest) => forward(request, "PATCH");
