import { redirect } from "next/navigation";

// La garde de (app)/layout renvoie vers /login ou renouvelle la session si besoin.
export default function Home() {
  redirect("/dashboard");
}
