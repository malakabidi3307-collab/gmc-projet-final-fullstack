import { NextResponse, type NextRequest } from "next/server";
import { backendUnavailable, callBackend, clientIpOf, toResponse } from "@/lib/server/backend";
import { forbiddenOrigin, isTrustedOrigin } from "@/lib/server/origin";

export async function POST(request: NextRequest) {
  if (!isTrustedOrigin(request)) return forbiddenOrigin();

  let payload: { email?: unknown; password?: unknown };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Corps de requete invalide." } }, { status: 400 });
  }
  try {
    // Le client est impose ici : le navigateur ne peut pas choisir "admin" depuis l'application Web.
    // Aucun cookie n'est transmis : une connexion ouvre toujours une nouvelle session.
    return toResponse(
      await callBackend("/api/auth/login", {
        method: "POST",
        json: { email: payload.email, password: payload.password, client: "web" },
        userAgent: request.headers.get("user-agent") ?? undefined,
        clientIp: clientIpOf(request),
      }),
    );
  } catch {
    return backendUnavailable();
  }
}
