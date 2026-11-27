"use client";

import React, { useMemo, useState } from "react";
import { JobRecord } from "@/types/dashboard";
import { fmtNum, SERVICES } from "@/lib/dashboard-helpers";
import { Search, TrendingUp, TrendingDown } from "lucide-react";

interface FinanceViewProps {
  jobs: JobRecord[];
  onSelectJobNo: (jobNo: string) => void;
}

interface FinanceRow {
  jobNo: string;
  customer: string;
  service: string;
  month: string;
  revenue: number;
  cost: number;
  netProfit: number;
  marginPct: number;
}

/** Deterministic hash from jobNo so SSR/client hydration never mismatches. */
function hashJobNo(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const SERVICE_BASE_REVENUE: Record<string, number> = {
  "SEA Import": 42000,
  "SEA Export": 48000,
  "AIR Import": 36000,
  "AIR Export": 39000,
  Transport: 18500,
  Freight: 29000,
};

const FALLBACK_JOBS: Pick<JobRecord, "jobNo" | "customer" | "service" | "month">[] = [
  { jobNo: "SL-2601-001", customer: "บริษัท ตัวอย่าง โลจิสติคส์ จำกัด", service: "SEA Import", month: "ม.ค." },
  { jobNo: "SL-2601-002", customer: "บริษัท สยาม เทรดดิ้ง จำกัด", service: "AIR Import", month: "ม.ค." },
  { jobNo: "SL-2602-003", customer: "บริษัท ไทย เอ็กซ์พอร์ต จำกัด", service: "SEA Export", month: "ก.พ." },
  { jobNo: "SL-2602-004", customer: "บริษัท เอเชีย คาร์โก้ จำกัด", service: "Transport", month: "ก.พ." },
  { jobNo: "SL-2603-005", customer: "บริษัท แปซิฟิค ซัพพลาย จำกัด", service: "AIR Export", month: "มี.ค." },
  { jobNo: "SL-2603-006", customer: "บริษัท โกลบอล ชิปปิ้ง จำกัด", service: "Freight", month: "มี.ค." },
];

export default function FinanceView({ jobs, onSelectJobNo }: FinanceViewProps) {
  const [query, setQuery] = useState("");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [profitFilter, setProfitFilter] = useState<"all" | "profit" | "loss">("all");

  const rows: FinanceRow[] = useMemo(() => {
    const source = (jobs.length > 0 ? jobs.slice(0, 30) : FALLBACK_JOBS) as Pick<
      JobRecord,
      "jobNo" | "customer" | "service" | "month"
    >[];

    return source.map((j) => {
      const seed = hashJobNo(j.jobNo);
      const base = SERVICE_BASE_REVENUE[j.service] ?? 32000;
      const revenue = Math.round((base + (seed % 28) * 1250) / 100) * 100;
      const isLossCase = seed % 7 === 0;
      const costRatio = isLossCase
        ? 0.98 + (seed % 11) * 0.01
        : 0.58 + (seed % 28) * 0.01;
      const cost = Math.round((revenue * costRatio) / 100) * 100;
      const netProfit = revenue - cost;
      const marginPct = revenue > 0 ? (netProfit / revenue) * 100 : 0;

      return {
        jobNo: j.jobNo,
        customer: j.customer || "ไม่ระบุลูกค้า",
        service: j.service || "SEA Import",
        month: j.month || "-",
        revenue,
        cost,
        netProfit,
        marginPct,
      };
    });
  }, [jobs]);

  const serviceFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (serviceFilter !== "all" && r.service !== serviceFilter) return false;
      if (q) {
        return (
          r.jobNo.toLowerCase().includes(q) ||
          r.customer.toLowerCase().includes(q) ||
          r.service.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [rows, query, serviceFilter]);

  const filtered = useMemo(() => {
    if (profitFilter === "profit") return serviceFiltered.filter((r) => r.netProfit >= 0);
    if (profitFilter === "loss") return serviceFiltered.filter((r) => r.netProfit < 0);
    return serviceFiltered;
  }, [serviceFiltered, profitFilter]);

  const counts = useMemo(() => {
    const profit = serviceFiltered.filter((r) => r.netProfit >= 0).length;
    const loss = serviceFiltered.length - profit;
    return { all: serviceFiltered.length, profit, loss };
  }, [serviceFiltered]);

  const totals = useMemo(() => {
    const revenue = filtered.reduce((acc, r) => acc + r.revenue, 0);
    const cost = filtered.reduce((acc, r) => acc + r.cost, 0);
    const netProfit = revenue - cost;
    const marginPct = revenue > 0 ? (netProfit / revenue) * 100 : 0;
    const costPct = revenue > 0 ? Math.min(100, (cost / revenue) * 100) : 0;
    return { revenue, cost, netProfit, marginPct, costPct };
  }, [filtered]);

  const byService = useMemo(() => {
    return SERVICES.map((svc) => {
      const items = rows.filter((r) => r.service === svc.key);
      const revenue = items.reduce((a, b) => a + b.revenue, 0);
      const cost = items.reduce((a, b) => a + b.cost, 0);
      const netProfit = revenue - cost;
      return { ...svc, count: items.length, revenue, cost, netProfit };
    }).filter((s) => s.count > 0);
  }, [rows]);

  return (
    <div className="space-y-5">
      {/* แถบแจ้งเตือนข้อมูลจำลองแบบกระชับ */}
      <div className="rounded-lg border border-[#fed7aa] bg-[#fff7ed] px-4 py-2 flex items-center justify-between gap-3 text-xs text-[#9a4800]">
        <span>
          <strong>ข้อมูลจำลอง (สำหรับทดสอบหน้าจอ)</strong> — ตัวเลขคำนวณจำลองจากเลขงานจริงในระบบ
        </span>
        <span className="font-mono font-semibold shrink-0">{rows.length} งาน</span>
      </div>

      {/* 1. สรุปตัวเลขหลัก 3 ช่องใหญ่ อ่านจบใน 3 วินาที */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-[#e7e5e4] p-5">
          <div className="text-sm font-semibold text-[#44403c]">รายรับทั้งหมด (Revenue)</div>
          <div className="mt-1.5 text-3xl font-extrabold text-[#1c1917] num">
            ฿{fmtNum(totals.revenue)}
          </div>
          <div className="mt-2 text-xs text-[#57534e] num">
            จาก {filtered.length} งาน · เฉลี่ย ฿{fmtNum(filtered.length ? Math.round(totals.revenue / filtered.length) : 0)} / งาน
          </div>
        </div>

        <div className="bg-white rounded-xl border border-[#e7e5e4] p-5">
          <div className="text-sm font-semibold text-[#44403c]">ต้นทุนทั้งหมด (Cost)</div>
          <div className="mt-1.5 text-3xl font-extrabold text-[#1c1917] num">
            ฿{fmtNum(totals.cost)}
          </div>
          <div className="mt-2.5">
            <div className="h-2 w-full rounded-full bg-[#f8f7f5] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#ea580c] transition-[width] duration-300"
                style={{ width: `${totals.costPct}%` }}
              />
            </div>
            <div className="mt-1 text-xs text-[#57534e] num">
              คิดเป็น {totals.costPct.toFixed(0)}% ของรายรับ
            </div>
          </div>
        </div>

        <div
          className={`rounded-xl border p-5 ${
            totals.netProfit >= 0
              ? "bg-[#ecfdf5]/60 border-[#a7f3d0]"
              : "bg-[#fef2f2]/60 border-[#fecaca]"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[#1c1917]">กำไรสุทธิ (Net Profit)</span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold num ${
                totals.netProfit >= 0
                  ? "bg-[#0d7a5f] text-white"
                  : "bg-[#c9252d] text-white"
              }`}
            >
              {totals.netProfit >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5" />
              )}
              {totals.marginPct.toFixed(1)}%
            </span>
          </div>
          <div
            className={`mt-1.5 text-3xl font-extrabold num ${
              totals.netProfit >= 0 ? "text-[#0d7a5f]" : "text-[#c9252d]"
            }`}
          >
            {totals.netProfit < 0 ? "-" : "+"}฿{fmtNum(Math.abs(totals.netProfit))}
          </div>
          <div className="mt-2 text-xs text-[#44403c] num">
            มีกำไร {counts.profit} งาน · ขาดทุน {counts.loss} งาน
          </div>
        </div>
      </section>

      {/* 2. ปุ่มเลือกดูตามประเภทบริการ (คลิกเพื่อกรองตารางได้ทันที) */}
      {byService.length > 0 && (
        <section aria-label="สรุปกำไรตามประเภทบริการ">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-sm font-bold text-[#1c1917]">แยกตามประเภทบริการ (คลิกเพื่อกรอง)</h2>
            {serviceFilter !== "all" && (
              <button
                type="button"
                onClick={() => setServiceFilter("all")}
                className="text-xs font-semibold text-[#9a3412] hover:underline cursor-pointer"
              >
                แสดงทุกบริการ
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {byService.map((s) => {
              const active = serviceFilter === s.key;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setServiceFilter(active ? "all" : s.key)}
                  className={`text-left rounded-xl border p-3.5 cursor-pointer transition-[background-color,border-color,box-shadow] duration-150 ${
                    active
                      ? "bg-[#fff7ed] border-[#ea580c] shadow-xs"
                      : "bg-white border-[#e7e5e4] hover:border-[#d6d3d1] hover:bg-[#f8f7f5]/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-xs font-semibold text-[#44403c]">
                    <span className="truncate">{s.name}</span>
                    <span className="font-mono text-[11px] text-[#57534e]">{s.count}</span>
                  </div>
                  <div
                    className={`mt-1.5 text-base font-extrabold num ${
                      s.netProfit >= 0 ? "text-[#0d7a5f]" : "text-[#c9252d]"
                    }`}
                  >
                    {s.netProfit < 0 ? "-" : "+"}฿{fmtNum(Math.abs(s.netProfit))}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#57534e] num truncate">
                    รับ ฿{fmtNum(s.revenue)}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. ตารางรายชิปเมนท์แบบอ่านง่าย (ลดคอลัมน์ซ้ำซ้อน เน้นตัวเลขชัด) */}
      <section className="bg-white rounded-xl border border-[#e7e5e4] overflow-hidden">
        <div className="p-4 border-b border-[#e7e5e4] flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:w-[280px]">
            <Search className="w-4 h-4 text-[#57534e] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="ค้นหาเลขงานหรือชื่อลูกค้า"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นหาเลขงาน หรือชื่อลูกค้า..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#d6d3d1] text-sm text-[#1c1917] outline-none focus:border-[#ea580c]"
            />
          </div>

          <div className="inline-flex rounded-lg border border-[#d6d3d1] overflow-hidden text-xs font-semibold">
            {[
              { k: "all", label: `ทั้งหมด (${counts.all})` },
              { k: "profit", label: `มีกำไร (${counts.profit})` },
              { k: "loss", label: `ขาดทุน (${counts.loss})` },
            ].map((tab) => (
              <button
                key={tab.k}
                type="button"
                onClick={() => setProfitFilter(tab.k as "all" | "profit" | "loss")}
                className={`px-3.5 h-9 border-l first:border-l-0 border-[#e7e5e4] cursor-pointer transition-[background-color,color] duration-150 ${
                  profitFilter === tab.k
                    ? "bg-[#1c1917] text-white"
                    : "bg-white text-[#44403c] hover:bg-[#f8f7f5]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="bg-[#f8f7f5] border-b border-[#e7e5e4] text-xs font-semibold text-[#44403c]">
                <th className="py-3 px-4">เลขงาน</th>
                <th className="py-3 px-4">ลูกค้า / ประเภทงาน</th>
                <th className="py-3 px-4 text-right">รายรับ (฿)</th>
                <th className="py-3 px-4 text-right">ต้นทุน (฿)</th>
                <th className="py-3 px-4 text-right">กำไรสุทธิ (฿)</th>
                <th className="py-3 px-4 text-center">สถานะ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e7e5e4] text-sm">
              {filtered.map((r) => {
                const isLoss = r.netProfit < 0;
                const canInspect = jobs.some((j) => j.jobNo === r.jobNo);
                return (
                  <tr
                    key={r.jobNo}
                    tabIndex={canInspect ? 0 : undefined}
                    role={canInspect ? "button" : undefined}
                    aria-label={canInspect ? `เปิดดูรายละเอียดงาน ${r.jobNo}` : undefined}
                    onClick={() => canInspect && onSelectJobNo(r.jobNo)}
                    onKeyDown={(e) => {
                      if (canInspect && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        onSelectJobNo(r.jobNo);
                      }
                    }}
                    className={`${isLoss ? "bg-[#fef2f2]/45" : ""} ${
                      canInspect
                        ? "hover:bg-[#f8f7f5] cursor-pointer focus-visible:outline-none focus-visible:bg-[#fff7ed] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ea580c]"
                        : ""
                    }`}
                  >
                    <td className="py-3.5 px-4 font-mono font-bold text-[#1c1917] whitespace-nowrap">
                      {r.jobNo}
                    </td>
                    <td className="py-3.5 px-4 max-w-[280px]">
                      <div className="font-medium text-[#1c1917] truncate">{r.customer}</div>
                      <div className="text-xs text-[#57534e] mt-0.5">
                        {r.service} · {r.month}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right num font-medium text-[#1c1917] whitespace-nowrap">
                      ฿{fmtNum(r.revenue)}
                    </td>
                    <td className="py-3.5 px-4 text-right num text-[#44403c] whitespace-nowrap">
                      ฿{fmtNum(r.cost)}
                    </td>
                    <td
                      className={`py-3.5 px-4 text-right num font-bold whitespace-nowrap ${
                        isLoss ? "text-[#c9252d]" : "text-[#0d7a5f]"
                      }`}
                    >
                      {isLoss ? "-" : "+"}฿{fmtNum(Math.abs(r.netProfit))}
                    </td>
                    <td className="py-3.5 px-4 text-center whitespace-nowrap">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold num ${
                          isLoss
                            ? "bg-[#fef2f2] text-[#c9252d] border border-[#fecaca]"
                            : r.marginPct >= 25
                            ? "bg-[#ecfdf5] text-[#0d7a5f] border border-[#a7f3d0]"
                            : "bg-[#fff7ed] text-[#9a3412] border border-[#fed7aa]"
                        }`}
                      >
                        {isLoss
                          ? `ขาดทุน ${r.marginPct.toFixed(0)}%`
                          : `กำไร ${r.marginPct.toFixed(0)}%`}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-[#57534e]">
                    ไม่พบรายการที่ตรงกับเงื่อนไข
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
