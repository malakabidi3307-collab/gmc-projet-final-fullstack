"use client";

import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/ifag/auth-shell";
import { LoginForm } from "@/components/ifag/login-form";
import { loginViaBff } from "@/lib/auth-client";

export default function LoginPage() {
  const router = useRouter();
  return (
    <AuthShell eyebrow="Portail de formation">
      <LoginForm onSubmit={async (v) => { await loginViaBff({ email: v.email, password: v.password }); router.push("/dashboard"); }} />
    </AuthShell>
  );
}
