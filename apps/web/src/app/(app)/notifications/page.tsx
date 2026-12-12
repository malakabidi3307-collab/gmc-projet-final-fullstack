import { NotificationsView } from "@/components/ifag/notifications-view";
import { requireWebRole } from "@/lib/server/session";

export default async function Page() {
  await requireWebRole("trainer", "learner");
  return <NotificationsView />;
}
