"use client";

import React, { useMemo, useState } from "react";
import { FinanceRecord, JobRecord } from "@/types/dashboard";
import { fmtNum, fmtMonth, MONTHS, SERVICES } from "@/lib/dashboard-helpers";
import { Search, TrendingUp, TrendingDown, Calendar } from "lucide-react";

interface FinanceViewProps {
  jobs: JobRecord[];
  finance: FinanceRecord[];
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

const PAGE_SIZE = 50;
type SortKey = "revenue" | "cost" | "netProfit";
const hasAmount = (r: { revenue: number; cost: number }) => r.revenue !== 0 || r.cost !== 0;

/** ใช้เมื่อเลขงานไม่พบในทะเบียนงาน (TE/TI ระบุประเภทจากเลขงานไม่ได้) */
function serviceFromJobNo(jobNo: string): string {
  const code = jobNo.match(/^(?:CB|SH)?(SE|SI|AE|AI)\d/i)?.[1].toUpperCase();
  const map: Record<string, string> = { SE: "SEA Export", SI: "SEA Import", AE: "AIR Export", AI: "AIR Import" };
  return code ? map[code] : "ไม่ระบุประเภท";
}

export default function FinanceView({ jobs, finance, onSelectJobNo }: FinanceViewProps) {
  const [query, setQuery] = useState("");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [profitFilter, setProfitFilter] = useState<"all" | "profit" | "loss">("all");

  const [year, setYear] = useState<number | "all" | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);

  const years = useMemo(
    () =>
      Array.from(new Set(finance.filter((r) => r.month).map((r) => Number(r.month!.slice(0, 4))))).sort(
        (a, b) => b - a
      ),
    [finance]
  );
  const activeYear = year ?? years[0] ?? new Date().getFullYear();

  const jobNos = useMemo(() => new Set(jobs.map((j) => j.jobNo)), [jobs]);

