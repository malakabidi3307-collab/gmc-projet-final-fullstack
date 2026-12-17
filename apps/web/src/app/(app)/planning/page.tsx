import { WeekSchedule } from "@/components/ifag/week-schedule";
import { requireWebRole } from "@/lib/server/session";

export default async function Page() {
  await requireWebRole("learner");
  return <WeekSchedule />;
}
