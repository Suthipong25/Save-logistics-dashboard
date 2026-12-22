/**
 * กติกาจับคู่งานเมื่อ Job No ซ้ำกันได้ (เช่น แถวชิปเมนท์กับแถว Transport ใช้เลขเดียวกัน)
 * parser, server และ client ต้องใช้ไฟล์นี้ร่วมกัน ห้ามจับคู่แบบ "แถวท้ายชนะ"
 */
import { serviceFromJobNo } from "@/domain/jobs/job-code";
import { JobRecord } from "@/types/dashboard";

/** ตัวระบุแถว: ใช้ id ของฐานข้อมูล ไฟล์ในเครื่องที่ไม่มี id ใช้เลขงาน+ชีต+แถว */
export function jobKey(j: Pick<JobRecord, "id" | "jobNo" | "sourceSheet" | "sourceRow" | "service">): string {
  return j.id || `${j.jobNo}|${j.sourceSheet || j.service || ""}|${j.sourceRow ?? ""}`;
}

/** ตัด tag โหมดขนส่งท้ายเลขงาน เช่น "SI26100024 (SEA)" -> "SI26100024" */
export function normalizeJobNo(val: string | null | undefined): string {
  return String(val || "")
    .replace(/[​-‍﻿]/g, "")
    .replace(/\s*[\(\[\{]?(SEA|AIR)[\)\]\}]?\s*$/i, "")
    .replace(/\s*-\s*(SEA|AIR)\s*$/i, "")
    .trim()
    .toUpperCase();
}

export interface MatchQuery {
  jobNo?: string | null;
  joinNo?: string | null;
  bl?: string | null;
  mbl?: string | null;
  hbl?: string | null;
  invoiceNo?: string | null;
  customer?: string | null;
}

export type MatchResult =
  | { status: "matched"; job: JobRecord }
  | { status: "none" }
  | { status: "ambiguous"; reason: string };

export interface JobMatchIndex {
  byNo: Map<string, JobRecord[]>;
  byJoin: Map<string, JobRecord[]>;
  byBl: Map<string, JobRecord[]>;
}

const text = (v: unknown) => {
  const s = String(v ?? "").trim().toUpperCase();
  return s === "—" || s === "-" || s === "ลูกค้าใหม่" ? "" : s;
};
const blValues = (r: MatchQuery) => [r.bl, r.mbl, r.hbl].map(text).filter(Boolean);

function add(map: Map<string, JobRecord[]>, key: string, job: JobRecord) {
  if (!key) return;
  const list = map.get(key);
  if (!list) map.set(key, [job]);
  else if (!list.includes(job)) list.push(job);
}

export function buildJobMatchIndex(jobs: JobRecord[]): JobMatchIndex {
  const index: JobMatchIndex = { byNo: new Map(), byJoin: new Map(), byBl: new Map() };
  for (const j of jobs) {
    add(index.byNo, normalizeJobNo(j.jobNo), j);
    add(index.byJoin, normalizeJobNo(j.joinNo), j);
    for (const bl of blValues(j)) if (bl.length >= 6) add(index.byBl, bl, j);
  }
  return index;
}

const isTransportNo = (jobNo: string) => serviceFromJobNo(jobNo) === "Transport";

/** เลขงาน Freight (SI/SE/AI/AE + 8 หลัก) */
export const FREIGHT_JOB_NO = /^(SI|SE|AI|AE)\d{8}$/;

/**
 * งานชิปปิ้ง (เลขขึ้นต้น SH) ห้ามไปจับคู่กับแถวที่ใช้เลขงาน Freight (SI/SE/AI/AE) ผ่านเลข Join หรือ B/L
 * เช่น SHSI26110112 (Join SI26100007) ต้องเป็นงานของตัวเอง ไม่ใช่รวมเข้าแถว SI26100007
 */
export function isFreightRowForShipping(incomingJobNo: string | null | undefined, candidate: JobRecord): boolean {
  return /^(SH|CB)/.test(normalizeJobNo(incomingJobNo)) && FREIGHT_JOB_NO.test(normalizeJobNo(candidate.jobNo));
}

