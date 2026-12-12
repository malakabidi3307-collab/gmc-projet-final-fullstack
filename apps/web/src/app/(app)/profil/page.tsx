import { ProfileView } from "@/components/ifag/profile-view";
import { requireWebRole } from "@/lib/server/session";

export default async function Page() {
  await requireWebRole("trainer", "learner");
  return <ProfileView />;
}
