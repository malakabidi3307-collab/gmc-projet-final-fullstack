import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, backendUnavailable, callBackend, rawCookie, toResponse } from "@/lib/server/backend";
import { forbiddenOrigin, isTrustedOrigin } from "@/lib/server/origin";

const invalid = () =>
  NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Mot de passe actuel et nouveau mot de passe requis." } }, { status: 400 });

// Route BFF dediee. Contrat Express : 204 sans corps en cas de succes, 400 INVALID_CURRENT_PASSWORD /
// PASSWORD_UNCHANGED / VALIDATION_ERROR, 401 UNAUTHENTICATED si la session a expire.
// Les statuts d'Express sont repris tels quels : un vrai 401 reste un 401 (le client renouvelle puis redirige).
export async function POST(request: NextRequest) {
  if (!isTrustedOrigin(request)) return forbiddenOrigin();

  let input: { currentPassword?: unknown; newPassword?: unknown };
  try {
    input = await request.json();
  } catch {
    return invalid();
  }
  if (typeof input.currentPassword !== "string" || typeof input.newPassword !== "string") return invalid();

  // Seul le cookie de session part vers Express : le cookie de refresh n'est pas lu par cette operation.
  const token = rawCookie(request.headers.get("cookie"), SESSION_COOKIE);
  try {
    // toResponse : 204 sans corps, et un en-tete Set-Cookie par cookie (nouvelle session access + refresh,
    // avec HttpOnly, Path et SameSite d'origine). Les anciens cookies sont remplaces, l'utilisateur reste connecte.
    return toResponse(
      await callBackend("/api/auth/change-password", {
        method: "POST",
        cookie: token ? `${SESSION_COOKIE}=${token}` : undefined,
        // Seuls les deux champs attendus sont transmis.
        json: { currentPassword: input.currentPassword, newPassword: input.newPassword },
        userAgent: request.headers.get("user-agent") ?? undefined,
      }),
    );
  } catch {
    return backendUnavailable();
  }
}

