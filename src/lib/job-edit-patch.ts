import { JobRecord } from "@/types/dashboard";
import {
  formatUpdateStatus,
  isValidIso,
  parseUpdateStatus,
  UpdateStatusColorKey,
} from "@/lib/dashboard-helpers";

/** ค่าที่ช่อง input type="date" แสดงได้จริง */
export const dateInputValue = (v: string | null | undefined) => (isValidIso(v) ? v.slice(0, 10) : "");

/** ค่าในฟอร์มแก้ไขงาน มีเฉพาะช่องที่ผู้ใช้เห็นและแก้ได้ */
export interface JobEditForm {
  mbl: string;
  hbl: string;
  invoiceNo: string;
  containerType: string;
  etd: string;
  eta: string;
  clearDate: string;
  updateStatusText: string;
  remark: string;
}

/**
 * สร้าง patch เฉพาะช่องที่ผู้ใช้แก้จริง
 * ช่องที่ไม่ได้แก้หรือไม่มีในฟอร์มต้องไม่ถูกส่ง เพราะจะเขียนทับข้อมูลในฐานข้อมูล
 */
export function buildJobEditPatch(
  job: JobRecord,
  form: JobEditForm,
  statusColor: UpdateStatusColorKey
): Partial<JobRecord> {
  const patch: Partial<JobRecord> = {};
  const text = (v: string | undefined | null) => (v || "").trim();

  const mblChanged = form.mbl.trim() !== text(job.mbl || job.bl);
  const hblChanged = form.hbl.trim() !== text(job.hbl);
  if (mblChanged) patch.mbl = form.mbl.trim();
  if (hblChanged) patch.hbl = form.hbl.trim();
  if (mblChanged || hblChanged) {
    // B/L ที่ไม่ตรงกับทั้ง MBL และ HBL เดิม ให้คงไว้ถ้าผู้ใช้ไม่ได้แก้ช่อง B/L
    const otherBl = !mblChanged && job.bl !== job.mbl && job.bl !== job.hbl ? job.bl : "";
    patch.bl =
      (mblChanged ? form.mbl.trim() : text(job.mbl)) ||
      (hblChanged ? form.hbl.trim() : text(job.hbl)) ||
      text(otherBl);
  }

  for (const k of ["invoiceNo", "containerType", "remark"] as const) {
    if (form[k].trim() !== text(job[k])) patch[k] = form[k].trim();
  }
  for (const k of ["etd", "eta"] as const) {
    if (form[k] !== dateInputValue(job[k])) patch[k] = form[k] || null;
  }
  if (form.clearDate !== dateInputValue(job.clearDate)) {
    patch.clearDate = form.clearDate || null;
    patch.cleared = Boolean(form.clearDate);
  }

  const current = parseUpdateStatus(job.updateStatus);
  // textarea แปลง \r\n เป็น \n จึงต้องเทียบแบบเดียวกัน
  const norm = (v: string) => v.replace(/\r\n?/g, "\n").trim();
  const nextText = norm(form.updateStatusText);
  if (nextText !== norm(current.text) || (nextText && statusColor !== current.color)) {
    patch.updateStatus = formatUpdateStatus(nextText, statusColor);
  }
  if (patch.remark !== undefined && norm(form.remark) === norm(job.remark || "")) {
    delete patch.remark;
  }

  return patch;
}
