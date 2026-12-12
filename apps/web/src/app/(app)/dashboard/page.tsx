import { DashboardView } from "@/components/ifag/dashboard-view";
import { requireWebRole } from "@/lib/server/session";

export default async function Page() {
  await requireWebRole("trainer", "learner");
  return <DashboardView />;
}
