"use client";

/**
 * ============================================================================
 * COMPANY JOB VOLUME VIEW — จำนวนงานรายบริษัท
 * ============================================================================
 * - Top 10 บริษัทที่มีงานมากที่สุด (ต่อปี หรือเลือกเดือน)
 * - ปริมาณงานรายเดือนของทั้งปี (คลิกแท่งเพื่อกรองเป็นรายเดือน)
 * - คลิกบริษัทเพื่อดูรายการงานเรียงจากใหม่ไปเก่า
 * ============================================================================
 */

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { FinanceRecord, JobRecord } from "@/types/dashboard";
import MonthlyMoneyChart from "./MonthlyMoneyChart";
import {
  fmtNum,
  fmtDate,
  getJobMonth,
  isValidIso,
  MONTHS,
  SERVICES,
  statusMeta,
  serviceMeta,
} from "@/lib/dashboard-helpers";
import { Building2, Trophy, CalendarDays, X } from "lucide-react";

interface CompanyJobsViewProps {
  jobs: JobRecord[];
  finance: FinanceRecord[];
  onSelectJobNo: (jobNo: string) => void;
}

interface CompanyAgg {
  key: string;
  name: string;
  total: number; // ในขอบเขตปี/เดือน/บริการที่เลือก
  byMonth: number[]; // 12 ช่องของปีที่เลือก
  latest: string | null;
  first: string | null;
  jobs: JobRecord[]; // งานของปีที่เลือก เรียงใหม่ → เก่า
}

const normName = (s: string) => s.replace(/\s+/g, " ").trim();
const companyKey = (s: string) => normName(s).toUpperCase();

/** วันที่ที่ใช้เรียงงานใหม่ → เก่า */
function jobSortDate(j: JobRecord): string | null {
  for (const d of [j.jobDate, j.etd, j.eta]) if (isValidIso(d)) return d.slice(0, 10);
  const m = getJobMonth(j);
  return m ? `${m}-01` : null;
}

