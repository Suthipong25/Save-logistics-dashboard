import { Suspense } from "react";
import DashboardClient from "@/components/DashboardClient";
import { DashboardSkeleton } from "@/components/dashboard/Skeleton";
import {
  getQuality,
  getQualityAlerts,
  getSnapshots,
  ADVANCE_ROWS,
} from "@/lib/data-store";
import { loadLiveData } from "@/lib/live-data";
import { PAGE_KEYS, datasetsNeededBy, type DeferrableDataset, type PageKey } from "@/lib/page-data";

export const dynamic = "force-dynamic";

type SearchParams = {
  page?: string;
  job?: string;
  edit?: string;
};

export default function HomePage({ searchParams }: { searchParams?: SearchParams }) {
  // แสดงโครงหน้าทันที ระหว่างรออ่านฐานข้อมูล (stream ส่วนข้อมูลตามมา)
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardData searchParams={searchParams} />
    </Suspense>
  );
}

async function DashboardData({ searchParams }: { searchParams?: SearchParams }) {
  const initialPage: PageKey =
    searchParams?.page && PAGE_KEYS.includes(searchParams.page as PageKey)
      ? (searchParams.page as PageKey)
      : "overview";

  // เที่ยวรถส่งมากับหน้าแรกเฉพาะหน้าที่ต้องใช้ทันที — หน้าอื่นดึงทีหลัง (HTML เล็กลง เปิดเร็วขึ้น)
  const loadTransport = datasetsNeededBy(initialPage).includes("transport");
  const deferredData: DeferrableDataset[] = loadTransport ? [] : ["transport"];

  const { jobs, transport, finance, freight, dbError, dataWarning } = await loadLiveData({ transport: loadTransport });
  const quality = getQuality();
  const qualityAlerts = getQualityAlerts();
  const snapshots = getSnapshots();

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
      deferredData={deferredData}
    />
  );
}
