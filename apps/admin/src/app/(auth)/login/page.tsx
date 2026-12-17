"use client";

import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/ifag/auth-shell";
import { LoginForm } from "@/components/ifag/login-form";
import { login } from "@/lib/services";

export default function LoginPage() {
  const router = useRouter();
  return (
    <AuthShell eyebrow="Espace d'administration">
      <LoginForm onSubmit={async (v) => { await login(v); router.push("/dashboard"); }} />
    </AuthShell>
  );
}
