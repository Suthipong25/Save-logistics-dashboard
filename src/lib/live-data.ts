import { FinanceRecord, JobRecord, TransportRecord } from "@/types/dashboard";
import { getFinance, getFreight, getJobs, getTransport } from "@/lib/data-store";
import type { FreightDataset } from "@/lib/freight-parser";
import {
  fetchFinanceFromPostgres,
  fetchFreightFromPostgres,
  fetchJobsFromPostgres,
  fetchTransportFromPostgres,
  isDbConfigured,
} from "@/lib/db";

export interface LiveData {
  jobs: JobRecord[];
  transport: TransportRecord[];
  finance: FinanceRecord[];
  /** งาน AIR/OCEAN FREIGHT — Supabase (public.freight_jobs) ก่อน ถ้ายังไม่มีตาราง/ข้อมูลใช้ data/freight.json */
  freight: FreightDataset;
  /** อ่านฐานข้อมูลไม่สำเร็จ ข้อมูลที่แสดงจึงมาจากไฟล์สำรองซึ่งอาจเก่า */
  dbError: boolean;
  /** ข้อความเตือนเมื่อข้อมูลที่แสดงไม่ได้มาจากฐานข้อมูล */
  dataWarning: string | null;
}

/**
 * อ่านข้อมูลสำหรับแสดงผล ห้ามใช้ผลจากไฟล์สำรองเป็นฐานในการเขียนฐานข้อมูล
 * transport: false = ไม่อ่านเที่ยวรถ (หน้าเว็บดึงทีหลังผ่าน /api/dashboard?include=transport) — ได้ transport เป็น []
 */
export async function loadLiveData(opts: { transport?: boolean } = {}): Promise<LiveData> {
  const withTransport = opts.transport !== false;
  const [pgJobs, pgTransport, pgFinance, pgFreight] = await Promise.all([
    fetchJobsFromPostgres(),
    withTransport ? fetchTransportFromPostgres() : Promise.resolve([] as TransportRecord[]),
    fetchFinanceFromPostgres(),
    fetchFreightFromPostgres(),
  ]);

  const jobs = pgJobs && pgJobs.length > 0 ? pgJobs : getJobs();
  const transport = !withTransport
    ? []
    : pgTransport && pgTransport.length > 0
      ? pgTransport
      : getTransport();
  const finance = pgFinance && pgFinance.length > 0 ? pgFinance : getFinance();
  const freight = pgFreight && pgFreight.records.length > 0 ? pgFreight : getFreight();

  let dbError = false;
  let dataWarning: string | null = null;
  if (isDbConfigured()) {
    dbError = pgJobs === null || pgTransport === null || pgFinance === null;
    const fallback = [
      !pgJobs?.length && "ทะเบียนงาน",
      withTransport && !pgTransport?.length && "ตารางเดินรถ",
    ].filter(Boolean);
    if (fallback.length > 0) {
      dataWarning = `${
        dbError ? "เชื่อมต่อฐานข้อมูลไม่สำเร็จ" : "ฐานข้อมูลไม่มีข้อมูล"
      }: ${fallback.join(" และ ")}ที่แสดงมาจากไฟล์สำรองในระบบ อาจเก่าหรือไม่ใช่ข้อมูลจริง`;
    }
  }

  return { jobs, transport, finance, freight, dbError, dataWarning };
}

/** อ่านเฉพาะเที่ยวรถ (ใช้กับ /api/dashboard?include=transport) — null = ตั้งค่าฐานข้อมูลไว้แต่อ่านไม่ได้ */
export async function loadLiveTransport(): Promise<TransportRecord[] | null> {
  const pg = await fetchTransportFromPostgres();
  if (pg === null && isDbConfigured()) return null;
  return pg && pg.length > 0 ? pg : getTransport();
}
