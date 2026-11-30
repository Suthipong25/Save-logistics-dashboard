import { NextResponse } from "next/server";
import { getQuality, ADVANCE_ROWS } from "@/lib/data-store";
import { loadLiveData } from "@/lib/live-data";

export const dynamic = "force-dynamic";

export async function GET() {
  const { jobs, transport, finance, dbError, dataWarning } = await loadLiveData();

  return NextResponse.json(
    {
      jobs,
      transport,
      finance,
      dbError,
      dataWarning,
      quality: getQuality(),
      advances: ADVANCE_ROWS,
      timestamp: new Date().toISOString(),
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
        Pragma: "no-cache",
        Expires: "0",
      },
    }
  );
}
