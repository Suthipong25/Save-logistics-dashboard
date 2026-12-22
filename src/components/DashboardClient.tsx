"use client";

/**
 * ============================================================================
 * PERKIN LOGISTICS DASHBOARD — MAIN CLIENT ORCHESTRATOR
 * ============================================================================
 * ไฟล์คอมโพเนนต์หลักที่ทำหน้าที่เป็น Orchestrator ควบคุมหน้าจอทั้งหมดของ Dashboard
 * 
 * สถาปัตยกรรมและการแบ่งโมดูล (Component Architecture):
 * 1. OverviewView: ภาพรวม KPI, สัดส่วนบริการ 5 หมวด, กราฟแนวโน้ม, และคิวงานค้าง
 * 2. JobsTable: ตารางงานทั้งหมด ค้นหา กรองเดือน กรองบริการ กรองสถานะ และ Pagination
 * 3. TransportTable: ตารางเดินรถในประเทศ แยกขนาดตู้ 40' HC/DC, 20' DC, รถบรรทุก
 * 4. SafetyRecoveryView: ระบบความปลอดภัย สำรอง Snapshot กู้คืน และตรวจจับจุดกรอกผิด
 * 5. JobDrawer: หน้าต่างสไลด์ดูรายละเอียด e-Customs 0409 และแก้ไขข้อมูล Web-to-Excel
 * 
 * การเชื่อมต่อข้อมูลแบบ Real-time:
 * - Silent Auto-polling: ดึงข้อมูลสดจาก SharePoint ทุกๆ 15 วินาที ผ่าน `/api/sync`
 * - Two-Way Web-to-Excel Sync: เมื่อแก้ไขใน JobDrawer ข้อมูลจะถูกเขียนลง Excel
 *   บน OneDrive ตรงแถวของงานนั้นผ่าน Microsoft Graph API
 * ============================================================================
 */

import React, { useState, useEffect, useMemo } from "react";
import {
  JobRecord,
  TransportRecord,
  QualityReport,
  AdvanceRecord,
  QualityAlertsReport,
  SnapshotManifestEntry,
  FinanceRecord,
} from "@/types/dashboard";
import { fmtNum, fmtDate, withJoinDeadlines, withJoinBookingStatus } from "@/lib/dashboard-helpers";
import { freightToJobRecord, type FreightDataset } from "@/lib/freight-parser";
import type { DeferrableDataset, PageKey } from "@/lib/page-data";
import dynamic from "next/dynamic";

// นำเข้าคอมโพเนนต์ย่อยที่แยกส่วนไว้ในโฟลเดอร์ src/components/dashboard/
// หน้าแรก (ภาพรวม) และ JobDrawer (แสดงทุกหน้า) โหลดมากับไฟล์หลัก — หน้าอื่นแยกไฟล์ โหลดเมื่อเปิดหน้านั้น
import OverviewView from "./dashboard/OverviewView";
import JobDrawer from "./dashboard/JobDrawer";
import { useDeferredDatasets } from "./dashboard/useDeferredDatasets";
import { TableSkeleton } from "./dashboard/Skeleton";

const viewLoading = () => <TableSkeleton />;
const JobsTable = dynamic(() => import("./dashboard/JobsTable"), { loading: viewLoading });
const TransportTable = dynamic(() => import("./dashboard/TransportTable"), { loading: viewLoading });
const SafetyRecoveryView = dynamic(() => import("./dashboard/SafetyRecoveryView"), { loading: viewLoading });
const FinanceView = dynamic(() => import("./dashboard/FinanceView"), { loading: viewLoading });
const CompanyJobsView = dynamic(() => import("./dashboard/CompanyJobsView"), { loading: viewLoading });
const StagingUploadView = dynamic(
  () => import("./dashboard/StagingUploadView").then((m) => m.StagingUploadView),
  { loading: viewLoading },
);
const FreightView = dynamic(() => import("./dashboard/FreightView"), { loading: viewLoading });

import {
  LayoutDashboard,
  Briefcase,
  Truck,
  Wallet,
  UploadCloud,
  Globe2,
  ShieldCheck,
  Menu,
  Search,
  RefreshCw,
  FileSpreadsheet,
  ExternalLink,
  CheckCircle2,
  Building2,
} from "lucide-react";

