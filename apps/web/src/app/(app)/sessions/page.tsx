import { SessionsView } from "@/components/ifag/sessions-view";
import { requireWebRole } from "@/lib/server/session";

export default async function Page() {
  await requireWebRole("trainer");
  return <SessionsView />;
}