export const TEMPORARY_JOB_NOTE = "เลขชั่วคราว (FWD ยังไม่ระบุประเภทงาน) — ข้ามจนกว่าจะได้เลขจริง เช่น SHSI, SHSE";

/**
 * เลข SH + ตัวเลข 8 หลัก คืองานที่ FWD ยังไม่ระบุประเภท และจะเปลี่ยนเลขเมื่อระบุแล้ว
 * (เช่น SH26120005 → SHSI26120009) ถ้าไม่มีเลข Join หรือเอกสารใดอ้างอิงเลย ไม่นำเข้าเป็นงานใหม่
 */
export function isTemporaryJob(r: {
  jobNo?: string | null;
  joinNo?: string | null;
  bl?: string | null;
  mbl?: string | null;
  hbl?: string | null;
  invoiceNo?: string | null;
  declarationNo?: string | null;
}): boolean {
  return (
    /^SH\d{8}$/.test(normalizeJobNo(r.jobNo)) &&
    ![r.joinNo, r.bl, r.mbl, r.hbl, r.invoiceNo, r.declarationNo].some((v) => text(v))
  );
}

/**
 * จับคู่แถวจาก "รายงานชิปเมนท์" กับงานเดิม
 * เลือกเฉพาะแถวที่ไม่ใช่ Transport (ยกเว้นเลขงานเป็นเลขขนส่งเอง) แล้วแยกด้วย B/L, invoice, ลูกค้า
 * ถ้ายังไม่เหลือแถวเดียว = ambiguous: ผู้เรียกต้องข้ามและแจ้ง ห้ามเดาหรือสร้างงานใหม่
 */
export function matchShipmentJob(index: JobMatchIndex, query: MatchQuery): MatchResult {
  const no = normalizeJobNo(query.jobNo);
  const join = normalizeJobNo(query.joinNo);
  let candidates: JobRecord[] = [];
  for (const [map, key] of [
    [index.byNo, no],
    [index.byJoin, no],
    [index.byNo, join],
    [index.byJoin, join],
  ] as const) {
    // งาน SH ข้ามแถวที่ใช้เลข Freight
    const found = key ? map.get(key)?.filter((j) => !isFreightRowForShipping(no, j)) : undefined;
    if (found?.length) {
      candidates = found;
      break;
    }
  }

  if (!candidates.length) {
    // ไม่พบเลขงาน: ใช้ B/L ได้เฉพาะเมื่อชี้ไปงานเดียว
    const byBl = new Set(
      blValues(query)
        .flatMap((bl) => index.byBl.get(bl) || [])
        .filter((j) => !isFreightRowForShipping(no, j))
    );
    if (byBl.size === 0) return { status: "none" };
    if (byBl.size > 1) return { status: "ambiguous", reason: "B/L ตรงกับหลายงาน" };
    candidates = Array.from(byBl);
  }

  if (!isTransportNo(no || join)) {
    const shipments = candidates.filter((j) => j.service !== "Transport");
    if (!shipments.length) {
      return { status: "ambiguous", reason: "เลขนี้มีเฉพาะแถว Transport ในระบบ" };
    }
    candidates = shipments;
  }

  const bls = blValues(query);
  const narrowers: Array<(j: JobRecord) => boolean> = [
    (j) => blValues(j).some((v) => bls.includes(v)),
    (j) => Boolean(text(query.invoiceNo)) && text(j.invoiceNo) === text(query.invoiceNo),
    (j) => Boolean(text(query.customer)) && text(j.customer) === text(query.customer),
  ];
  for (const test of narrowers) {
    if (candidates.length === 1) break;
    const next = candidates.filter(test);
    if (next.length) candidates = next;
  }

  return candidates.length === 1
    ? { status: "matched", job: candidates[0] }
    : { status: "ambiguous", reason: `เลขงานซ้ำ ${candidates.length} แถว แยกด้วย B/L, invoice, ลูกค้าไม่ได้` };
}
