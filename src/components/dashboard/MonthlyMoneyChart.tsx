"use client";

/**
 * กราฟจำนวนเงินรายเดือน: แท่ง = Cost (แกนซ้าย), เส้น = Profit (แกนขวา สเกลแยก)
 * เดือนที่ขาดทุน: จุดและตัวเลข Profit เป็นสีแดงใต้เส้นศูนย์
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

const COLOR = { cost: "#a8a29e", profit: "#0d7a5f", loss: "#c9252d" };
const CHART_HEIGHT = 300;
const PAD_TOP = 36; // ที่ว่างสำหรับตัวเลขบนสุด
const PAD_BOTTOM = 26; // ที่ว่างสำหรับตัวเลขเดือนที่ขาดทุน

const baht = (n: number) => `${n < 0 ? "-" : ""}฿${fmtNum(Math.round(Math.abs(n)))}`;
const short = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}K` : a.toFixed(0);
  return n < 0 ? `-${s}` : s;
};

const INTERVALS = 5; // สองแกนแบ่งจำนวนช่องเท่ากัน เพื่อใช้เส้นกริดร่วมกัน

/** ขีดแกนเป็นเลขกลม INTERVALS ช่อง ครอบคลุมช่วง low ถึง high */
function axisTicks(low: number, high: number) {
  const unit = Math.pow(10, Math.floor(Math.log10((high - low) / INTERVALS || 1)));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 15, 20, 25]
    .map((k) => k * unit)
    .find((v) => Math.ceil(high / v) - Math.floor(low / v) <= INTERVALS)!;
  const first = Math.floor(low / step);
  return Array.from({ length: INTERVALS + 1 }, (_, i) => (first + i) * step);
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
  const costTicks = axisTicks(0, Math.max(1, ...months.map((m) => m.cost)));
  const profitTicks = axisTicks(
    Math.min(0, ...months.map((m) => m.profit)),
    Math.max(1, ...months.map((m) => m.profit))
  );
  const scaleY = (ticks: number[]) => (v: number) =>
    PAD_TOP + ((ticks[INTERVALS] - v) / (ticks[INTERVALS] - ticks[0])) * (CHART_HEIGHT - PAD_TOP - PAD_BOTTOM);
  const yCost = scaleY(costTicks);
  const yProfit = scaleY(profitTicks);
  // ตำแหน่งตัวเลข Profit: ปกติอยู่เหนือจุด (ขาดทุนอยู่ใต้จุด) ถ้าชนตัวเลข Cost ให้สลับฝั่ง
  const pillTop = (m: { cost: number; profit: number }) => {
    const point = yProfit(m.profit);
    const costTop = yCost(0) - 18; // ตัวเลข Cost อยู่ที่โคนแท่ง
    const spots = m.profit < 0 ? [point + 8, point - 24] : [point - 24, point + 8];
    return spots.find((top) => Math.abs(top - costTop) >= 16) ?? costTop - 18;
  };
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
            <Legend label="Revenue" value={baht(total.revenue)} />
            <Legend label="Cost (แท่ง · แกนซ้าย)" value={baht(total.cost)} color={COLOR.cost} />
            <Legend
              label={`Profit (เส้น · แกนขวา)${total.revenue ? ` ${((total.profit / total.revenue) * 100).toFixed(1)}%` : ""}`}
              value={baht(total.profit)}
              color={total.profit < 0 ? COLOR.loss : COLOR.profit}
            />
            <Legend label="ขาดทุน" color={COLOR.loss} />
          </div>

          <div className="mt-4 overflow-x-auto overflow-y-hidden">
            <div className="flex items-start min-w-[1000px]">
              <Axis title="Cost" ticks={costTicks} y={yCost} side="left" />
              <div className="relative flex-1">
              <div className="absolute inset-x-0 top-0" style={{ height: CHART_HEIGHT }} aria-hidden="true">
                {costTicks.map((t) => (
                  <span
                    key={t}
                    className={`absolute inset-x-0 border-t ${t === 0 ? "border-[#a8a29e]" : "border-dashed border-[#e7e5e4]"}`}
                    style={{ top: yCost(t) }}
                  />
                ))}
              </div>
              <div className="relative grid grid-cols-12">
                {months.map((m, i) => {
                  const active = month === i;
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
                      className={`flex flex-col items-stretch rounded-lg pb-1.5 cursor-pointer transition-[background-color,opacity] duration-150 hover:bg-[#f8f7f5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ea580c] ${
                        active ? "bg-[#fff7ed]" : month !== null ? "opacity-40" : ""
                      }`}
                    >
                      <span className="relative block" style={{ height: CHART_HEIGHT }}>
                        {hasData[i] ? (
                          <>
                            <span
                              className="absolute left-1/2 -translate-x-1/2 w-[46px] max-w-[80%] rounded-t-md"
                              style={{ top: yCost(Math.max(0, m.cost)), height: yCost(0) - yCost(Math.max(0, m.cost)), backgroundColor: COLOR.cost }}
                            />
                            <span
                              className="absolute left-1/2 -translate-x-1/2 rounded px-1 text-[11px] leading-4 font-bold num text-[#1c1917] bg-white/90"
                              style={{ top: yCost(0) - 18 }}
                            >
                              {short(m.cost)}
                            </span>
                          </>
                        ) : (
                          <span className="absolute inset-x-0 text-center text-[11px] text-[#78716c]" style={{ top: yCost(0) - 17 }}>
                            ·
                          </span>
                        )}
                      </span>
                      <span className="mt-1 text-center text-[11px] font-semibold text-[#44403c]">{MONTHS[i]}</span>
                      <span className="mt-1 text-center text-[10.5px] num text-[#78716c]">R {short(m.revenue)}</span>
                      <span
                        className="text-center text-[10.5px] font-bold num"
                        style={{ color: loss ? COLOR.loss : COLOR.profit }}
                      >
                        P {short(m.profit)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* เส้น Profit ซ้อนบนแท่ง: ไม่รับคลิก ให้คลิกทะลุไปที่คอลัมน์เดือน */}
              <div className="absolute inset-x-0 top-0 pointer-events-none" style={{ height: CHART_HEIGHT }} aria-hidden="true">
                <svg
                  className="absolute inset-0 w-full h-full"
                  viewBox={`0 0 100 ${CHART_HEIGHT}`}
                  preserveAspectRatio="none"
                >
                  {/* เส้นศูนย์ของ Profit (แกนขวา): ต่ำกว่านี้คือขาดทุน */}
                  <line
                    x1="0"
                    x2="100"
                    y1={yProfit(0)}
                    y2={yProfit(0)}
                    stroke={COLOR.loss}
                    strokeOpacity="0.55"
                    strokeDasharray="5 4"
                    vectorEffect="non-scaling-stroke"
                  />
                  {/* เส้นขาวรองพื้น ให้เส้นเขียวเด่นบนแท่งสีเทา */}
                  {["#ffffff", COLOR.profit].map((stroke, layer) => (
                    <path
                      key={stroke}
                      d={path}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={layer === 0 ? 6 : 2.5}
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
                  return (
                    <span key={i} className={month !== null && month !== i ? "opacity-40" : ""}>
                      <span
                        className="absolute w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white"
                        style={{ left: `${x(i)}%`, top: yProfit(m.profit), borderColor: color }}
                      />
                      <span
                        className="absolute -translate-x-1/2 whitespace-nowrap rounded px-1 text-[11px] leading-4 font-bold num bg-white shadow-xs"
                        style={{ left: `${x(i)}%`, top: pillTop(m), color }}
                      >
                        {short(m.profit)}
                      </span>
                    </span>
                  );
                })}
              </div>
              </div>
              <Axis title="Profit" ticks={profitTicks} y={yProfit} side="right" />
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
  side: "left" | "right";
}

function Axis({ title, ticks, y, side }: AxisProps) {
  const align = side === "left" ? "right-2" : "left-2";
  const tone = side === "left" ? "text-[#78716c]" : "text-[#0d7a5f] font-semibold";
  return (
    <div className="relative w-14 shrink-0" style={{ height: CHART_HEIGHT }} aria-hidden="true">
      <span className={`absolute top-0 text-[11px] font-bold ${align} ${tone}`}>{title}</span>
      {ticks.map((t) => (
        <span
          key={t}
          className={`absolute -translate-y-1/2 text-[10.5px] num ${align} ${t < 0 ? "text-[#c9252d] font-semibold" : tone}`}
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
