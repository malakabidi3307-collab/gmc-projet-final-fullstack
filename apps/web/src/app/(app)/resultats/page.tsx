import { ResultsView } from "@/components/ifag/evaluations-view";
import { requireWebRole } from "@/lib/server/session";

export default async function Page() {
  await requireWebRole("learner");
  return <ResultsView />;
}
