"use client";

/**
 * กราฟเปรียบเทียบงานและจำนวนเงินรายเดือน (ตรงคอลัมน์ 12 เดือนเดียวกัน):
 * - แถบบน: กราฟแท่งจำนวนงาน (น้ำเงิน)
 * - แถบกลาง: กราฟแท่งคู่เปรียบเทียบ Revenue (ส้ม) กับ Cost (เทา)
 * - แถบล่าง: กราฟเส้น Profit (เขียว / จุดแดงเมื่อขาดทุน) แยกออกจากแท่ง
 */

import React, { useMemo, useState } from "react";
import { FinanceRecord, JobRecord } from "@/types/dashboard";
import { fmtNum, getJobMonth, MONTHS } from "@/lib/dashboard-helpers";
import { Wallet } from "lucide-react";

interface Props {
  finance: FinanceRecord[];
  jobs?: JobRecord[];
  year: number;
  month: number | null;
  onSelectMonth: (m: number | null) => void;
}

const COLOR = {
  jobs: "#2563eb",
  revenue: "#ea580c",
  cost: "#a8a29e",
  profit: "#0d7a5f",
  loss: "#c9252d",
};

const JOBS_HEIGHT = 120;
const JOBS_PAD_TOP = 24;
const JOBS_PAD_BOTTOM = 4;

const BAR_HEIGHT = 180;
const BAR_PAD_TOP = 20;
const BAR_PAD_BOTTOM = 4;

const LINE_HEIGHT = 126;
const LINE_PAD_TOP = 26;
const LINE_PAD_BOTTOM = 22;

