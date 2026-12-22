import type { ServiceKey } from "@/types/dashboard";

/*
 * เลขงาน Save: [CB|SH]<ประเภท><YYMM><ลำดับ> (ตัวนำหน้าไม่มีก็ได้)
 * SE/SI = เรือ ออก/เข้า, AE/AI = อากาศ ออก/เข้า, TE/TI = รถ (Truck) ออก/เข้า
 */
const SERVICE_BY_CODE: Record<string, ServiceKey> = {
  SE: "SEA Export",
  SI: "SEA Import",
  AE: "AIR Export",
  AI: "AIR Import",
  TE: "Transport",
  TI: "Transport",
};

export const jobTypeCode = (jobNo?: string | null): string =>
  String(jobNo || "").trim().toUpperCase().match(/^(?:CB|SH)?(SE|SI|AE|AI|TE|TI)\d/)?.[1] || "";

export function serviceFromJobNo(jobNo?: string | null): ServiceKey | null {
  if (/^(SH)?(TS|SHT)/i.test(String(jobNo || "").trim())) return "Transport";
  return SERVICE_BY_CODE[jobTypeCode(jobNo)] || null;
}

export const isExportNo = (jobNo?: string | null) => jobTypeCode(jobNo).endsWith("E");
export const isImportNo = (jobNo?: string | null) => jobTypeCode(jobNo).endsWith("I");

/**
 * งาน CB ที่เคยนำเข้าถูกคิดเป็น SEA Import ทั้งหมด: คืนค่าที่ถูกต้องตอนอ่าน (ไม่แก้ฐานข้อมูล)
 * เดือนของงานขาออกเคยคิดจาก ETA จึงย้ายไป ETD เฉพาะเมื่อสองวันห่างกันสมเหตุผล (กันวันที่พิมพ์ปีผิด)
 */
export function correctStoredJob<
  T extends { jobNo?: string | null; etd?: string | null; eta?: string | null; month?: string | null }
>(job: T): T {
  const service = /^CB/i.test(job.jobNo || "") ? serviceFromJobNo(job.jobNo) : null;
  if (!service) return job;
  const fixed = { ...job, service, serviceLabel: service };
  const { etd, eta, month } = job;
  if (!isExportNo(job.jobNo) || !etd || !eta || month !== eta.slice(0, 7)) return fixed;
  const days = (Date.parse(eta) - Date.parse(etd)) / 86400000;
  if (!(days >= 0 && days <= 120)) return fixed;
  return { ...fixed, jobDate: etd, month: etd.slice(0, 7), year: Number(etd.slice(0, 4)) };
}
