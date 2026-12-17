import { FormationsPage } from "@/components/ifag/my-courses-view";
import { requireWebRole } from "@/lib/server/session";

export default async function Page() {
  await requireWebRole("trainer", "learner");
  return <FormationsPage />;
}