const normCompany = (s: string) => s.replace(/\s+/g, " ").trim().toUpperCase();
const baht = (n: number) => `${n < 0 ? "-" : ""}฿${fmtNum(Math.round(Math.abs(n)))}`;
const short = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}K` : a.toFixed(0);
  return n < 0 ? `-${s}` : s;
};

/** ขีดแกนเป็นเลขกลมตามจำนวนช่องที่กำหนด ครอบคลุมช่วง low ถึง high */
function axisTicks(low: number, high: number, intervals: number) {
  const unit = Math.pow(10, Math.floor(Math.log10((high - low) / intervals || 1)));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 15, 20, 25]
    .map((k) => k * unit)
    .find((v) => Math.ceil(high / v) - Math.floor(low / v) <= intervals)!;
  const first = Math.floor(low / step);
  return Array.from({ length: intervals + 1 }, (_, i) => (first + i) * step);
}

const axisLabel = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `${+(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${+(a / 1e3).toFixed(2)}K` : `${+a.toFixed(2)}`;
  return n < 0 ? `-${s}` : s;
};

export default function MonthlyMoneyChart({ finance, jobs, year, month, onSelectMonth }: Props) {
  const [company, setCompany] = useState("all");
  const showJobs = Boolean(jobs);

  const yearRows = useMemo(() => finance.filter((r) => r.month?.startsWith(`${year}-`)), [finance, year]);
  const yearJobs = useMemo(
    () => (jobs || []).filter((j) => getJobMonth(j)?.startsWith(`${year}-`)),
    [jobs, year]
  );

  const companies = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of yearRows) {
      const name = r.customer?.replace(/\s+/g, " ").trim();
      if (name && !map.has(normCompany(name))) map.set(normCompany(name), name);
    }
    for (const j of yearJobs) {
      const name = j.customer?.replace(/\s+/g, " ").trim();
      if (name && !map.has(normCompany(name))) map.set(normCompany(name), name);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], "en"));
  }, [yearRows, yearJobs]);

  const activeCompany = companies.some(([k]) => k === company) ? company : "all";

  const rows = useMemo(
    () =>
      activeCompany === "all"
        ? yearRows
        : yearRows.filter((r) => normCompany(r.customer || "") === activeCompany),
    [yearRows, activeCompany]
  );

  const filteredJobs = useMemo(
    () =>
      activeCompany === "all"
        ? yearJobs
        : yearJobs.filter((j) => normCompany(j.customer || "") === activeCompany),
    [yearJobs, activeCompany]
  );

  const months = useMemo(() => {
    const arr = MONTHS.map(() => ({ jobs: 0, revenue: 0, cost: 0, profit: 0 }));
    rows.forEach((r) => {
      const m = arr[Number(r.month!.slice(5, 7)) - 1];
      m.revenue += r.revenue;
      m.cost += r.cost;
      m.profit += r.profit;
    });
    filteredJobs.forEach((j) => {
      const ym = getJobMonth(j);
      if (!ym) return;
      arr[Number(ym.slice(5, 7)) - 1].jobs += 1;
    });
    return arr;
  }, [rows, filteredJobs]);

  const scope = month === null ? months : [months[month]];
  const total = scope.reduce(
    (a, m) => ({
      jobs: a.jobs + m.jobs,
      revenue: a.revenue + m.revenue,
      cost: a.cost + m.cost,
      profit: a.profit + m.profit,
    }),
    { jobs: 0, revenue: 0, cost: 0, profit: 0 }
  );
  const unbilled = rows.filter(
    (r) => !r.revenue && !r.cost && (month === null || Number(r.month!.slice(5, 7)) - 1 === month)
  ).length;

  const jobTicks = axisTicks(0, Math.max(1, ...months.map((m) => m.jobs)), 3);
  const moneyTicks = axisTicks(0, Math.max(1, ...months.flatMap((m) => [m.revenue, m.cost])), 4);
  const profitTicks = axisTicks(
    Math.min(0, ...months.map((m) => m.profit)),
    Math.max(1, ...months.map((m) => m.profit)),
    4
  );

  const scaleY = (ticks: number[], height: number, padTop: number, padBottom: number) => (v: number) => {
    const top = ticks[ticks.length - 1];
    const bottom = ticks[0];
    return padTop + ((top - v) / (top - bottom || 1)) * (height - padTop - padBottom);
  };

  const yJobs = scaleY(jobTicks, JOBS_HEIGHT, JOBS_PAD_TOP, JOBS_PAD_BOTTOM);
  const yMoney = scaleY(moneyTicks, BAR_HEIGHT, BAR_PAD_TOP, BAR_PAD_BOTTOM);
  const yProfit = scaleY(profitTicks, LINE_HEIGHT, LINE_PAD_TOP, LINE_PAD_BOTTOM);

  const x = (i: number) => ((i + 0.5) / 12) * 100;
  // เดือนที่ไม่มียอดเงินเลยจะไม่ถูกลากเส้นผ่าน
  const hasMoneyData = months.map((m) => m.revenue !== 0 || m.cost !== 0);
  const path = months
    .map((m, i) => (hasMoneyData[i] ? `${i > 0 && hasMoneyData[i - 1] ? "L" : "M"}${x(i)},${yProfit(m.profit)}` : ""))
    .join(" ");

  const hasAny = rows.length > 0 || filteredJobs.length > 0;

  return (
    <section className="bg-white rounded-xl border border-[#e7e5e4] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-[#1c1917] flex items-center gap-2">
          <Wallet className="w-4 h-4 text-[#ea580c]" />
          {showJobs ? `เปรียบเทียบงานและจำนวนเงินรายเดือน · ปี ${year}` : `จำนวนเงินรายเดือน · ปี ${year}`}
        </h2>
        <div className="flex items-center gap-2">
          {month !== null && (
            <button
              type="button"
              onClick={() => onSelectMonth(null)}
              className="h-9 px-3 rounded-lg border border-[#fed7aa] bg-[#fff7ed] text-xs font-semibold text-[#9a3412] hover:bg-[#ffedd5] cursor-pointer"
            >
              แสดงทั้ง 12 เดือน
            </button>
          )}
          <select
            aria-label="เลือกบริษัทสำหรับกราฟเปรียบเทียบรายเดือน"
            value={activeCompany}
            onChange={(e) => setCompany(e.target.value)}
            className="h-9 px-3 max-w-full sm:max-w-[360px] rounded-lg border border-[#d6d3d1] bg-white text-xs font-semibold text-[#44403c] outline-none focus:border-[#ea580c]"
          >
            <option value="all">ทุกบริษัท</option>
            {companies.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {!hasAny ? (
        <div className="py-10 text-center text-sm text-[#57534e]">ยังไม่มีข้อมูลของปี {year}</div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#57534e]">
            {showJobs && (
              <Legend label="ปริมาณงาน (แท่ง)" value={`${fmtNum(total.jobs)} งาน`} color={COLOR.jobs} />
            )}
            <Legend label="Revenue (แท่ง)" value={baht(total.revenue)} color={COLOR.revenue} />
            <Legend label="Cost (แท่ง)" value={baht(total.cost)} color={COLOR.cost} />
            <Legend
              label={`Profit (เส้น)${total.revenue ? ` ${((total.profit / total.revenue) * 100).toFixed(1)}%` : ""}`}
              value={baht(total.profit)}
              color={total.profit < 0 ? COLOR.loss : COLOR.profit}
            />
            <Legend label="ขาดทุน" color={COLOR.loss} />
          </div>

          <div className="mt-4 overflow-x-auto overflow-y-hidden">
            <div className="min-w-[1000px]">
              {/* 1. กราฟแท่งจำนวนงานรายเดือน */}
              {showJobs && (
                <div className="flex items-start">
                  <Axis title="งาน" ticks={jobTicks} y={yJobs} height={JOBS_HEIGHT} tone="jobs" />
                  <div className="relative flex-1" style={{ height: JOBS_HEIGHT }}>
                    <div className="absolute inset-0" aria-hidden="true">
                      {jobTicks.map((t) => (
                        <span
                          key={t}
                          className={`absolute inset-x-0 border-t ${
                            t === 0 ? "border-[#a8a29e]" : "border-dashed border-[#e7e5e4]"
                          }`}
                          style={{ top: yJobs(t) }}
                        />
                      ))}
                    </div>
                    <div className="relative grid grid-cols-12 h-full">
                      {months.map((m, i) => {
                        const active = month === i;
                        const dimmed = !active && month !== null;
                        const label = `${MONTHS[i]} ${year}: ${fmtNum(m.jobs)} งาน`;
                        const barTop = yJobs(Math.max(0, m.jobs));
                        const barH = yJobs(0) - barTop;
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => onSelectMonth(active ? null : i)}
                            aria-label={label}
                            aria-pressed={active}
                            title={label}
                            className={`relative h-full rounded-t-lg cursor-pointer transition-[background-color,opacity] duration-150 hover:bg-[#f8f7f5]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ea580c] ${
                              dimmed ? "opacity-40" : ""
                            }`}
                          >
                            {m.jobs > 0 ? (
                              <>
                                <span
                                  className="absolute inset-x-0 text-center text-[11px] font-bold num text-[#1e40af]"
                                  style={{ top: Math.max(2, barTop - 16) }}
                                >
                                  {fmtNum(m.jobs)}
                                </span>
                                <span
                                  className="absolute left-1/2 -translate-x-1/2 w-[30px] max-w-[56%] rounded-t-md"
                                  style={{
                                    bottom: JOBS_HEIGHT - yJobs(0),
                                    height: Math.max(3, barH),
                                    backgroundColor: COLOR.jobs,
                                  }}
                                />
                              </>
                            ) : (
                              <span
                                className="absolute inset-x-0 text-center text-[11px] text-[#78716c]"
                                style={{ top: yJobs(0) - 18 }}
                              >
                                ·
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
              {showJobs && <MonthAxis month={month} className="mt-1 pb-3 mb-3 border-b border-[#f5f5f4]" />}

              {/* 2. กราฟแท่งคู่ Revenue vs Cost */}
              <div className="flex items-start">
                <Axis title="Rev / Cost" ticks={moneyTicks} y={yMoney} height={BAR_HEIGHT} />
                <div className="relative flex-1" style={{ height: BAR_HEIGHT }}>
                  <div className="absolute inset-0" aria-hidden="true">
                    {moneyTicks.map((t) => (
                      <span
                        key={t}
                        className={`absolute inset-x-0 border-t ${
                          t === 0 ? "border-[#a8a29e]" : "border-dashed border-[#e7e5e4]"
                        }`}
                        style={{ top: yMoney(t) }}
                      />
                    ))}
                  </div>
                  <div className="relative grid grid-cols-12 h-full">
                    {months.map((m, i) => {
                      const active = month === i;
                      const dimmed = !active && month !== null;
                      const label = `${MONTHS[i]} ${year}: Revenue ${baht(m.revenue)}, Cost ${baht(m.cost)}`;
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => onSelectMonth(active ? null : i)}
                          aria-label={label}
                          aria-pressed={active}
                          title={label}
                          className={`relative h-full rounded-t-lg cursor-pointer transition-[background-color,opacity] duration-150 hover:bg-[#f8f7f5]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ea580c] ${
                            dimmed ? "opacity-40" : ""
                          }`}
                        >
                          {hasMoneyData[i] ? (
                            <span
                              className="absolute inset-x-0 flex items-end justify-center gap-1"
                              style={{ bottom: BAR_HEIGHT - yMoney(0) }}
                            >
                              <span
                                className="w-[20px] max-w-[38%] rounded-t-md"
                                style={{
                                  height: Math.max(2, yMoney(0) - yMoney(Math.max(0, m.revenue))),
                                  backgroundColor: COLOR.revenue,
                                }}
                              />
                              <span
                                className="w-[20px] max-w-[38%] rounded-t-md"
                                style={{
                                  height: Math.max(2, yMoney(0) - yMoney(Math.max(0, m.cost))),
                                  backgroundColor: COLOR.cost,
                                }}
                              />
                            </span>
                          ) : (
                            <span
                              className="absolute inset-x-0 text-center text-[11px] text-[#78716c]"
                              style={{ top: yMoney(0) - 18 }}
                            >
                              ·
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <MonthAxis month={month} className="mt-1" />

              {/* 3. กราฟเส้น Profit แยกออกจากแท่ง + แถบสรุป 12 เดือน */}
              <div className="mt-3 pt-3 border-t border-[#f5f5f4] flex items-start">
                <Axis title="Profit" ticks={profitTicks} y={yProfit} height={LINE_HEIGHT} tone="profit" />
                <div className="relative flex-1">
                  <div className="relative" style={{ height: LINE_HEIGHT }}>
                    <div className="absolute inset-0" aria-hidden="true">
                      {profitTicks.map((t) => (
                        <span
                          key={t}
                          className={`absolute inset-x-0 border-t ${
                            t === 0 ? "border-dashed border-[#c9252d]/55" : "border-dashed border-[#e7e5e4]"
                          }`}
                          style={{ top: yProfit(t) }}
                        />
                      ))}
                    </div>
                    <svg
                      className="absolute inset-0 w-full h-full pointer-events-none"
                      viewBox={`0 0 100 ${LINE_HEIGHT}`}
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      {["#ffffff", COLOR.profit].map((stroke, layer) => (
                        <path
                          key={stroke}
                          d={path}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={layer === 0 ? 5.5 : 2.5}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          vectorEffect="non-scaling-stroke"
                        />
                      ))}
                    </svg>
                    {months.map((m, i) => {
                      if (!hasMoneyData[i]) return null;
                      const loss = m.profit < 0;
                      const color = loss ? COLOR.loss : COLOR.profit;
                      const pointTop = yProfit(m.profit);
                      const pillTop = loss ? pointTop + 8 : pointTop - 22;
                      return (
                        <span
                          key={i}
                          className={`pointer-events-none ${month !== null && month !== i ? "opacity-40" : ""}`}
                          aria-hidden="true"
                        >
                          <span
                            className="absolute w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white"
                            style={{ left: `${x(i)}%`, top: pointTop, borderColor: color }}
                          />
                          <span
                            className="absolute -translate-x-1/2 whitespace-nowrap rounded px-1 text-[11px] leading-4 font-bold num bg-white shadow-xs"
                            style={{ left: `${x(i)}%`, top: pillTop, color }}
                          >
                            {short(m.profit)}
                          </span>
                        </span>
                      );
                    })}
                  </div>

                  {/* แถบชื่อเดือนและตัวเลขสรุป งาน / R / C / P */}
                  <div className="grid grid-cols-12 mt-1">
                    {months.map((m, i) => {
                      const active = month === i;
                      const dimmed = !active && month !== null;
                      const loss = m.profit < 0;
                      const label = `${MONTHS[i]} ${year}: ${fmtNum(m.jobs)} งาน, Revenue ${baht(m.revenue)}, Cost ${baht(m.cost)}, Profit ${baht(m.profit)}`;
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => onSelectMonth(active ? null : i)}
                          aria-label={label}
                          aria-pressed={active}
                          title={label}
                          className={`flex flex-col items-center rounded-lg py-1.5 cursor-pointer transition-[background-color,opacity] duration-150 hover:bg-[#f8f7f5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ea580c] ${
                            dimmed ? "opacity-40" : ""
                          }`}
                        >
                          <span className={`text-[11px] font-semibold ${active ? "text-[#ea580c] font-bold" : "text-[#44403c]"}`}>
                            {MONTHS[i]}
                          </span>
                          {showJobs && (
                            <span className="mt-1 text-[10.5px] num font-bold text-[#1e40af]">
                              {fmtNum(m.jobs)} งาน
                            </span>
                          )}
                          <span className={`${showJobs ? "mt-0.5" : "mt-1"} text-[10.5px] num font-medium text-[#ea580c]`}>
                            R {short(m.revenue)}
                          </span>
                          <span className="text-[10.5px] num text-[#78716c]">C {short(m.cost)}</span>
                          <span
                            className="text-[10.5px] font-bold num"
                            style={{ color: loss ? COLOR.loss : COLOR.profit }}
                          >
                            P {short(m.profit)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <p className="mt-3 text-xs text-[#57534e] num">
            ข้อมูลการเงินจากรายงาน Summary Shipment By Profit (ไม่ได้กรองตามประเภทบริการ) · คลิกคอลัมน์เดือนเพื่อกรองดูรายเดือน
            {unbilled > 0 && ` · ${fmtNum(unbilled)} งานในช่วงนี้มี Revenue และ Cost เป็น 0`}
          </p>
        </>
      )}
    </section>
  );
}

