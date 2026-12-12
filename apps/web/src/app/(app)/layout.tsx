import type { ReactNode } from "react";
import { AppShell } from "@/components/ifag/app-shell";
import { RoleProvider } from "@/components/ifag/role-context";
import { requireWebUser } from "@/lib/server/session";

// Verification cote serveur AVANT le rendu : sans session valide (formateur ou apprenant), aucune page privee n'est produite.
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireWebUser();
  return (
    <RoleProvider user={user}>
      <AppShell>{children}</AppShell>
    </RoleProvider>
  );
}
