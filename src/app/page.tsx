import DashboardClient from "@/components/DashboardClient";
import {
  getQuality,
  getQualityAlerts,
  getSnapshots,
  ADVANCE_ROWS,
} from "@/lib/data-store";
import { loadLiveData } from "@/lib/live-data";

export const dynamic = "force-dynamic";

type PageKey =
  | "overview"
  | "jobs"
  | "transport"
  | "companies"
  | "finance"
  | "freight"
  | "upload"
  | "safety";

export default async function HomePage({
  searchParams,
}: {
  searchParams?: {
    page?: string;
    job?: string;
    edit?: string;
  };
}) {
  const { jobs, transport, finance, freight, dbError, dataWarning } = await loadLiveData();
  const quality = getQuality();
  const qualityAlerts = getQualityAlerts();
  const snapshots = getSnapshots();

  const validPages: PageKey[] = [
    "overview",
    "jobs",
    "transport",
    "companies",
    "finance",
    "freight",
    "upload",
    "safety",
  ];
  const initialPage: PageKey =
    searchParams?.page && validPages.includes(searchParams.page as PageKey)
      ? (searchParams.page as PageKey)
      : "overview";

  return (
    <DashboardClient
      initialJobs={jobs}
      initialTransport={transport}
      quality={quality}
      initialAdvances={ADVANCE_ROWS}
      initialQualityAlerts={qualityAlerts}
      initialSnapshots={snapshots}
      finance={finance}
      initialFreight={freight}
      initialDbError={dbError}
      initialDataWarning={dataWarning}
      initialPage={initialPage}
      initialJobNo={searchParams?.job}
      initialEdit={searchParams?.edit === "1"}
    />
  );
}