/* ============================================================================
 * 1. TYPES & PAGE METADATA CONFIGURATION
 * ============================================================================ */

const PAGE_META: Record<PageKey, { title: string; sub: string }> = {
  overview: {
    title: "ภาพรวมงานปฏิบัติการ",
    sub: "ศูนย์ควบคุมชิปเมนท์ การเดินเรือ เที่ยวบิน และงานรถขนส่งในประเทศ",
  },
  jobs: {
    title: "ทะเบียนงานชิปเมนท์",
    sub: "สถานะงานนำเข้า-ส่งออกทางเรือ ทางอากาศ และเฟรท ประจำปี 2026",
  },
  transport: {
    title: "ตารางเดินรถในประเทศ",
    sub: "สถานะตู้คอนเทนเนอร์ 20'/40' และรถบรรทุกขนส่งสินค้า",
  },
  companies: {
    title: "จำนวนงานรายบริษัท",
    sub: "Top 10 บริษัท จำนวนงานต่อปี ต่อเดือน และปริมาณงานรายเดือน",
  },
  finance: {
    title: "Revenue / Cost / Net Profit",
    sub: "สรุปรายรับ ต้นทุน และกำไรสุทธิรายชิปเมนท์",
  },
  freight: {
    title: "AIR/OCEAN FREIGHT",
    sub: "งานขนส่งระหว่างประเทศ SI Ocean Import · SE Ocean Export · AI Air Import · AE Air Export",
  },
  upload: {
    title: "นำเข้าและประมวลผลไฟล์",
    sub: "ระบบผสานข้อมูลอัจฉริยะจากรายงาน FWD System เข้าสู่ฐานข้อมูลหลัก",
  },
  safety: {
    title: "ระบบสำรองและกู้คืนข้อมูล",
    sub: "ประวัติการซิงก์ จุดสำรองข้อมูล และการจัดการกู้คืนข้อมูล",
  },
};

interface DashboardClientProps {
  /** รายการงานทั้งหมดเริ่มต้นที่โหลดจาก Server Components */
  initialJobs: JobRecord[];
  /** รายการเที่ยวรถเริ่มต้น */
  initialTransport: TransportRecord[];
  /** สรุปรายงานคุณภาพข้อมูล */
  quality: QualityReport;
  /** รายการเงินทดรองจ่ายเริ่มต้น */
  initialAdvances: AdvanceRecord[];
  /** รายงานข้อผิดพลาดที่ตรวจจับได้ */
  initialQualityAlerts?: QualityAlertsReport;
  /** ประวัติ Snapshot สำหรับกู้คืน */
  initialSnapshots?: SnapshotManifestEntry[];
  /** รายรับ-ต้นทุน-กำไรรายงาน */
  finance?: FinanceRecord[];
  /** งาน AIR/OCEAN FREIGHT (SI/SE/AI/AE) */
  initialFreight?: FreightDataset;
  /** อ่านฐานข้อมูลไม่สำเร็จตอนโหลดหน้า */
  initialDbError?: boolean;
  /** ข้อความเตือนเมื่อข้อมูลไม่ได้มาจากฐานข้อมูล */
  initialDataWarning?: string | null;
  /** หน้าที่ต้องการให้แสดงเป็นหน้าแรก */
  initialPage?: PageKey;
  /** รหัส Job No ที่ต้องการเปิด Drawer ทันที (ถ้ามี) */
  initialJobNo?: string;
  /** เปิดโหมดแก้ไขทันทีหรือไม่ */
  initialEdit?: boolean;
  /** ข้อมูลชุดที่ไม่ได้ส่งมากับหน้าแรก (ดึงทีหลังผ่าน /api/dashboard?include=...) */
  deferredData?: readonly DeferrableDataset[];
}

