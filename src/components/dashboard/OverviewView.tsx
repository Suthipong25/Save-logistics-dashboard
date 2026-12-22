"use client";

/**
 * ============================================================================
 * PERKIN LOGISTICS DASHBOARD — EXECUTIVE OVERVIEW VIEW
 * ============================================================================
 * คอมโพเนนต์หน้าภาพรวมหลัก (Executive Overview)
 * 
 * ความสามารถหลัก:
 * 1. แถบเลือกเดือนแบบเรียลไทม์ (Month Selector Filter Bar) เพื่อดูงานเฉพาะเดือน
 * 2. การ์ดตัวชี้วัดหลัก 4 ใบ (OverviewKpiCards):
 *    - งานขนส่งทั้งหมด (Total Jobs) พร้อม Progress bar สัดส่วนบริการ
 *    - อัตราปิดงานสำเร็จ (Completed Rate)
 *    - งานกำลังดำเนินการ (In Progress / Job Control / Job Waiting)
 *    - งานที่ต้องเร่งติดตาม (Action Required: เลยกำหนด ETD)
 * 3. สัดส่วนงานแยกตามบริการ (ServiceBreakdown) แสดงเป็นตาราง Matrix
 * 4. กราฟแนวโน้มปริมาณงานรายเดือน (Monthly Trend Chart) แบบ SVG โต้ตอบได้
 * 5. ตารางงานค้างที่ต้องเร่งติดตาม (OverdueJobsTable)
 * ============================================================================
 */

import { isExportNo, isImportNo } from "@/domain/jobs/job-code";
import React, { useMemo } from "react";
import { Calendar } from "lucide-react";
import { JobRecord, TransportRecord } from "@/types/dashboard";
import {
  MONTHS,
  fmtNum,
  fmtMonth,
  getJobMonth,
  daysOpen,
  isOpen,
  classifyJob,
  withJoinDeadlines,
} from "@/lib/dashboard-helpers";
import TrendChart from "./TrendChart";
import { FREIGHT_ROW_PREFIX, withoutFreightJobs } from "@/lib/freight-parser";
import { DailyCompleteCard } from "./overview/DailyComplete";
import { buildDayStats, useCompletedMap } from "./overview/useDailyComplete";

// งาน Freight (AIR/OCEAN) ติดตามในแท็บของตัวเอง ไม่นำมาแสดงในคิวงานค้างของทะเบียนชิปเมนท์
const isFreightRow = (j: JobRecord) => (j.id || "").startsWith(FREIGHT_ROW_PREFIX);
import {
  OverviewKpiCards,
  ServiceBreakdown,
  OverdueJobsTable,
} from "./overview";

export interface OverviewViewProps {
  /** รายการงานทั้งหมดจาก SharePoint / Data Store */
  jobs: JobRecord[];
  /** รายการรถขนส่ง (Transport) */
  transport?: TransportRecord[];
  /** เดือนที่กำลังกรองอยู่ เช่น "all", "2026-10" */
  monthFilter: string;
  /** ฟังก์ชันเปลี่ยนตัวกรองเดือน */
  setMonthFilter: (m: string) => void;
  /** ปีที่เลือกดู (null = ปีล่าสุดที่มีข้อมูล) */
  year: number | null;
  setYear: (y: number) => void;
  /** ฟังก์ชันเปิดดูรายละเอียดงานผ่าน Drawer */
  onSelectJobNo: (jobNo: string) => void;
  /** ฟังก์ชันนำทางไปยังตารางงานทั้งหมด (สามารถส่ง overdueOnly = true ได้) */
  onNavigateJobs: (overdueOnly?: boolean) => void;
  /** ไปหน้าทะเบียนชิปเมนท์ พร้อมกรองเฉพาะงานที่ปิดในวันที่เลือก (YYYY-MM-DD) */
  onNavigateCompletedDay: (day: string) => void;
}

