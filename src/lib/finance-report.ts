/**
 * รายงาน "Summary Shipment By Profit" (performance.xls) -> data/finance.json
 * กติกาเดียวกับ scripts/import_performance.js
 * ใช้ฝั่งเซิร์ฟเวอร์เท่านั้น
 */
import fs from "fs";
import path from "path";
import * as XLSX from "xlsx";
import { FinanceRecord } from "@/types/dashboard";

const REQUIRED = ["#", "Job No", "Customer Name", "ETD", "ETA", "Revenue", "Cost", "Net Profit"] as const;

const toNumber = (v: unknown) => Number(String(v).replace(/,/g, "")) || 0;

/** dd/mm/yyyy (หลายบรรทัดใช้บรรทัดแรก) หรือเลขวันที่ของ Excel -> yyyy-mm */
function toMonth(v: unknown): string | null {
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v);
    return d ? `${d.y}-${String(d.m).padStart(2, "0")}` : null;
  }
  const m = String(v).match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}` : null;
}

/** คืน null เมื่อไม่ใช่รายงานนี้ (ให้ตัวอ่านไฟล์ประเภทอื่นทำงานต่อ) */
export function parseFinanceReport(buffer: Buffer): FinanceRecord[] | null {
  let rows: unknown[][];
  try {
    const wb = XLSX.read(buffer, { type: "buffer" });
    rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
  } catch {
    return null;
  }

  const header = rows
    .slice(0, 15)
    .map((r) => r.map((c) => String(c).trim()))
    .find((r) => REQUIRED.every((name) => r.includes(name)));
  if (!header) return null;

  const [iNo, iJob, iCus, iEtd, iEta, iRev, iCost, iNet] = REQUIRED.map((name) => header.indexOf(name));
  const byJob = new Map<string, FinanceRecord>();
  for (const r of rows) {
    if (!/^\d+$/.test(String(r[iNo]))) continue; // ข้ามหัวตารางและแถวยอดรวม
    const jobNo = String(r[iJob]).trim();
    if (!jobNo) continue;
    // งานขาออกยึด ETD, งานขาเข้ายึด ETA (กติกาเดียวกับ getJobMonth)
    const isExport = /^(CB|SH)?(SE|AE|TE)/i.test(jobNo);
    const [a, b] = isExport ? [r[iEtd], r[iEta]] : [r[iEta], r[iEtd]];
    byJob.set(jobNo, {
      jobNo,
      customer: String(r[iCus]).replace(/\s+/g, " ").trim(),
      month: toMonth(a) || toMonth(b),
      revenue: toNumber(r[iRev]),
      cost: toNumber(r[iCost]),
      profit: toNumber(r[iNet]),
    });
  }
  return Array.from(byJob.values());
}

const financePath = () => path.join(process.cwd(), "data", "finance.json");

/** ไฟล์เดิมเสียต้องหยุด ไม่ใช่ถือว่าว่างแล้วเขียนทับ */
function readStored(): FinanceRecord[] {
  const p = financePath();
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf-8")) : [];
}

export function diffFinance(records: FinanceRecord[], storedRecords?: FinanceRecord[]) {
  const stored = new Map((storedRecords ?? readStored()).map((r) => [r.jobNo, r]));
  let added = 0;
  let changed = 0;
  for (const r of records) {
    const old = stored.get(r.jobNo);
    if (!old) added++;
    else if (
      (["customer", "month", "revenue", "cost", "profit"] as const).some((k) => old[k] !== r[k])
    )
      changed++;
  }
  const sum = (k: "revenue" | "cost" | "profit") => records.reduce((a, r) => a + r[k], 0);
  return {
    total: records.length,
    added,
    changed,
    unchanged: records.length - added - changed,
    revenue: sum("revenue"),
    cost: sum("cost"),
    profit: sum("profit"),
  };
}

/** รวมตามเลขงาน: งานในไฟล์ใหม่ทับของเดิม งานที่ไม่อยู่ในไฟล์ยังคงไว้ */
export function saveFinance(records: FinanceRecord[]): number {
  const merged = new Map(readStored().map((r) => [r.jobNo, r]));
  records.forEach((r) => merged.set(r.jobNo, r));
  const target = financePath();
  const tmp = `${target}.tmp`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(Array.from(merged.values())), "utf-8");
  fs.renameSync(tmp, target);
  return merged.size;
}

export function isFinanceRecord(r: any): r is FinanceRecord {
  return (
    typeof r?.jobNo === "string" &&
    r.jobNo.trim() !== "" &&
    typeof r.customer === "string" &&
    (r.month === null || /^\d{4}-\d{2}$/.test(r.month)) &&
    [r.revenue, r.cost, r.profit].every(Number.isFinite)
  );
}