export default function DashboardClient({
  initialJobs,
  initialTransport,
  quality,
  initialAdvances,
  initialQualityAlerts,
  initialSnapshots,
  finance: initialFinance = [],
  initialFreight,
  initialDbError = false,
  initialDataWarning = null,
  initialPage = "overview",
  initialJobNo,
  initialEdit = false,
  deferredData = [],
}: DashboardClientProps) {
  /* ==========================================================================
   * 2. STATE MANAGEMENT (DATA STORES)
   * ========================================================================== */
  // หน้าปัจจุบันที่กำลังเปิด
  const [page, setPage] = useState<PageKey>(initialPage);

  // ข้อมูลงาน ชิปเมนท์ เที่ยวรถ และเงินทดรองจ่าย
  const [jobs, setJobs] = useState<JobRecord[]>(initialJobs);
  const [transport, setTransport] = useState<TransportRecord[]>(initialTransport);
  const [finance, setFinance] = useState<FinanceRecord[]>(initialFinance);
  const [advances, setAdvances] = useState<AdvanceRecord[]>(initialAdvances);
  const [freight, setFreight] = useState<FreightDataset>(
    initialFreight ?? { records: [], generatedAt: "", sources: [] }
  );

  useEffect(() => {
    setFinance(initialFinance);
  }, [initialFinance]);

  // สถานะแหล่งข้อมูล: ใช้เตือนผู้ใช้เมื่อกำลังดูข้อมูลสำรอง
  const [dbError, setDbError] = useState(initialDbError);
  const [dataWarning, setDataWarning] = useState<string | null>(initialDataWarning);

  // ข้อมูลด้านความปลอดภัย และข้อผิดพลาดที่ระบบตรวจจับได้
  const [qualityAlerts, setQualityAlerts] = useState<QualityAlertsReport>(
    initialQualityAlerts || {
      summary: {
        dateSwapsCount: 0,
        crossSheetDupsCount: 0,
        unlinkedTransportCount: 0,
        hiddenSheetsCount: 0,
        totalAlerts: 0,
      },
      dateSwaps: [],
      crossSheetDuplicates: [],
      unlinkedTransport: [],
      hiddenSheets: [],
    }
  );
  const [snapshots, setSnapshots] = useState<SnapshotManifestEntry[]>(
    initialSnapshots || []
  );

  /* ==========================================================================
   * 3. STATE MANAGEMENT (UI CONTROLS & FILTERS)
   * ========================================================================== */
  // ควบคุมเมนู Sidebar บนมือถือ
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // ตัวกรองเดือนส่วนกลาง (แชร์ระหว่าง Overview และ Jobs Table)
  const [monthFilter, setMonthFilter] = useState<string>("all");
  const [overviewYear, setOverviewYear] = useState<number | null>(null);

  // ตัวเลือกส่งต่อการกรองเฉพาะงานเกินกำหนดจากหน้า Overview ไปยัง Jobs Table
  const [jobsOverdueOnly, setJobsOverdueOnly] = useState<boolean>(false);
  // วันที่ปิดงาน (YYYY-MM-DD) ที่เลือกจากการ์ด "ปิดงานวันนี้" ในหน้าภาพรวม
  const [jobsCompletedDay, setJobsCompletedDay] = useState<string | null>(null);

  // รหัสงานที่เปิดใน Drawer (null หากปิด Drawer)
  const [selectedJobNo, setSelectedJobNo] = useState<string | null>(
    initialJobNo || null
  );

  // รหัสงานที่เพิ่งได้รับการอัปเดต (สำหรับแสดงแถบสีไฮไลต์ Flash Animation)
  const [highlightedJobNo, setHighlightedJobNo] = useState<string | null>(null);

  // Toast แจ้งเตือนความสำเร็จ/ข้อผิดพลาด
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // สถานะการซิงก์ข้อมูลแบบเรียลไทม์
  const [lastSynced, setLastSynced] = useState<Date>(new Date());
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [mounted, setMounted] = useState<boolean>(false);

  // ตัวกรองของหน้าเงินทดรองจ่าย (Advances)
  const [advQ, setAdvQ] = useState("");
  const [advState, setAdvState] = useState("all");

  useEffect(() => {
    setMounted(true);
  }, []);

  // งาน SH… ที่ Join กับงานที่ยังเป็น Job Booking Request (รายงาน Booking ของชิปปิ้ง หรือ Freight) → แสดงเป็น Booking
  const statusJobs = useMemo(
    () => withJoinBookingStatus(jobs, jobs, freight.records.map(freightToJobRecord)),
    [jobs, freight],
  );
  // งานที่ไม่มี ETA/ETD ของตัวเอง ยืมจากงาน Join (รวม Freight) ให้ทุกหน้านับงานเลยกำหนดตรงกัน
  const viewJobs = useMemo(
    () => withJoinDeadlines(statusJobs, [...statusJobs, ...freight.records.map(freightToJobRecord)]),
    [statusJobs, freight],
  );

  // ค้นหา Job Record ที่กำลังเลือกเปิดดูใน Drawer
  const selectedJob = useMemo(
    () => jobs.find((j) => j.jobNo === selectedJobNo) || null,
    [jobs, selectedJobNo]
  );

  /* ==========================================================================
   * 4. KEYBOARD SHORTCUTS
   * คีย์ลัด Escape สำหรับปิด Drawer หรือเมนูมือถือ
   * ========================================================================== */
  // แท็บเบราว์เซอร์แสดงหัวข้อของหน้าที่เปิดอยู่
  useEffect(() => {
    document.title = `${PAGE_META[page].title} | Save Logistics`;
  }, [page]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedJobNo) {
          setSelectedJobNo(null);
        } else {
          setSidebarOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedJobNo]);

  /**
   * ฟังก์ชันแสดง Toast ข้อความแจ้งเตือนที่มุมขวาล่าง 4 วินาที
   */
  function showToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  }

  // เที่ยวรถที่ไม่ได้มากับหน้าแรก → ดึงทีหลังเมื่อเปิดหน้าที่ต้องใช้ (หรือเบื้องหลังหลังหน้าแรกแสดง)
  const deferred = useDeferredDatasets({
    initialDeferred: deferredData,
    page,
    setTransport,
    showToast,
  });

  /* ==========================================================================
   * 5. REAL-TIME DATA SYNCHRONIZATION
   * ซิงก์ข้อมูลสดจาก SharePoint Excel ผ่าน API Route
   * ========================================================================== */
  const handleSyncNow = async (silent = false) => {
    setIsSyncing(true);
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        if (!silent) showToast("รีเฟรชข้อมูลไม่สำเร็จ ข้อมูลบนหน้าจออาจไม่เป็นปัจจุบัน");
        return;
      }
      setDbError(Boolean(data.dbError));
      if (data.dbError) {
        // ไม่เอาข้อมูลสำรองมาทับข้อมูลบนหน้าจอ
        setDataWarning(
          "เชื่อมต่อฐานข้อมูลไม่สำเร็จ ข้อมูลบนหน้าจออาจไม่เป็นปัจจุบัน"
        );
        if (!silent) showToast("รีเฟรชไม่สำเร็จ: เชื่อมต่อฐานข้อมูลไม่ได้");
      } else {
        setDataWarning(data.dataWarning || null);
        if (Array.isArray(data.jobs)) setJobs(data.jobs);
        if (Array.isArray(data.transport)) {
          setTransport(data.transport);
          deferred.markLoaded(["transport"]);
        }
        if (Array.isArray(data.finance)) setFinance(data.finance);
        if (Array.isArray(data.advances)) setAdvances(data.advances);
        if (data.qualityAlerts) setQualityAlerts(data.qualityAlerts);
        if (Array.isArray(data.snapshots)) setSnapshots(data.snapshots);
        setLastSynced(new Date());
        if (!silent) {
          showToast(
            data.dataWarning ||
              `รีเฟรชข้อมูลสำเร็จ (${data.totalJobs || data.jobs.length} งาน)`
          );
        }
      }
    } catch {
      if (!silent) {
        showToast("ไม่สามารถเชื่อมต่อระบบซิงก์ข้อมูลได้ในขณะนี้");
      }
    } finally {
      setIsSyncing(false);
    }
  };

  /**
   * เมื่อแก้ไขข้อมูลใน Drawer สำเร็จ ให้อัปเดตข้อมูลใน State ของระบบทันที
   * พร้อมเปิด Flash Highlight ให้แถวงานในตาราง
   */
  const handleJobUpdated = (updatedJob: JobRecord) => {
    setJobs((prev) =>
      // เลขงานซ้ำได้ — แทนที่เฉพาะแถวเดียวกัน (id) ถ้าไม่มี id จึงใช้เลขงาน
      prev.map((j) =>
        (updatedJob.id ? j.id === updatedJob.id : j.jobNo === updatedJob.jobNo) ? updatedJob : j
      )
    );
    setHighlightedJobNo(updatedJob.jobNo);
    setTimeout(() => {
      setHighlightedJobNo((curr) => (curr === updatedJob.jobNo ? null : curr));
    }, 2500);
  };

  /* ==========================================================================
   * 7. RENDER MAIN SHELL & ROUTER
   * ========================================================================== */
  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] bg-[#f8f7f5] text-[#1c1917]">
      {/* --------------------------------------------------------------------
       * SIDEBAR NAVIGATION (Brand Warm White & Burnt-Orange Theme #ea580c)
       * -------------------------------------------------------------------- */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-[260px] bg-white text-[#1c1917] flex flex-col justify-between border-r border-[#e7e5e4] transition-transform duration-200 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="p-5">
          {/* โลโก้และข้อมูลบริษัท SAVE LOGISTICS (THAILAND) CO., LTD. */}
          <div className="pb-5 border-b border-[#e7e5e4]">
            <div className="flex items-center justify-start">
              <div className="rounded-xl bg-white p-1.5 border border-[#fed7aa]/60 shadow-2xs inline-flex items-center">
                <img
                  src="/assets/company-logo.jpg"
                  alt="Save Logistics (Thailand) Co., Ltd."
                  height={52}
                  style={{ height: "52px", maxHeight: "52px", width: "auto", objectFit: "contain" }}
                  className="h-[52px] w-auto object-contain rounded-lg"
                />
              </div>
            </div>
            <p className="text-[12px] font-semibold text-[#1c1917] truncate mt-3">
              บริษัท เซฟ โลจิสติคส์ (ประเทศไทย) จำกัด
            </p>
            <p className="text-[11px] font-mono text-[#57534e] truncate mt-0.5">
              SAVE LOGISTICS (THAILAND) CO., LTD.
            </p>
          </div>

          {/* รายการเมนูหลัก 5 ส่วน */}
          <div className="mt-6 mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#57534e]">
            ระบบปฏิบัติการ
          </div>
          <nav className="space-y-1" aria-label="เมนูหลัก">
            {[
              { id: "overview", label: "ภาพรวมงาน", icon: LayoutDashboard },
              { id: "jobs", label: "ทะเบียนชิปเมนท์", icon: Briefcase },
              { id: "transport", label: "ตารางเดินรถ", icon: Truck },
              { id: "companies", label: "งานรายบริษัท", icon: Building2 },
              { id: "finance", label: "Revenue / Cost / Profit", icon: Wallet },
              { id: "freight", label: "AIR/OCEAN FREIGHT", icon: Globe2 },
              { id: "upload", label: "นำเข้าไฟล์ FWD", icon: UploadCloud },
              {
                id: "safety",
                label: "สำรองและกู้คืน",
                icon: ShieldCheck,
              },
            ].map((item) => {
              const Icon = item.icon;
              const active = page === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setPage(item.id as PageKey);
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition-[background-color,color,border-color] duration-150 cursor-pointer ${
                    active
                      ? "bg-[#fff7ed] text-[#9a3412] border border-[#fed7aa] shadow-2xs"
                      : "text-[#44403c] border border-transparent hover:bg-[#f5f5f4] hover:text-[#1c1917]"
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? "text-[#ea580c]" : "text-[#57534e]"}`} />
                  <span className="truncate">{item.label}</span>
                  {active && (
                    <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[#ea580c]" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* --------------------------------------------------------------------
       * MAIN CONTENT AREA: HEADER + VIEWS
       * -------------------------------------------------------------------- */}
      <div className="min-w-0 flex flex-col">
        {/* Sticky Topbar */}
        <header className="sticky top-0 z-30 h-[72px] bg-white border-b border-[#e7e5e4] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-[#e7e5e4] text-[#1c1917] hover:bg-[#f8f7f5] transition-colors"
              aria-label="เปิดเมนู"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg lg:text-xl font-bold text-[#1c1917] tracking-tight truncate">
                {PAGE_META[page].title}
              </h1>
              <p className="hidden sm:block text-xs text-[#57534e] truncate mt-0.5">
                {PAGE_META[page].sub}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* ปุ่มกดรีเฟรชข้อมูล */}
            <button
              type="button"
              onClick={() => handleSyncNow(false)}
              disabled={isSyncing}
              aria-label="รีเฟรชข้อมูลจากไฟล์ระบบ"
              className="h-9 px-3.5 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-60 text-white font-semibold text-xs flex items-center gap-2 shadow-xs transition-[background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-[#ea580c] btn-press"
              title="ประมวลผลข้อมูลล่าสุดจากไฟล์ในเครื่อง"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">{isSyncing ? "กำลังซิงก์..." : "รีเฟรชข้อมูล"}</span>
            </button>

            {/* ปุ่มดาวน์โหลดไฟล์ Master Excel เพื่อนำไปอัปเดตบน SharePoint */}
            <a
              href="/api/export"
              download="2026_Booking_Report_Latest.xlsx"
              aria-label="ดาวน์โหลดไฟล์ 2026 Booking Report ล่าสุดเพื่อนำไปอัปเดตบน SharePoint"
              className="hidden sm:flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#e2d9cd] bg-white hover:bg-[#f8f7f5] text-xs font-semibold text-[#44403c] transition-[background-color,border-color] duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-[#0d7a5f] btn-press shadow-2xs"
              title="ดาวน์โหลดไฟล์ 2026 Booking Report ล่าสุดเพื่อนำไปอัปเดตบน SharePoint"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#0d7a5f]" />
              <span>ส่งออก Excel</span>
            </a>

            {/* ทางลัดไปหน้าอัปโหลดไฟล์ FWD */}
            <button
              type="button"
              onClick={() => setPage("upload")}
              aria-label="เปิดหน้าต่างอัปโหลดไฟล์ FWD และใบขน"
              className={`h-9 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-[background-color,border-color,color] duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-[#ea580c] btn-press ${
                page === "upload"
                  ? "bg-[#1c1917] border-[#1c1917] text-white shadow-xs"
                  : "bg-white border-[#e2d9cd] hover:bg-[#f8f7f5] text-[#44403c] shadow-2xs"
              }`}
              title="โยนไฟล์รายงาน FWD เพื่ออัปเดตอัตโนมัติ"
            >
              <UploadCloud className="w-4 h-4 text-[#ea580c]" />
              <span>อัปโหลด FWD</span>
            </button>
          </div>
        </header>

        {/* ------------------------------------------------------------------
         * PAGE BODY: RENDER DYNAMIC VIEW ACCORDING TO ACTIVE PAGE
         * ------------------------------------------------------------------ */}
        <main className="p-4 lg:p-8 max-w-[1600px] w-full mx-auto">
          <div key={page} className="animate-view-in space-y-6">
            {/* VIEW 1: EXECUTIVE OVERVIEW */}
            {page === "overview" && !deferred.waitingFor(page) && (
              <OverviewView
                jobs={viewJobs}
                transport={transport}
                monthFilter={monthFilter}
                setMonthFilter={setMonthFilter}
                year={overviewYear}
                setYear={setOverviewYear}
                onSelectJobNo={(jobNo) => setSelectedJobNo(jobNo)}
                onNavigateJobs={(overdueOnly) => {
                  setJobsOverdueOnly(Boolean(overdueOnly));
                  setJobsCompletedDay(null);
                  setPage("jobs");
                }}
                onNavigateCompletedDay={(day) => {
                  setJobsOverdueOnly(false);
                  setJobsCompletedDay(day);
                  setPage("jobs");
                }}
              />
            )}

            {/* VIEW 2: ALL SHIPMENTS TABLE */}
            {page === "jobs" && (
              <JobsTable
                jobs={viewJobs}
                monthFilter={monthFilter}
                setMonthFilter={setMonthFilter}
                onSelectJobNo={(jobNo) => setSelectedJobNo(jobNo)}
                initialOverdueOnly={jobsOverdueOnly}
                initialCompletedDay={jobsCompletedDay}
                highlightedJobNo={highlightedJobNo}
              />
            )}

          {/* หน้าที่รอข้อมูลชุดที่โหลดทีหลัง (เที่ยวรถ) */}
          {deferred.waitingFor(page) && <TableSkeleton />}

          {/* VIEW 3: INLAND TRANSPORT FLEET */}
          {page === "transport" && !deferred.waitingFor(page) && (
            <TransportTable
              transport={transport}
              onSelectJobNo={(jobNo) => setSelectedJobNo(jobNo)}
            />
          )}

          {/* VIEW 3.5: JOB VOLUME BY COMPANY */}
          {page === "companies" && (
            <CompanyJobsView
              jobs={jobs}
              finance={finance}
              onSelectJobNo={(jobNo) => setSelectedJobNo(jobNo)}
            />
          )}

          {/* VIEW 4: REVENUE / COST / NET PROFIT */}
          {page === "finance" && (
            <FinanceView
              jobs={jobs}
              finance={finance}
              onSelectJobNo={(jobNo) => setSelectedJobNo(jobNo)}
            />
          )}

          {/* VIEW 4.5: AIR/OCEAN FREIGHT */}
          {page === "freight" && (
            <FreightView dataset={freight} onDatasetChange={setFreight} showToast={showToast} />
          )}

          {/* VIEW 5: UPLOAD & AUTO-UPDATE PIPELINE (STAGING SANDBOX) */}
          {page === "upload" && dbError && (
            <div className="rounded-xl border border-[#e7e5e4] bg-white p-6 text-sm text-[#44403c]">
              ปิดการนำเข้าไฟล์ชั่วคราว เพราะยังอ่านฐานข้อมูลไม่ได้ การนำเข้าตอนนี้อาจเขียนข้อมูลเก่าทับข้อมูลจริง
              เมื่อฐานข้อมูลกลับมาแล้วให้โหลดหน้านี้ใหม่
            </div>
          )}
          {page === "upload" && !dbError && !deferred.waitingFor(page) && (
            <StagingUploadView
              jobs={jobs}
              transport={transport}
              onApplyUpload={(updatedJobs, summaryText, keepPage) => {
                setJobs(updatedJobs);
                if (!keepPage) setPage("overview");
                showToast(summaryText);
              }}
              onApplyTransportUpload={(updatedTransport, summaryText, keepPage) => {
                setTransport(updatedTransport);
                if (!keepPage) setPage("transport");
                showToast(summaryText);
              }}
              freight={freight}
              onFreightChange={setFreight}
              onApplyFinanceUpload={(updatedFinance) => {
                setFinance(updatedFinance);
              }}
              onSyncNow={() => handleSyncNow()}
              showToast={showToast}
            />
          )}

          {/* VIEW 6: DATA SAFETY & RECOVERY */}
          {page === "safety" && (
            <SafetyRecoveryView
              qualityAlerts={qualityAlerts}
              snapshots={snapshots}
              isSyncing={isSyncing}
              onSyncNow={() => handleSyncNow(false)}
              onSelectJobNo={(jobNo) => setSelectedJobNo(jobNo)}
            />
          )}
        </div>
      </main>
    </div>

    {/* --------------------------------------------------------------------
     * SLIDE-OVER DRAWER FOR JOB INSPECTION & WEB-TO-EXCEL EDITING
     * -------------------------------------------------------------------- */}
    <JobDrawer
      selectedJob={selectedJob}
      onClose={() => setSelectedJobNo(null)}
      onJobUpdated={handleJobUpdated}
      showToast={showToast}
    />

    {/* --------------------------------------------------------------------
     * GLOBAL TOAST NOTIFICATION WITH SMOOTH SLIDE-UP & PROGRESS COUNTDOWN
     * -------------------------------------------------------------------- */}
    {toastMsg && (
      <div
        key={toastMsg}
        role="status"
        aria-live="polite"
        className="fixed bottom-5 right-5 z-50 bg-[#1c1917] text-white pl-4 pr-5 py-3 rounded-[10px] shadow-2xl border border-white/15 flex items-center gap-2.5 text-[13.5px] animate-toast-in overflow-hidden"
      >
        <span className="w-2.5 h-2.5 rounded-full bg-[#ea580c] animate-pulse shrink-0" />
        <span className="font-medium">{toastMsg}</span>
        <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-white/10 overflow-hidden">
          <div className="h-full bg-[#ea580c] animate-toast-progress" />
        </div>
      </div>
    )}
    </div>
  );
}
