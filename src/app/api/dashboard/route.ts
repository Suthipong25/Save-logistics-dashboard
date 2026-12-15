import { NextRequest, NextResponse } from "next/server";
import { getQuality, ADVANCE_ROWS } from "@/lib/data-store";
import { loadLiveData, loadLiveTransport } from "@/lib/live-data";
import { parseIncludeParam } from "@/lib/page-data";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(req: NextRequest) {
  // ?include=transport → ส่งเฉพาะชุดที่ขอ (หน้าเว็บโหลดทีหลังเมื่อเปิดหน้าที่ใช้)
  const include = parseIncludeParam(req.nextUrl.searchParams.get("include"));
  if (include) {
    try {
      const transport = include.includes("transport") ? await loadLiveTransport() : undefined;
      if (transport === null) {
        return NextResponse.json({ ok: false, error: "ไม่สามารถเชื่อมต่อฐานข้อมูลได้" }, { status: 503, headers: NO_STORE });
      }
      return NextResponse.json({ ok: true, ...(transport ? { transport } : {}) }, { headers: NO_STORE });
    } catch (err) {
      console.error("[DASHBOARD] partial route error:", err);
      return NextResponse.json({ ok: false, error: "โหลดข้อมูลไม่สำเร็จ" }, { status: 500, headers: NO_STORE });
    }
  }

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
