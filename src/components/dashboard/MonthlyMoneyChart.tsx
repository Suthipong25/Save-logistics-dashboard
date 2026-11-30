"use client";

/**
 * กราฟจำนวนเงินรายเดือน:
 * - แถบบน: กราฟแท่งเปรียบเทียบ Revenue (ส้ม) กับ Cost (เทา) แยกคนละสี
 * - แถบล่าง: กราฟเส้น Profit (เขียว / จุดแดงเมื่อขาดทุน) แยกออกจากแท่งชัดเจน
 */

import React, { useMemo, useState } from "react";
import { FinanceRecord } from "@/types/dashboard";
import { fmtNum, MONTHS } from "@/lib/dashboard-helpers";
import { Wallet } from "lucide-react";

interface Props {
  finance: FinanceRecord[];
  year: number;
  month: number | null;
  onSelectMonth: (m: number | null) => void;
}

const COLOR = {
  revenue: "#ea580c",
  cost: "#a8a29e",
  profit: "#0d7a5f",
  loss: "#c9252d",
};

const BAR_HEIGHT = 210;
const BAR_PAD_TOP = 24;
const BAR_PAD_BOTTOM = 4;

const LINE_HEIGHT = 136;
const LINE_PAD_TOP = 28;
const LINE_PAD_BOTTOM = 24;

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

export default function MonthlyMoneyChart({ finance, year, month, onSelectMonth }: Props) {
  const [company, setCompany] = useState("all");

  const yearRows = useMemo(() => finance.filter((r) => r.month?.startsWith(`${year}-`)), [finance, year]);

  const companies = useMemo(
    () => Array.from(new Set(yearRows.map((r) => r.customer).filter(Boolean))).sort((a, b) => a.localeCompare(b, "en")),
    [yearRows]
  );
  const activeCompany = companies.includes(company) ? company : "all";

  const rows = useMemo(
    () => (activeCompany === "all" ? yearRows : yearRows.filter((r) => r.customer === activeCompany)),
    [yearRows, activeCompany]
  );

  const months = useMemo(() => {
    const arr = MONTHS.map(() => ({ revenue: 0, cost: 0, profit: 0 }));
    rows.forEach((r) => {
      const m = arr[Number(r.month!.slice(5, 7)) - 1];
      m.revenue += r.revenue;
      m.cost += r.cost;
      m.profit += r.profit;
    });
    return arr;
  }, [rows]);

  const scope = month === null ? months : [months[month]];
  const total = scope.reduce(
    (a, m) => ({ revenue: a.revenue + m.revenue, cost: a.cost + m.cost, profit: a.profit + m.profit }),
    { revenue: 0, cost: 0, profit: 0 }
  );
  const unbilled = rows.filter(
    (r) => !r.revenue && !r.cost && (month === null || Number(r.month!.slice(5, 7)) - 1 === month)
  ).length;

  const moneyTicks = axisTicks(0, Math.max(1, ...months.flatMap((m) => [m.revenue, m.cost])), 5);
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

  const yMoney = scaleY(moneyTicks, BAR_HEIGHT, BAR_PAD_TOP, BAR_PAD_BOTTOM);
  const yProfit = scaleY(profitTicks, LINE_HEIGHT, LINE_PAD_TOP, LINE_PAD_BOTTOM);

  const x = (i: number) => ((i + 0.5) / 12) * 100;
  // เดือนที่ไม่มียอดเลยจะไม่ถูกลากเส้นผ่าน
  const hasData = months.map((m) => m.revenue !== 0 || m.cost !== 0);
  const path = months
    .map((m, i) => (hasData[i] ? `${i > 0 && hasData[i - 1] ? "L" : "M"}${x(i)},${yProfit(m.profit)}` : ""))
    .join(" ");

  return (
    <section className="bg-white rounded-xl border border-[#e7e5e4] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-[#1c1917] flex items-center gap-2">
          <Wallet className="w-4 h-4 text-[#ea580c]" /> จำนวนเงินรายเดือน · ปี {year}
        </h2>
        <select
          aria-label="เลือกบริษัทสำหรับกราฟจำนวนเงิน"
          value={activeCompany}
          onChange={(e) => setCompany(e.target.value)}
          className="h-9 px-3 max-w-full sm:max-w-[360px] rounded-lg border border-[#d6d3d1] bg-white text-xs font-semibold text-[#44403c] outline-none focus:border-[#ea580c]"
        >
          <option value="all">ทุกบริษัท</option>
          {companies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {rows.length === 0 ? (
        <div className="py-10 text-center text-sm text-[#57534e]">ยังไม่มีข้อมูลรายรับ-ต้นทุนของปี {year}</div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#57534e]">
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
              {/* 1. กราฟแท่งคู่ Revenue vs Cost */}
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
                          {hasData[i] ? (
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

              {/* 2. กราฟเส้น Profit แยกออกจากแท่ง */}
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
                      if (!hasData[i]) return null;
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

                  {/* แถบชื่อเดือนและตัวเลขสรุป R / C / P */}
                  <div className="grid grid-cols-12 mt-1">
                    {months.map((m, i) => {
                      const active = month === i;
                      const dimmed = !active && month !== null;
                      const loss = m.profit < 0;
                      const label = `${MONTHS[i]} ${year}: Revenue ${baht(m.revenue)}, Cost ${baht(m.cost)}, Profit ${baht(m.profit)}`;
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
                          <span className="mt-1 text-[10.5px] num font-medium text-[#ea580c]">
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
            ข้อมูลจากรายงาน Summary Shipment By Profit (กราฟนี้ไม่ใช้ตัวกรองประเภทบริการ)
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
  tone?: "neutral" | "profit";
}

function Axis({ title, ticks, y, height, tone = "neutral" }: AxisProps) {
  const toneClass = tone === "profit" ? "text-[#0d7a5f] font-semibold" : "text-[#78716c]";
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