interface AxisProps {
  title: string;
  ticks: number[];
  y: (v: number) => number;
  height: number;
  tone?: "neutral" | "profit" | "jobs";
}

function Axis({ title, ticks, y, height, tone = "neutral" }: AxisProps) {
  const toneClass =
    tone === "profit"
      ? "text-[#0d7a5f] font-semibold"
      : tone === "jobs"
      ? "text-[#1e40af] font-semibold"
      : "text-[#78716c]";
  return (
    <div className="relative w-16 shrink-0" style={{ height }} aria-hidden="true">
      <span className={`absolute top-0 right-2 text-[11px] font-bold ${toneClass}`}>{title}</span>
      {ticks.map((t) => (
        <span
          key={t}
          className={`absolute right-2 -translate-y-1/2 text-[10.5px] num ${
            t < 0 ? "text-[#c9252d] font-semibold" : toneClass
          }`}
          style={{ top: y(t) }}
        >
          {axisLabel(t)}
        </span>
      ))}
    </div>
  );
}

function MonthAxis({ month, className = "" }: { month: number | null; className?: string }) {
  return (
    <div className={`flex ${className}`} aria-hidden="true">
      <div className="w-16 shrink-0" />
      <div className="grid grid-cols-12 flex-1">
        {MONTHS.map((name, i) => (
          <span
            key={name}
            className={`text-center text-[11px] ${
              month === i
                ? "text-[#ea580c] font-bold"
                : `font-semibold text-[#57534e] ${month !== null ? "opacity-40" : ""}`
            }`}
          >
            {name}
          </span>
        ))}
      </div>
    </div>
  );
}

function Legend({ label, value, color }: { label: string; value?: string; color?: string }) {
  return (
    <span className="flex items-center gap-2">
      <span
        className="w-3 h-3 rounded-sm shrink-0 border border-[#a8a29e]"
        style={color ? { backgroundColor: color, borderColor: color } : undefined}
      />
      <span>{label}</span>
      {value && <span className="text-sm font-extrabold text-[#1c1917] num">{value}</span>}
    </span>
  );
}
