import { AttendanceView } from "@/components/ifag/attendance-view";
import { requireWebRole } from "@/lib/server/session";

export default async function Page() {
  await requireWebRole("trainer");
  return <AttendanceView />;
}