  const rows: FinanceRow[] = useMemo(() => {
    const serviceByJob = new Map(jobs.map((j) => [j.jobNo, j.service as string]));
    const filteredFinance =
      activeYear === "all"
        ? finance
        : finance.filter((r) =>
            r.month?.startsWith(
              month === null ? `${activeYear}-` : `${activeYear}-${String(month + 1).padStart(2, "0")}`
            )
          );
    return filteredFinance
      .map((r) => ({
        jobNo: r.jobNo,
        customer: r.customer,
        service: serviceByJob.get(r.jobNo) || serviceFromJobNo(r.jobNo),
        month: r.month ?? "",
        revenue: r.revenue,
        cost: r.cost,
        netProfit: r.profit,
        marginPct: r.revenue ? (r.profit / r.revenue) * 100 : 0,
      }))
      .sort((a, b) => b.month.localeCompare(a.month) || b.jobNo.localeCompare(a.jobNo));
  }, [finance, jobs, activeYear, month]);

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.jobNo.toLowerCase().includes(q) ||
        r.customer.toLowerCase().includes(q) ||
        r.service.toLowerCase().includes(q)
    );
  }, [rows, query]);

  const serviceFiltered = useMemo(
    () => (serviceFilter === "all" ? searched : searched.filter((r) => r.service === serviceFilter)),
    [searched, serviceFilter]
  );

  const serviceCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of searched) m.set(r.service, (m.get(r.service) || 0) + 1);
    return m;
  }, [searched]);

  const filtered = useMemo(() => {
    if (profitFilter === "profit") return serviceFiltered.filter((r) => hasAmount(r) && r.netProfit >= 0);
    if (profitFilter === "loss") return serviceFiltered.filter((r) => r.netProfit < 0);
    return serviceFiltered;
  }, [serviceFiltered, profitFilter]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const { key, dir } = sort;
    return [...filtered].sort((a, b) => (a[key] - b[key]) * dir || b.jobNo.localeCompare(a.jobNo));
  }, [filtered, sort]);

  /** คลิกหัวคอลัมน์: มาก→น้อย, น้อย→มาก, ยกเลิก */
  const toggleSort = (key: SortKey) => {
    setSort((cur) => (cur?.key !== key ? { key, dir: -1 } : cur.dir === -1 ? { key, dir: 1 } : null));
    setPage(0);
  };

  const counts = useMemo(() => {
    const profit = serviceFiltered.filter((r) => hasAmount(r) && r.netProfit >= 0).length;
    const loss = serviceFiltered.filter((r) => r.netProfit < 0).length;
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

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = sorted.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const selectMonth = (m: number | null) => {
    setMonth(m);
    setPage(0);
  };

  return (
    <div className="space-y-5">
      {years.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="เลือกปีที่แสดง"
            className="inline-flex rounded-lg border border-[#d6d3d1] overflow-hidden text-xs font-semibold bg-white"
          >
            <button
              type="button"
              aria-pressed={activeYear === "all"}
              onClick={() => {
                setYear("all");
                selectMonth(null);
              }}
              className={`px-3.5 h-9 border-l first:border-l-0 border-[#e7e5e4] cursor-pointer transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ea580c] ${
                activeYear === "all" ? "bg-[#1c1917] text-white" : "text-[#44403c] hover:bg-[#f8f7f5]"
              }`}
            >
              ทั้งหมด
            </button>
            {years.map((y) => (
              <button
                key={y}
                type="button"
                aria-pressed={activeYear === y}
                onClick={() => {
                  setYear(y);
                  selectMonth(null);
                }}
                className={`px-3.5 h-9 border-l first:border-l-0 border-[#e7e5e4] cursor-pointer num transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ea580c] ${
                  activeYear === y ? "bg-[#1c1917] text-white" : "text-[#44403c] hover:bg-[#f8f7f5]"
                }`}
              >
                {y}
              </button>
            ))}
          </div>
          <span className="text-xs font-semibold text-[#44403c]">
            {activeYear === "all"
              ? "ทุกปีทั้งหมด"
              : month === null
              ? `ทั้งปี ${activeYear}`
              : fmtMonth(`${activeYear}-${String(month + 1).padStart(2, "0")}`)}
          </span>
          {activeYear !== "all" && month !== null && (
            <button
              type="button"
              onClick={() => selectMonth(null)}
              className="text-xs font-semibold text-[#9a3412] hover:underline cursor-pointer"
            >
              ดูทั้งปี
            </button>
          )}
          {activeYear !== "all" && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#e7e5e4] bg-white px-3 py-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-[#44403c]">
                <Calendar className="w-4 h-4 text-[#ea580c]" aria-hidden="true" />
                รอบเดือนปฏิบัติการ:
              </span>
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="เลือกเดือน">
                {[null, ...MONTHS.map((_, i) => i)].map((m) => {
                  const active = month === m;
                  return (
                    <button
                      key={m ?? "all"}
                      type="button"
                      aria-pressed={active}
                      onClick={() => selectMonth(m)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold num cursor-pointer transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] ${
                        active ? "bg-[#1c1917] text-white shadow-xs" : "bg-[#f5f5f4] text-[#44403c] hover:bg-[#e7e5e4]"
                      }`}
                    >
                      {m === null ? "ทุกเดือน" : `${MONTHS[m]} ${String(activeYear).slice(2)}`}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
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
                onClick={() => {
                  setServiceFilter("all");
                  setPage(0);
                }}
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
                  onClick={() => {
                    setServiceFilter(active ? "all" : s.key);
                    setPage(0);
                  }}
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
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder="ค้นหาเลขงาน หรือชื่อลูกค้า..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#d6d3d1] text-sm text-[#1c1917] outline-none focus:border-[#ea580c]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="กรองตามประเภทงาน">
            {[
              ...SERVICES.map((s) => ({ key: s.key as string, label: s.code, color: s.color, count: serviceCounts.get(s.key) || 0 })),
              ...(serviceCounts.get("ไม่ระบุประเภท")
                ? [{ key: "ไม่ระบุประเภท", label: "ไม่ระบุ", color: "#78716c", count: serviceCounts.get("ไม่ระบุประเภท") || 0 }]
                : []),
              { key: "all", label: "งานชิปเมนต์รวม", color: "#a8a29e", count: searched.length },
            ].map((c) => {
              const active = serviceFilter === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setServiceFilter(active && c.key !== "all" ? "all" : c.key);
                    setPage(0);
                  }}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-[background-color,border-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] ${
                    active
                      ? "bg-[#1c1917] border-[#1c1917] text-white"
                      : "bg-white border-[#d6d3d1] text-[#44403c] hover:bg-[#f8f7f5]"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: c.color }} aria-hidden="true" />
                  {c.label}:
                  <span className={`num ${active ? "text-white" : "text-[#9a3412]"}`}>{fmtNum(c.count)}</span>
                </button>
              );
            })}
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
                onClick={() => {
                  setProfitFilter(tab.k as "all" | "profit" | "loss");
                  setPage(0);
                }}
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
                {([
                  ["revenue", "รายรับ (฿)"],
                  ["cost", "ต้นทุน (฿)"],
                  ["netProfit", "กำไรสุทธิ (฿)"],
                ] as const).map(([key, label]) => {
                  const dir = sort?.key === key ? sort.dir : 0;
                  return (
                    <th
                      key={key}
                      className="py-3 px-4 text-right"
                      aria-sort={dir === -1 ? "descending" : dir === 1 ? "ascending" : "none"}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(key)}
                        title="คลิกเพื่อเรียง: มาก→น้อย / น้อย→มาก / ยกเลิก"
                        className={`inline-flex items-center gap-1 cursor-pointer hover:text-[#ea580c] ${dir ? "text-[#ea580c]" : ""}`}
                      >
                        {label}
                        <span aria-hidden="true">{dir === -1 ? "▼" : dir === 1 ? "▲" : "↕"}</span>
                      </button>
                    </th>
                  );
                })}
                <th className="py-3 px-4 text-center">สถานะ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e7e5e4] text-sm">
              {pageRows.map((r) => {
                const isLoss = r.netProfit < 0;
                const canInspect = jobNos.has(r.jobNo);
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
                        {r.service} · {fmtMonth(r.month)}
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
                        {!hasAmount(r)
                          ? "ยังไม่มียอด"
                          : !r.revenue
                          ? "ยังไม่มีรายรับ"
                          : isLoss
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
                    {rows.length === 0
                      ? "ยังไม่มีข้อมูลรายรับ-ต้นทุนในระบบ"
                      : "ไม่พบรายการที่ตรงกับเงื่อนไข"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {filtered.length > PAGE_SIZE && (
          <div className="p-3 border-t border-[#e7e5e4] flex items-center justify-between gap-3 text-xs text-[#44403c]">
            <span className="num">
              {fmtNum(safePage * PAGE_SIZE + 1)}–{fmtNum(safePage * PAGE_SIZE + pageRows.length)} จาก{" "}
              {fmtNum(filtered.length)} งาน
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => setPage(safePage - 1)}
                className="h-8 px-3 rounded-lg border border-[#d6d3d1] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                ก่อนหน้า
              </button>
              <span className="num">
                หน้า {safePage + 1} / {pageCount}
              </span>
              <button
                type="button"
                disabled={safePage >= pageCount - 1}
                onClick={() => setPage(safePage + 1)}
                className="h-8 px-3 rounded-lg border border-[#d6d3d1] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                ถัดไป
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
