import { FinanceRecord, JobRecord, TransportRecord } from "@/types/dashboard";
import { getFinance, getJobs, getTransport } from "@/lib/data-store";
import {
  fetchFinanceFromPostgres,
  fetchJobsFromPostgres,
  fetchTransportFromPostgres,
  isDbConfigured,
} from "@/lib/db";

export interface LiveData {
  jobs: JobRecord[];
  transport: TransportRecord[];
  finance: FinanceRecord[];
  /** อ่านฐานข้อมูลไม่สำเร็จ ข้อมูลที่แสดงจึงมาจากไฟล์สำรองซึ่งอาจเก่า */
  dbError: boolean;
  /** ข้อความเตือนเมื่อข้อมูลที่แสดงไม่ได้มาจากฐานข้อมูล */
  dataWarning: string | null;
}

/** อ่านข้อมูลสำหรับแสดงผล ห้ามใช้ผลจากไฟล์สำรองเป็นฐานในการเขียนฐานข้อมูล */
export async function loadLiveData(): Promise<LiveData> {
  const [pgJobs, pgTransport, pgFinance] = await Promise.all([
    fetchJobsFromPostgres(),
    fetchTransportFromPostgres(),
    fetchFinanceFromPostgres(),
  ]);

  const jobs = pgJobs && pgJobs.length > 0 ? pgJobs : getJobs();
  const transport = pgTransport && pgTransport.length > 0 ? pgTransport : getTransport();
  const finance = pgFinance && pgFinance.length > 0 ? pgFinance : getFinance();

  let dbError = false;
  let dataWarning: string | null = null;
  if (isDbConfigured()) {
    dbError = pgJobs === null || pgTransport === null || pgFinance === null;
    const fallback = [
      !pgJobs?.length && "ทะเบียนงาน",
      !pgTransport?.length && "ตารางเดินรถ",
    ].filter(Boolean);
    if (fallback.length > 0) {
      dataWarning = `${
        dbError ? "เชื่อมต่อฐานข้อมูลไม่สำเร็จ" : "ฐานข้อมูลไม่มีข้อมูล"
      }: ${fallback.join(" และ ")}ที่แสดงมาจากไฟล์สำรองในระบบ อาจเก่าหรือไม่ใช่ข้อมูลจริง`;
    }
  }

  return { jobs, transport, finance, dbError, dataWarning };
}