export default function CompanyJobsView({ jobs, finance, onSelectJobNo }: CompanyJobsViewProps) {
  // ปีที่มีข้อมูล (ล่าสุดก่อน)
  const years = useMemo(() => {
    const set = new Set<number>();
    jobs.forEach((j) => {
      const m = getJobMonth(j);
      if (m) set.add(Number(m.slice(0, 4)));
    });
    const arr = Array.from(set).sort((a, b) => b - a);
    return arr.length ? arr : [new Date().getFullYear()];
  }, [jobs]);

  const [year, setYear] = useState<number>(() => years[0]);
  const [month, setMonth] = useState<number | null>(null); // 0-11 หรือ null = ทั้งปี
  const [service, setService] = useState<string>("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const activeYear = years.includes(year) ? year : years[0];

  // งานในปีที่เลือก (+ กรองบริการ)
  const yearJobs = useMemo(
    () =>
      jobs.filter((j) => {
        const m = getJobMonth(j);
        if (!m || Number(m.slice(0, 4)) !== activeYear) return false;
        if (service !== "all" && j.service !== service) return false;
        return true;
      }),
    [jobs, activeYear, service]
  );

  // ปริมาณงานรายเดือนของทั้งปี
  const monthlyTotals = useMemo(() => {
    const arr = new Array(12).fill(0);
    yearJobs.forEach((j) => {
      arr[Number(getJobMonth(j)!.slice(5, 7)) - 1]++;
    });
    return arr as number[];
  }, [yearJobs]);
  const maxMonthly = Math.max(1, ...monthlyTotals);

  // รวมยอดรายบริษัท
  const companies = useMemo(() => {
    const map = new Map<string, CompanyAgg>();
    yearJobs.forEach((j) => {
      const raw = normName(j.customer || "");
      const key = raw ? companyKey(raw) : "__UNKNOWN__";
      let c = map.get(key);
      if (!c) {
        c = { key, name: raw || "ไม่ระบุชื่อบริษัท", total: 0, byMonth: new Array(12).fill(0), latest: null, first: null, jobs: [] };
        map.set(key, c);
      }
      const mi = Number(getJobMonth(j)!.slice(5, 7)) - 1;
      c.byMonth[mi]++;
      c.jobs.push(j);
      const d = jobSortDate(j);
      if (d) {
        if (!c.latest || d > c.latest) c.latest = d;
        if (!c.first || d < c.first) c.first = d;
      }
    });
    const list = Array.from(map.values());
    list.forEach((c) => {
      c.total = month === null ? c.jobs.length : c.byMonth[month];
      c.jobs.sort((a, b) => (jobSortDate(b) || "").localeCompare(jobSortDate(a) || ""));
    });
    return list;
  }, [yearJobs, month]);

  const scoped = useMemo(() => companies.filter((c) => c.total > 0), [companies]);
  const scopedTotal = useMemo(() => scoped.reduce((a, c) => a + c.total, 0), [scoped]);

  const top10 = useMemo(
    () => [...scoped].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "en")).slice(0, 10),
    [scoped]
  );
  const top10Max = Math.max(1, ...top10.map((c) => c.total));
  const top10Share = scopedTotal ? Math.round((top10.reduce((a, c) => a + c.total, 0) / scopedTotal) * 100) : 0;

  // บริษัทใหม่ในปีนี้ (ไม่เคยมีงานในปีก่อนหน้า)
  const newCompanies = useMemo(() => {
    const before = new Set<string>();
    jobs.forEach((j) => {
      const m = getJobMonth(j);
      if (m && Number(m.slice(0, 4)) < activeYear && j.customer) before.add(companyKey(j.customer));
    });
    return scoped.filter((c) => !before.has(c.key)).length;
  }, [jobs, scoped, activeYear]);

  const selected = selectedKey ? companies.find((c) => c.key === selectedKey) || null : null;
  const periodLabel = month === null ? `ปี ${activeYear}` : `${MONTHS[month]} ${activeYear}`;

  return (
    <div className="space-y-5">
      {/* ---------------- ตัวกรอง ---------------- */}
      <section className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-[#d6d3d1] overflow-hidden text-xs font-semibold bg-white">
          {years.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => {
                setYear(y);
                setMonth(null);
              }}
              className={`px-3.5 h-9 border-l first:border-l-0 border-[#e7e5e4] cursor-pointer num ${
                activeYear === y ? "bg-[#1c1917] text-white" : "text-[#44403c] hover:bg-[#f8f7f5]"
              }`}
            >
              {y}
            </button>
          ))}
        </div>

        <select
          aria-label="เลือกเดือน"
          value={month === null ? "all" : String(month)}
          onChange={(e) => setMonth(e.target.value === "all" ? null : Number(e.target.value))}
          className="h-9 px-3 rounded-lg border border-[#d6d3d1] bg-white text-xs font-semibold text-[#44403c] outline-none focus:border-[#ea580c]"
        >
          <option value="all">ทั้งปี (ต่อปี)</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={i}>
              {m} {activeYear} (ต่อเดือน)
            </option>
          ))}
        </select>

        <select
          aria-label="เลือกประเภทบริการ"
          value={service}
          onChange={(e) => setService(e.target.value)}
          className="h-9 px-3 rounded-lg border border-[#d6d3d1] bg-white text-xs font-semibold text-[#44403c] outline-none focus:border-[#ea580c]"
        >
          <option value="all">ทุกบริการ</option>
          {SERVICES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.name}
            </option>
          ))}
        </select>

        {month !== null && (
          <button
            type="button"
            onClick={() => setMonth(null)}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-[#fff7ed] border border-[#fed7aa] text-xs font-semibold text-[#9a3412] cursor-pointer"
          >
            {MONTHS[month]} {activeYear} <X className="w-3 h-3" />
          </button>
        )}
      </section>

      {/* ---------------- KPI ---------------- */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi label={`งานทั้งหมด · ${periodLabel}`} value={fmtNum(scopedTotal)} sub={`จาก ${fmtNum(scoped.length)} บริษัท`} />
        <Kpi
          label="บริษัทอันดับ 1"
          value={top10[0] ? fmtNum(top10[0].total) : "—"}
          sub={top10[0]?.name || "ยังไม่มีข้อมูล"}
          accent
        />
        <Kpi label="สัดส่วน Top 10" value={`${top10Share}%`} sub="ของงานทั้งหมดในช่วงที่เลือก" />
        <Kpi label={`บริษัทใหม่ปี ${activeYear}`} value={fmtNum(newCompanies)} sub="ไม่เคยมีงานในปีก่อนหน้า" />
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-5">
        {/* ---------------- TOP 10 ---------------- */}
        <div className="bg-white rounded-xl border border-[#e7e5e4] p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-bold text-[#1c1917] flex items-center gap-2">
              <Trophy className="w-4 h-4 text-[#ea580c]" /> Top 10 บริษัท · {periodLabel}
            </h2>
            <span className="text-xs text-[#57534e]">จำนวนงาน</span>
          </div>
          {top10.length === 0 ? (
            <Empty />
          ) : (
            <ol className="space-y-1">
              {top10.map((c, i) => (
                <li key={c.key}>
                  <button
                    type="button"
                    onClick={() => setSelectedKey(c.key)}
                    className="w-full text-left grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 px-2 py-2 rounded-lg hover:bg-[#f8f7f5] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c]"
                  >
                    <span
                      className={`w-6 h-6 rounded-full grid place-items-center text-[11px] font-bold num ${
                        i < 3 ? "bg-[#ea580c] text-white" : "bg-[#f5f5f4] text-[#57534e]"
                      }`}
                    >
                      {i + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-[#1c1917] truncate" title={c.name}>
                        {c.name}
                      </span>
                      <span className="mt-1 block h-1.5 rounded-full bg-[#f5f5f4] overflow-hidden">
                        <span
                          className="block h-full rounded-full bg-[#ea580c]"
                          style={{ width: `${(c.total / top10Max) * 100}%`, opacity: 1 - i * 0.06 }}
                        />
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block text-sm font-extrabold text-[#1c1917] num">{fmtNum(c.total)}</span>
                      <span className="block text-[11px] text-[#57534e] num">
                        {scopedTotal ? ((c.total / scopedTotal) * 100).toFixed(1) : 0}%
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>

        {/* ---------------- ปริมาณงานรายเดือน ---------------- */}
        <div className="bg-white rounded-xl border border-[#e7e5e4] p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-bold text-[#1c1917] flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[#ea580c]" /> ปริมาณงานรายเดือน · ปี {activeYear}
            </h2>
            <span className="text-xs text-[#57534e]">คลิกแท่งเพื่อดูรายเดือน</span>
          </div>
          <div className="flex-1 min-h-[220px] grid grid-cols-12 gap-1.5 sm:gap-2 items-end">
            {monthlyTotals.map((v, i) => {
              const active = month === i;
              const dim = month !== null && !active;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => setMonth(active ? null : i)}
                  aria-label={`${MONTHS[i]} ${activeYear}: ${v} งาน`}
                  aria-pressed={active}
                  className="h-full flex flex-col items-center justify-end gap-1 cursor-pointer group focus-visible:outline-none"
                >
                  <span className={`text-[10.5px] font-bold num ${v ? "text-[#1c1917]" : "text-[#a8a29e]"}`}>{v}</span>
                  <span
                    className={`w-full rounded-t-md transition-[background-color,opacity] duration-150 group-focus-visible:ring-2 group-focus-visible:ring-[#ea580c] ${
                      active ? "bg-[#c2410c]" : "bg-[#ea580c] group-hover:bg-[#c2410c]"
                    } ${dim ? "opacity-30" : ""}`}
                    style={{ height: `${Math.max(v ? 4 : 1, (v / maxMonthly) * 170)}px` }}
                  />
                  <span className={`text-[10.5px] ${active ? "font-bold text-[#9a3412]" : "text-[#57534e]"}`}>
                    {MONTHS[i]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ---------------- จำนวนเงินรายเดือน ---------------- */}
      <MonthlyMoneyChart finance={finance} year={activeYear} month={month} onSelectMonth={setMonth} />

      {/* ---------------- Drawer รายละเอียดบริษัท ---------------- */}
      {selected && (
        <CompanyPanel
          company={selected}
          year={activeYear}
          month={month}
          onClose={() => setSelectedKey(null)}
          onSelectJobNo={onSelectJobNo}
        />
      )}
    </div>
  );
}

function Kpi({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className={`rounded-xl border p-4 ${accent ? "bg-[#fff7ed] border-[#fed7aa]" : "bg-white border-[#e7e5e4]"}`}>
      <div className="text-xs font-semibold text-[#44403c] truncate">{label}</div>
      <div className={`mt-1 text-2xl font-extrabold num ${accent ? "text-[#9a3412]" : "text-[#1c1917]"}`}>{value}</div>
      <div className="mt-1 text-xs text-[#57534e] truncate" title={sub}>
        {sub}
      </div>
    </div>
  );
}

function Empty() {
  return <div className="py-10 text-center text-sm text-[#57534e]">ยังไม่มีข้อมูลงานในช่วงที่เลือก</div>;
}

function CompanyPanel({
  company,
  year,
  month,
  onClose,
  onSelectJobNo,
}: {
  company: CompanyAgg;
  year: number;
  month: number | null;
  onClose: () => void;
  onSelectJobNo: (jobNo: string) => void;
}) {
  const list = month === null ? company.jobs : company.jobs.filter((j) => Number(getJobMonth(j)!.slice(5, 7)) - 1 === month);
  const max = Math.max(1, ...company.byMonth);
  const yearTotal = company.jobs.length;
  const activeMonths = company.byMonth.filter(Boolean).length;

  // ปิดด้วย Escape (เมื่อไม่มี JobDrawer เปิดซ้อนอยู่)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector('[class*="animate-backdrop-in"]')) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // ใช้ Portal เพราะ wrapper ของหน้ามี transform (animate-view-in) ทำให้ position:fixed เพี้ยน
  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label={company.name}>
      <button type="button" aria-label="ปิด" onClick={onClose} className="absolute inset-0 bg-[#1c1917]/30" />
      <aside className="relative w-full max-w-[520px] h-full bg-white shadow-2xl flex flex-col animate-view-in">
        <header className="p-5 border-b border-[#e7e5e4] flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#fff7ed] border border-[#fed7aa] grid place-items-center shrink-0">
            <Building2 className="w-5 h-5 text-[#ea580c]" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-[#1c1917] leading-snug">{company.name}</h3>
            <p className="text-xs text-[#57534e] mt-0.5 num">
              ปี {year}: {fmtNum(yearTotal)} งาน · เฉลี่ย {(yearTotal / Math.max(1, activeMonths)).toFixed(1)} งาน/เดือน ·
              งานแรก {fmtDate(company.first)}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="ปิด" className="p-1.5 rounded-lg hover:bg-[#f5f5f4] cursor-pointer">
            <X className="w-5 h-5 text-[#57534e]" />
          </button>
        </header>

        <div className="p-5 border-b border-[#e7e5e4]">
          <div className="text-xs font-semibold text-[#44403c] mb-2">จำนวนงานต่อเดือน</div>
          <div className="grid grid-cols-12 gap-1 items-end h-[90px]">
            {company.byMonth.map((v, i) => (
              <div key={i} className="flex flex-col items-center justify-end h-full gap-0.5">
                <span className="text-[10px] font-bold num text-[#1c1917]">{v || ""}</span>
                <span
                  className={`w-full rounded-t ${month === i ? "bg-[#c2410c]" : "bg-[#ea580c]"} ${
                    month !== null && month !== i ? "opacity-30" : ""
                  }`}
                  style={{ height: `${v ? Math.max(3, (v / max) * 56) : 1}px` }}
                />
                <span className="text-[9.5px] text-[#57534e]">{MONTHS[i]}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="px-5 pt-4 pb-2 flex items-center justify-between">
          <span className="text-xs font-semibold text-[#44403c]">
            รายการงาน (ใหม่ → เก่า){month !== null ? ` · ${MONTHS[month]} ${year}` : ""}
          </span>
          <span className="text-xs text-[#57534e] num">{fmtNum(list.length)} งาน</span>
        </div>
        <ul className="flex-1 min-h-0 overflow-y-auto px-3 pb-5">
          {list.map((j) => {
            const st = statusMeta(j);
            const svc = serviceMeta(j.service);
            return (
              <li key={`${j.jobNo}-${j.sourceRow}`}>
                <button
                  type="button"
                  onClick={() => onSelectJobNo(j.jobNo)}
                  className="w-full text-left grid grid-cols-[minmax(0,1fr)_auto] gap-2 px-2 py-2.5 rounded-lg hover:bg-[#f8f7f5] cursor-pointer border-b border-[#f5f5f4]"
                >
                  <span className="min-w-0">
                    <span className="block font-mono text-[13px] font-bold text-[#1c1917]">{j.jobNo}</span>
                    <span className="block text-[11.5px] text-[#57534e] truncate">
                      <span style={{ color: svc.color }} className="font-semibold">
                        {svc.name}
                      </span>
                      {j.consignee ? ` · ${j.consignee}` : ""}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-[11.5px] text-[#44403c] whitespace-nowrap">{fmtDate(jobSortDate(j))}</span>
                    <span className={`inline-block mt-0.5 px-2 py-px rounded-full border text-[10.5px] font-semibold ${st.badge}`}>
                      {st.label}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {list.length === 0 && <li className="py-8 text-center text-sm text-[#57534e]">ไม่มีงานในช่วงที่เลือก</li>}
        </ul>
      </aside>
    </div>,
    document.body
  );
}