export default function OverviewView({
  jobs,
  transport = [],
  monthFilter,
  setMonthFilter,
  year,
  setYear,
  onSelectJobNo,
  onNavigateJobs,
  onNavigateCompletedDay,
}: OverviewViewProps) {
  // ปีที่มีข้อมูล (ล่าสุดก่อน) ถ้าเลือกเดือนไว้ ปีต้องตรงกับเดือนนั้น
  const years = useMemo(() => {
    const set = new Set<number>();
    jobs.forEach((j) => {
      const m = getJobMonth(j);
      if (m) set.add(Number(m.slice(0, 4)));
    });
    return Array.from(set).sort((a, b) => b - a);
  }, [jobs]);
  const activeYear =
    monthFilter !== "all"
      ? Number(monthFilter.slice(0, 4))
      : year !== null && years.includes(year)
      ? year
      : years[0] ?? new Date().getFullYear();
  // การ์ด "ปิดงานวันนี้": นับชุดงานเดียวกับทะเบียนชิปเมนท์ (ไม่รวมงาน Freight) และไม่ขึ้นกับตัวกรองเดือน
  const shipmentJobs = useMemo(() => withoutFreightJobs(jobs), [jobs]);
  const { completedMap, today } = useCompletedMap(shipmentJobs);
  const dayStats = useMemo(() => buildDayStats(shipmentJobs, completedMap), [shipmentJobs, completedMap]);

  /* ==========================================================================
   * 1. COMPUTED STATISTICS (MEMOIZED)
   * คำนวณสรุปสถิติ KPI ตามเงื่อนไขเดือนที่เลือก เพื่อให้ Dashboard อัปเดตทันที
   * ========================================================================== */
  // งาน SH ที่ไม่มี ETA/ETD ของตัวเอง → ยืมจากงาน Join (เช่น SH… Join SI…)
  const jobsWithDeadline = useMemo(() => withJoinDeadlines(jobs), [jobs]);
  const yearJobs = useMemo(
    () => jobsWithDeadline.filter((j) => getJobMonth(j)?.startsWith(`${activeYear}-`)),
    [jobsWithDeadline, activeYear]
  );
  const monthOptions = [
    { key: "all", label: "ทุกเดือน" },
    ...MONTHS.map((m, i) => ({
      key: `${activeYear}-${String(i + 1).padStart(2, "0")}`,
      label: `${m} ${String(activeYear).slice(2)}`,
    })),
  ];

  /* ==========================================================================
   * 1. COMPUTED STATISTICS (MEMOIZED)
   * คำนวณสรุปสถิติ KPI ตามเงื่อนไขเดือนที่เลือก เพื่อให้ Dashboard อัปเดตทันที
   * ========================================================================== */
  const stats = useMemo(() => {
    const targetJobs =
      monthFilter === "all"
        ? yearJobs
        : yearJobs.filter((j) => getJobMonth(j) === monthFilter);

    // 1.1 นับจำนวนงานตามสถานะหลัก
    const byStatus: Record<string, number> = {
      Completed: 0,
      "In Progress": 0,
      Cancelled: 0,
      Booking: 0,
    };

    // 1.2 นับจำนวนงานตามสถานะย่อยใน Excel (Job Control, Job Waiting, ฯลฯ)
    const byDetail: Record<string, number> = {
      Control: 0,
      Waiting: 0,
      Completed: 0,
      Cancelled: 0,
    };

    let overdue = 0;
    const customers = new Set<string>();

    for (const job of targetJobs) {
      byStatus[job.status] = (byStatus[job.status] || 0) + 1;
      if (job.statusDetail) {
        byDetail[job.statusDetail] = (byDetail[job.statusDetail] || 0) + 1;
      }
      if (job.consignee || job.customer) {
        customers.add(job.consignee || job.customer);
      }
      const age = daysOpen(job);
      if (isOpen(job) && age !== null && age > 0) overdue += 1;
    }

    // 1.3 จำแนกสถานะงานตามลำดับ FWD System (ดู classifyJob ด้านบน)

    // 1.4 สร้างรายการ 6 หมวดบริการ
    const matrixDefs = [
      { key: "SEA Import", name: "SEA Import", code: "SEA-IMP", color: "#9a3412", isTransport: false },
      { key: "SEA Export", name: "SEA Export", code: "SEA-EXP", color: "#ea580c", isTransport: false },
      { key: "AIR Import", name: "AIR Import", code: "AIR-IMP", color: "#0d7a5f", isTransport: false },
      { key: "AIR Export", name: "AIR Export", code: "AIR-EXP", color: "#5288b6", isTransport: false },
      { key: "Transport",  name: "Transport",  code: "TRN",     color: "#d97706", isTransport: true },
      { key: "Freight",    name: "Freight",    code: "FRT",     color: "#9c6644", isTransport: false },
    ];

    const matrixRows = matrixDefs.map((def) => {
      const list = targetJobs.filter(
        (j) => (j.service || "").toUpperCase() === def.key.toUpperCase()
      );
      const booking = list.filter((j) => classifyJob(j) === "Booking").length;
      const control = list.filter((j) => classifyJob(j) === "Control").length;
      const waiting = list.filter((j) => classifyJob(j) === "Waiting").length;
      const completed = list.filter((j) => classifyJob(j) === "Completed").length;
      return {
        ...def,
        total: list.length,
        booking,
        control,
        waiting,
        completed,
        // ใช้ classifyJob เหมือนสถานะอื่น เพื่อให้ Booking+Control+Waiting+Complete+Cancelled = Total
        cancelled: list.filter((j) => classifyJob(j) === "Cancelled").length,
      };
    });

    const matrixTotals = {
      total: matrixRows.reduce((acc, r) => acc + r.total, 0),
      booking: matrixRows.reduce((acc, r) => acc + r.booking, 0),
      control: matrixRows.reduce((acc, r) => acc + r.control, 0),
      waiting: matrixRows.reduce((acc, r) => acc + r.waiting, 0),
      completed: matrixRows.reduce((acc, r) => acc + r.completed, 0),
      cancelled: matrixRows.reduce((acc, r) => acc + (r.cancelled || 0), 0),
    };

    const services = matrixRows;

    // รวบรวมแนวโน้มปริมาณงานรายเดือน
    const monthMap = new Map<
      string,
      { month: string; total: number; completed: number }
    >();
    for (const job of yearJobs) {
      const mKey = getJobMonth(job);
      if (!mKey) continue;

      if (!monthMap.has(mKey)) {
        monthMap.set(mKey, { month: mKey, total: 0, completed: 0 });
      }
      const m = monthMap.get(mKey)!;
      m.total += 1;
      if (job.status === "Completed") m.completed += 1;
    }
    const months = Array.from(monthMap.values())
      .filter((m) => m.month >= `${activeYear}-06`)
      .sort((a, b) => a.month.localeCompare(b.month));

    // คำนวณงานค้างเลยกำหนด
    const allOverdueJobs = yearJobs
      .map((j) => ({ ...j, _age: daysOpen(j) }))
      .filter((j) => isOpen(j) && j._age !== null && j._age > 0)
      .sort((a, b) => (b._age || 0) - (a._age || 0));

    const monthOverdueJobs = targetJobs
      .map((j) => ({ ...j, _age: daysOpen(j) }))
      .filter((j) => isOpen(j) && j._age !== null && j._age > 0)
      .sort((a, b) => (b._age || 0) - (a._age || 0));

    const isShowingAllFallback =
      monthFilter !== "all" && monthOverdueJobs.length === 0 && allOverdueJobs.length > 0;

    // แสดงงานค้างทั้งหมด (ไม่ตัด 10 รายการ — ตารางเลื่อนได้)
    const exceptions = isShowingAllFallback
      ? allOverdueJobs
      : (monthOverdueJobs.length > 0 ? monthOverdueJobs : allOverdueJobs);

    const allOverdueCount = allOverdueJobs.length;
    const transportCount = targetJobs.filter((j) => j.service === "Transport").length;
    const totalWithTransport = targetJobs.length;
    const shipmentCount = totalWithTransport - transportCount;
    const total = totalWithTransport;
    const completed = byStatus.Completed || 0;
    const open = (byStatus["In Progress"] || 0) + (byStatus.Booking || 0);

    // แยก 3 ส่วนสำหรับ KPI: Shipment (SEA/AIR) · Transport · Freight
    const jobSegment = (list: JobRecord[]) => ({
      total: list.length,
      completed: list.filter((j) => j.status === "Completed").length,
      open: list.filter((j) => isOpen(j)).length,
      booking: list.filter((j) => classifyJob(j) === "Booking").length,
      control: list.filter((j) => classifyJob(j) === "Control").length,
      waiting: list.filter((j) => classifyJob(j) === "Waiting").length,
      overdue: list.filter((j) => {
        const age = daysOpen(j);
        return isOpen(j) && age !== null && age > 0;
      }).length as number | null,
    });
    const segments = {
      shipment: jobSegment(targetJobs.filter((j) => j.service !== "Transport" && j.service !== "Freight")),
      transport: jobSegment(targetJobs.filter((j) => j.service === "Transport")),
      freight: jobSegment(targetJobs.filter((j) => j.service === "Freight")),
    };

    const bookingCount = matrixTotals.booking;
    const controlCount = matrixTotals.control;
    const waitingCount = matrixTotals.waiting;

    return {
      total,
      shipmentCount,
      transportCount,
      totalWithTransport,
      allJobsCount: yearJobs.length,
      allTransportCount: transport.length,
      completed,
      open,
      overdue,
      allOverdueCount,
      isShowingAllFallback,
      customers: customers.size,
      byStatus,
      byDetail,
      bookingCount,
      controlCount,
      waitingCount,
      services,
      segments,
      matrixRows,
      matrixTotals,
      months,
      exceptions,
    };
  }, [yearJobs, activeYear, transport, monthFilter]);

  /* ==========================================================================
   * 1.1 MULTI-SERVICE & TRANSPORT TREND DATA (12 เดือน & รายวัน 1-31)
   * ========================================================================== */
  const THAI_MONTH_NAMES = [
    "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
    "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
  ];
  const THAI_MONTH_SHORT = [
    "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
    "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."
  ];

  // นับงานแยกตามบริการของรายการงานที่ส่งเข้ามา
  const countByService = (list: JobRecord[]) => {
    const si = list.filter((j) => j.service === "SEA Import").length;
    const se = list.filter((j) => j.service === "SEA Export").length;
    const ai = list.filter((j) => j.service === "AIR Import").length;
    const ae = list.filter((j) => (j.service || "").toUpperCase().includes("AIR EXP")).length;
    const trn = list.filter((j) => j.service === "Transport").length;
    const frt = list.filter((j) => j.service === "Freight").length;
    return {
      total: si + se + ai + ae + frt,
      seaImport: si,
      seaExport: se,
      airImport: ai,
      airExport: ae,
      transport: trn,
      freight: frt,
      completed: list.filter((j) => j.status === "Completed").length,
    };
  };

  // วันที่อ้างอิงของงาน: Export ใช้ ETD, Import ใช้ ETA (ไม่มีค่อย fallback วันอื่น)
  const jobDayKey = (j: JobRecord) => {
    const s = (j.service || "").toLowerCase();
    const jn = (j.jobNo || "").toUpperCase();
    const isExp = s.includes("export") || isExportNo(jn);
    const isImp = s.includes("import") || isImportNo(jn);
    const d = isExp
      ? j.etd || j.eta || j.jobDate
      : isImp
        ? j.eta || j.etd || j.jobDate
        : j.etd || j.eta || j.jobDate;
    return String(d || "");
  };

  const buildMonths = (list: JobRecord[]) =>
    Array.from({ length: 12 }, (_, idx) => {
      const mKey = `${activeYear}-${String(idx + 1).padStart(2, "0")}`;
      return {
        key: mKey,
        label: THAI_MONTH_SHORT[idx],
        fullLabel: `${THAI_MONTH_NAMES[idx]} ${activeYear}`,
        ...countByService(list.filter((j) => getJobMonth(j) === mKey)),
      };
    });

  // เดือนเริ่มต้นของกราฟรายวัน: เดือนล่าสุดที่มีงานและยังไม่เกินเดือนปัจจุบัน
  const dataMonths = yearJobs.map((j) => getJobMonth(j)!).sort();
  const nowMonth = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 7);
  const defaultMonth =
    dataMonths.filter((m) => m <= nowMonth).pop() ?? dataMonths.pop() ?? `${activeYear}-01`;
  const activeTargetMonth = monthFilter === "all" ? defaultMonth : monthFilter;

  const buildDaily = (list: JobRecord[]) => {
    const [year, month] = activeTargetMonth.split("-").map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    // จับงานทั้งหมดจากวัน ETD/ETA โดยตรง (ไม่อิงเดือนของชีต) — งานที่ ETD/ETA ตกเดือนนี้จะถูกนับครบ
    const monthJobs = list.filter((j) => jobDayKey(j).startsWith(activeTargetMonth));
    const monthName = THAI_MONTH_SHORT[(month || 11) - 1] || "";
    return Array.from({ length: daysInMonth }, (_, idx) => {
      const day = idx + 1;
      const dKey = `${activeTargetMonth}-${String(day).padStart(2, "0")}`;
      return {
        key: dKey,
        label: String(day),
        fullLabel: `วันที่ ${day} ${monthName} ${activeYear}`,
        ...countByService(monthJobs.filter((j) => jobDayKey(j).startsWith(dKey))),
      };
    });
  };

  // ข้อมูลกราฟ Overall (รวมทุกสถานะงาน ทั้งรายวัน 1-31 และรายเดือน 1-12)
  const overallChart = useMemo(
    () => ({
      months: buildMonths(yearJobs),
      daily: buildDaily(jobsWithDeadline),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [yearJobs, jobsWithDeadline, activeTargetMonth]
  );


  /* ==========================================================================
   * 2. RENDER UI
   * ========================================================================== */
  return (
    <div className="space-y-6">
      {/* SECTION 1: FREIGHT TIMELINE SCRUBBER (แถบเลือกเดือนปฏิบัติการ) */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 px-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div
            className="inline-flex rounded-lg border border-[#d6d3d1] overflow-hidden text-xs font-semibold bg-white"
            role="group"
            aria-label="ตัวกรองปี"
          >
            {years.map((y) => (
              <button
                key={y}
                type="button"
                aria-pressed={activeYear === y}
                onClick={() => {
                  setYear(y);
                  setMonthFilter("all");
                }}
                className={`px-3.5 h-9 border-l first:border-l-0 border-[#e7e5e4] cursor-pointer num ${
                  activeYear === y ? "bg-[#1c1917] text-white" : "text-[#44403c] hover:bg-[#f8f7f5]"
                }`}
              >
                {y}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-slate-700 font-semibold text-xs tracking-wide uppercase">
            <Calendar className="w-4 h-4 text-[#ea580c]" />
            <span>รอบเดือนปฏิบัติการ:</span>
          </div>

          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="ตัวกรองรอบเดือนปฏิบัติการ"
          >
            {monthOptions.map((opt) => {
              const active = monthFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setYear(activeYear);
                    setMonthFilter(opt.key);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-[background-color,color,box-shadow] duration-150 cursor-pointer ${
                    active
                      ? "bg-[#1c1917] text-white shadow-xs"
                      : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="text-xs text-slate-500 font-mono flex items-center gap-2">
          <span>
            แสดงผล: <strong>{monthFilter === "all" ? `ทั้งปี ${activeYear}` : fmtMonth(monthFilter)}</strong>
          </span>
          <span className="text-slate-400">•</span>
          <span>
            รวม <strong>{fmtNum(stats.total)}</strong> งาน
          </span>
        </div>
      </div>

      {/* SECTION 2: OPERATIONAL METRIC STRIP (ศูนย์ควบคุมชิปเมนท์ 4 เสาหลัก) */}
      <OverviewKpiCards
        stats={stats}
        onNavigateJobs={onNavigateJobs}
        extra={
          <DailyCompleteCard
            stats={dayStats}
            today={today}
            selectedDay={null}
            onSelectDay={(day) => onNavigateCompletedDay(day ?? today)}
            hint="คลิกตัวเลขเพื่อดูงานในทะเบียนชิปเมนท์"
          />
        }
      />

      {/* SECTION 3: SERVICE BREAKDOWN (สัดส่วน 6 บริการหลัก: Bars vs Matrix) */}
      <ServiceBreakdown monthFilter={monthFilter} stats={stats} />

      {/* SECTION 3.5: กราฟภาพรวมรายวัน (Daily Overall Volume Trend — วันที่ 1 - 31) */}
      <section className="bg-white rounded-xl border border-slate-200/90 p-5 lg:p-6 flex flex-col shadow-xs">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[#1c1917]">
              ภาพรวมปริมาณงานรายวัน (Daily Overall Trend — ทุกวัน วันที่ 1–31)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              ปริมาณงานรวมทุกสถานะในแต่ละวัน แยกสีตามประเภทบริการ (SEA Import, SEA Export, AIR Import, AIR Export, Transport, Freight) · สลับดูรายเดือนได้
            </p>
          </div>
          <span className="text-xs font-mono font-semibold text-[#1c1917] bg-[#eaf4fc] px-2.5 py-1 rounded-md border border-[#9a3412]/15">
            รอบเดือน: {fmtMonth(activeTargetMonth)}
          </span>
        </div>
        <TrendChart
          defaultViewMode="daily"
          monthsData={overallChart.months}
          dailyData={overallChart.daily}
          activeMonth={monthFilter}
          year={activeYear}
          defaultMonth={defaultMonth}
          onSelectMonth={(m) => {
            setYear(activeYear);
            setMonthFilter(m);
          }}
        />
      </section>

      {/* SECTION 5: ACTIONABLE OVERDUE EXCEPTIONS TABLE */}
      <OverdueJobsTable
        monthFilter={monthFilter}
        setMonthFilter={(m) => {
          setYear(activeYear);
          setMonthFilter(m);
        }}
        stats={stats}
        onSelectJobNo={onSelectJobNo}
        onNavigateJobs={onNavigateJobs}
      />
    </div>
  );
}
