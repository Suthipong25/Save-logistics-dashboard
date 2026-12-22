/**
 * ============================================================================
 * API Route: POST /api/uploads (Enhanced Multi-File & Smart Sync Engine)
 * ============================================================================
 * รองรับการทำงาน:
 *   1. JSON { action: "smart_sync", deltaJobs, trips }
 *      - บันทึกทั้งงานขนส่งหลักและเที่ยวรถพร้อมกันในคราวเดียว (One-Click Sync)
 *   2. JSON { action: "apply", deltaJobs | jobs } & { action: "apply_transport", trips }
 *      - บันทึกงานแยกตาราง (Jobs หรือ Transport)
 *   3. multipart/form-data
 *      - รองรับการอัปโหลด "หลายไฟล์พร้อมกัน" (Multi-File Drop)
 *      - รองรับ ?autoApply=true เพื่อซิงค์บันทึกทับใน Supabase ทันที
 *      - ทำงานใน Memory 100% ปลอดภัยบน Vercel Serverless
 * ============================================================================
 */
import { isExportNo } from "@/domain/jobs/job-code";
import { NextRequest, NextResponse } from "next/server";
import { getFinance, getJobs, getTransport } from "@/lib/data-store";
import {
  fetchFinanceFromPostgres,
  fetchJobsFromPostgres,
  fetchTransportFromPostgres,
  upsertFinanceToPostgres,
  upsertJobsToPostgres,
  upsertTransportToPostgres,
  isDbConfigured,
} from "@/lib/db";
import { parseUploadedExcelBuffer, stripModeSuffix } from "@/lib/excel-parser";
import { verifyWriteRequest } from "@/lib/auth";
import { tripStage } from "@/lib/dashboard-helpers";
import { TEMPORARY_JOB_NOTE, buildJobMatchIndex, isTemporaryJob, matchShipmentJob } from "@/lib/job-match";
import { parseFinanceReport, diffFinance, saveFinance, isFinanceRecord } from "@/lib/finance-report";
import { FinanceRecord, JobRecord, TransportRecord } from "@/types/dashboard";
import {
  mergeStagingJobRows,
  syncJobsToLocalMirror,
  syncTransportToLocalMirror,
  buildUpdatedJob,
  buildNewJob,
} from "@/lib/upload-sync-helpers";

export const dynamic = "force-dynamic";

const IS_VERCEL = Boolean(process.env.VERCEL);

const DB_UNAVAILABLE =
  "อ่านฐานข้อมูลไม่สำเร็จ จึงหยุดก่อนเพื่อไม่ให้เทียบกับข้อมูลสำรองที่อาจเก่า กรุณาลองใหม่";

/** null = ตั้งค่าฐานข้อมูลไว้แต่อ่านไม่ได้ (ห้ามใช้ไฟล์สำรองแทนในเส้นทางเขียนข้อมูล) */
async function getCurrentJobs(): Promise<JobRecord[] | null> {
  return isDbConfigured() ? fetchJobsFromPostgres() : getJobs();
}

async function getCurrentTransport(): Promise<TransportRecord[] | null> {
  return isDbConfigured() ? fetchTransportFromPostgres() : getTransport();
}

async function getCurrentFinance(): Promise<FinanceRecord[] | null> {
  return isDbConfigured() ? fetchFinanceFromPostgres() : getFinance();
}

/** ข้อมูลล่าสุดหลังบันทึก ถ้าอ่านไม่ได้จะไม่ส่งกลับ (การบันทึกยังถือว่าสำเร็จ) */
async function readAfterSave() {
  const [jobs, transport] = await Promise.all([getCurrentJobs(), getCurrentTransport()]);
  return {
    jobs: jobs ?? undefined,
    transport: transport ?? undefined,
    totalJobs: jobs?.length,
    totalTransport: transport?.length,
  };
}

const savedTo = () => (isDbConfigured() ? "ฐานข้อมูล PostgreSQL" : "ไฟล์ข้อมูลในเครื่อง");

/**
 * บันทึกงานและเที่ยวรถ คืน null เมื่อสำเร็จ หรือข้อความผิดพลาดเมื่อแหล่งข้อมูลหลักไม่ถูกบันทึก
 * มีฐานข้อมูล: ฐานข้อมูลคือแหล่งหลัก ไฟล์ในเครื่องเป็นสำเนา
 * ไม่มีฐานข้อมูล: ไฟล์ในเครื่องคือแหล่งหลัก (ใช้บน Vercel ไม่ได้)
 */
async function persistUpload(
  jobs: JobRecord[],
  trips: any[],
  mirror: { fullReplace?: boolean; createSnapshot?: boolean } = {}
): Promise<string | null> {
  const useDb = isDbConfigured();
  if (!useDb && IS_VERCEL) return "ยังไม่ได้ตั้งค่าฐานข้อมูล จึงไม่มีที่บันทึกข้อมูล";

  if (useDb) {
    const jobRes = await upsertJobsToPostgres(jobs);
    if (!jobRes.success) {
      return `บันทึกงานลง PostgreSQL ไม่สำเร็จ ยังไม่มีข้อมูลถูกบันทึก: ${jobRes.error || "Unknown DB error"}`;
    }
    const tripRes = await upsertTransportToPostgres(trips);
    if (!tripRes.success) {
      return `บันทึกเที่ยวรถลง PostgreSQL ไม่สำเร็จ${
        jobs.length ? ` (งาน ${jobs.length} รายการบันทึกแล้ว)` : ""
      }: ${tripRes.error || "Unknown DB error"}`;
    }
  }

  if (!IS_VERCEL) {
    try {
      if (jobs.length > 0) {
        await syncJobsToLocalMirror(jobs, mirror);
      }
      if (trips.length > 0) {
        await syncTransportToLocalMirror(trips, { createSnapshot: mirror.createSnapshot });
      }
    } catch (mirrorErr) {
      console.warn("[UPLOAD] Local mirror sync warning:", mirrorErr);
      if (!useDb) return "บันทึกลงไฟล์ข้อมูลในเครื่องไม่สำเร็จ";
    }
  }
  return null;
}

const saveFailed = (error: string) => NextResponse.json({ ok: false, error }, { status: 500 });

/** บันทึกข้อมูลการเงินลง PostgreSQL (เมื่อตั้งค่าไว้) และซิงก์ไฟล์ในเครื่องเมื่อรันโลคอล */
async function persistFinance(records: FinanceRecord[]): Promise<string | null> {
  const useDb = isDbConfigured();
  if (!useDb && IS_VERCEL) {
    return "ยังไม่ได้ตั้งค่าฐานข้อมูล จึงไม่มีที่บันทึกข้อมูลการเงิน";
  }

  if (useDb) {
    const res = await upsertFinanceToPostgres(records);
    if (!res.success) {
      return res.error
        ? `บันทึกข้อมูลการเงินลงฐานข้อมูลไม่สำเร็จ: ${res.error}`
        : "บันทึกข้อมูลการเงินลงฐานข้อมูลไม่สำเร็จ";
    }
  }

  if (!IS_VERCEL) {
    try {
      saveFinance(records);
    } catch (err) {
      console.error("[UPLOAD] Finance save failed:", err);
      if (!useDb) return "บันทึกข้อมูลการเงินลง data/finance.json ไม่สำเร็จ";
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const authResult = await verifyWriteRequest(req);
    if (!authResult.authorized) {
      return authResult.response;
    }

    const contentType = req.headers.get("content-type") || "";

    // ------------------------------------------------------------------------
    // CASE A: JSON ACTIONS (smart_sync, apply, apply_transport)
    // ------------------------------------------------------------------------
    if (contentType.includes("application/json")) {
      const body = await req.json();

      // 1. One-Click Smart Sync (Jobs + Transport simultaneously)
      if (body.action === "smart_sync") {
        const deltaJobs: JobRecord[] = Array.isArray(body.deltaJobs)
          ? body.deltaJobs
          : Array.isArray(body.jobs)
          ? body.jobs
          : [];
        const tripsToUpsert: any[] = Array.isArray(body.trips) ? body.trips : [];

        const saveError = await persistUpload(deltaJobs, tripsToUpsert);
        if (saveError) return saveFailed(saveError);

        const fresh = await readAfterSave();

        return NextResponse.json({
          ok: true,
          saved: true,
          smartSync: true,
          jobsUpdated: deltaJobs.length,
          transportUpdated: tripsToUpsert.length,
          ...fresh,
          message: `บันทึกเรียบร้อย อัปเดตงาน ${deltaJobs.length} รายการ และเที่ยวรถ ${tripsToUpsert.length} รายการลง${savedTo()}แล้ว`,
        });
      }

      // 2. Apply Jobs Only
      if (body.action === "apply" && (Array.isArray(body.deltaJobs) || Array.isArray(body.jobs))) {
        const deltaJobs: JobRecord[] | null = Array.isArray(body.deltaJobs) ? body.deltaJobs : null;
        const fullJobs: JobRecord[] | null = Array.isArray(body.jobs) ? body.jobs : null;
        const jobsToUpsert = deltaJobs ?? fullJobs ?? [];

        const fullReplace = Boolean(fullJobs) && !deltaJobs;
        if (fullReplace && jobsToUpsert.length === 0) {
          return NextResponse.json(
            { ok: false, error: "รายการงานว่าง ไม่บันทึกเพื่อป้องกันข้อมูลในเครื่องถูกล้าง" },
            { status: 400 }
          );
        }
        const saveError = await persistUpload(jobsToUpsert, [], {
          fullReplace,
          createSnapshot: true,
        });
        if (saveError) return saveFailed(saveError);

        const fresh = await readAfterSave();
        return NextResponse.json({
          ok: true,
          saved: true,
          totalJobs: fresh.totalJobs,
          upsertedJobs: jobsToUpsert.length,
          jobs: fresh.jobs,
          message: `บันทึกข้อมูล ${jobsToUpsert.length} รายการลง${savedTo()}เรียบร้อยแล้ว`,
        });
      }

      if (body.action === "apply_finance") {
        const records: unknown[] = Array.isArray(body.records) ? body.records : [];
        if (records.length === 0 || !records.every(isFinanceRecord)) {
          return NextResponse.json({ ok: false, error: "ข้อมูลการเงินไม่ถูกต้อง" }, { status: 400 });
        }
        const saveError = await persistFinance(records as FinanceRecord[]);
        if (saveError) return saveFailed(saveError);
        const freshFinance = await getCurrentFinance();
        return NextResponse.json({
          ok: true,
          saved: true,
          finance: freshFinance ?? undefined,
          message: `บันทึกข้อมูลการเงิน ${records.length} งานลง${savedTo()}เรียบร้อยแล้ว`,
        });
      }

      // 3. Apply Transport Only
      if (body.action === "apply_transport" && Array.isArray(body.trips)) {
        const tripsToUpsert: any[] = body.trips;
        const saveError = await persistUpload([], tripsToUpsert, { createSnapshot: true });
        if (saveError) return saveFailed(saveError);

        const fresh = await readAfterSave();

        return NextResponse.json({
          ok: true,
          saved: true,
          totalTransport: fresh.totalTransport,
          addedTrips: tripsToUpsert.filter((t) => t.isNew || t.actionType === "new").length,
          updatedTrips: tripsToUpsert.filter((t) => !t.isNew && t.actionType !== "new").length,
          transport: fresh.transport,
          jobs: fresh.jobs,
          message: `นำเข้าเที่ยวรถสำเร็จ ${tripsToUpsert.length} รายการ ลง${savedTo()}เรียบร้อยแล้ว`,
        });
      }
    }

    // ------------------------------------------------------------------------
    // CASE B: MULTIPART / FORM-DATA (Multi-file Drop & Parsing Engine)
    // ------------------------------------------------------------------------
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const directFiles = formData.getAll("files");
      const singleFiles = formData.getAll("file");
      const rawFileList: File[] = [];

      for (const item of [...directFiles, ...singleFiles]) {
        if (item instanceof File && item.size > 0 && !rawFileList.some((f) => f.name === item.name)) {
          rawFileList.push(item);
        }
      }

      if (rawFileList.length === 0) {
        return NextResponse.json({ ok: false, error: "ไม่พบไฟล์ที่อัปโหลด" }, { status: 400 });
      }

      const autoApply = formData.get("autoApply") === "true";
      const existingJobs = await getCurrentJobs();
      const existingTransport = await getCurrentTransport();
      if (!existingJobs || !existingTransport) {
        return NextResponse.json({ ok: false, error: DB_UNAVAILABLE }, { status: 503 });
      }
      const unreadFiles: string[] = [];

      const existingTransMap = new Map<string, any>();
      existingTransport.forEach((t) => {
        const key = (t.tripNo || t.transportNo || "").trim().toUpperCase();
        if (key) existingTransMap.set(key, t);
      });

      const existingJobMap = new Map<string, JobRecord>();
      existingJobs.forEach((j) => {
        if (j.jobNo) existingJobMap.set(j.jobNo.trim().toUpperCase(), j);
        if (j.joinNo) {
          const jn = j.joinNo.trim().toUpperCase().replace(/\s*\((SEA|AIR)\)\s*$/i, "").trim();
          if (jn) existingJobMap.set(jn, j);
        }
      });

      // เลขงานซ้ำได้ (เช่น แถวชิปเมนท์กับแถว Transport) — จับคู่ด้วย job-match และแก้ด้วย row id
      // ถ้าระบุแถวไม่ได้ชัดเจน (ambiguous) ให้ข้ามการอัปเดตและแจ้ง ห้ามเดา
      const jobIndex = buildJobMatchIndex(existingJobs);
      const jobsById = new Map(existingJobs.map((j) => [String(j.id), j] as const));

      const fileResults: Array<{
        name: string;
        fileType: string;
        fileTypeLabel: string;
        isTransport: boolean;
        totalRows: number;
        actionableCount: number;
      }> = [];

      const combinedTripsMap = new Map<string, any>();
      const combinedJobsMap = new Map<string, any>();
      const joinToPrimaryMap = new Map<string, string>();
      const financeMap = new Map<string, FinanceRecord>();

      for (const file of rawFileList) {
        const bytes = await file.arrayBuffer();
        const buffer = Buffer.from(bytes);
        const fileNameLower = file.name.toLowerCase();

        const isBookingMaster =
          fileNameLower.endsWith(".xlsx") &&
          (fileNameLower.includes("booking report") || buffer.length > 2 * 1024 * 1024);
        const isTransportMaster =
          fileNameLower.endsWith(".xlsx") && fileNameLower.includes("job_daily");

        // ปิดทางนำเข้าไฟล์ Master ไว้ชั่วคราว: ขั้นตอนเดิมไม่ได้อ่านไฟล์ที่อัปโหลด
        // แต่ประมวลผลไฟล์อื่นบนเครื่องเซิร์ฟเวอร์แล้วเขียนทับฐานข้อมูล
        if (isBookingMaster || isTransportMaster) {
          return NextResponse.json(
            {
              ok: false,
              error: `ปิดการนำเข้าไฟล์ Master ชั่วคราว (${file.name}) จึงไม่มีไฟล์ใดในชุดนี้ถูกบันทึก ไฟล์ที่เข้าข่ายคือ .xlsx ที่ชื่อมี "booking report" หรือ "job_daily" หรือมีขนาดเกิน 2MB`,
            },
            { status: 400 }
          );
        }

        // รายงานกำไรรายชิปเมนท์ ต้องตรวจก่อน ไม่ให้ถูกอ่านเป็นรายงานงานขนส่ง
        const financeRows = parseFinanceReport(buffer);
        if (financeRows) {
          if (financeRows.length === 0) unreadFiles.push(file.name);
          financeRows.forEach((r) => financeMap.set(r.jobNo, r));
          fileResults.push({
            name: file.name,
            fileType: "finance",
            fileTypeLabel: "รายงานรายรับ-ต้นทุน (Summary Shipment By Profit)",
            isTransport: false,
            totalRows: financeRows.length,
            actionableCount: financeRows.length,
          });
          continue;
        }

        // Daily / Departmental reports
        const parsed = parseUploadedExcelBuffer(buffer, file.name, existingJobs);
        const parsedCount = parsed.ok
          ? (parsed.transportTrips?.length || 0) + (parsed.rows?.length || 0)
          : 0;
        if (parsedCount === 0) unreadFiles.push(file.name);
        if (!parsed.ok) continue;

        if (parsed.isTransport && Array.isArray(parsed.transportTrips)) {
          let actionableTrips = 0;
          for (const rawT of parsed.transportTrips) {
            const t = rawT as any;
            const tripKey = String(t.tripNo || t.transportNo || "").trim().toUpperCase();
            if (!tripKey) continue;
            const existingTrip = existingTransMap.get(tripKey);
            const exists = Boolean(existingTrip);

            const normD = (d: any) => (d ? String(d).trim().slice(0, 10) : "");
            const incDeliver = normD(t.deliver || t.deliverDate);
            const exDeliver = normD(existingTrip?.deliver || existingTrip?.deliverDate);
            const incPickup = normD(t.pickupDate);
            const exPickup = normD(existingTrip?.pickupDate);

            const transDiffs: string[] = [];
            if (incDeliver && incDeliver !== exDeliver) {
              transDiffs.push(`ส่งมอบ: ${exDeliver || "-"} ➔ ${incDeliver}`);
            }
            if (incPickup && incPickup !== exPickup) {
              transDiffs.push(`รับตู้: ${exPickup || "-"} ➔ ${incPickup}`);
            }
            const exDriver = String(existingTrip?.driverName || existingTrip?.driver || existingTrip?.driver_name || "").trim();
            const incDriver = String(t.driverName || t.driver || "").trim();
            const isDriverChanged = Boolean(exists && incDriver && incDriver !== exDriver);
            if (isDriverChanged) {
              transDiffs.push(`คนขับ: ${exDriver || "-"} ➔ ${incDriver}`);
            }

            const exPlate = String(existingTrip?.plateNo || existingTrip?.plate_no || "").trim();
            const incPlate = String(t.plateNo || "").trim();
            const isPlateChanged = Boolean(exists && incPlate && incPlate !== exPlate);
            if (isPlateChanged) {
              transDiffs.push(`ทะเบียน: ${exPlate || "-"} ➔ ${incPlate}`);
            }

            // ฟิลด์จากรายงาน Performance: ข้อมูลใหม่ที่ไม่ว่างและต่างจากเดิม ให้นับเป็นการอัปเดต
            for (const [f, label] of [
              ["joinNo", "Join No"],
              ["deliveryBy", "Delivery By"],
              ["deliveryActualDate", "ส่งจริง"],
              ["invoiceNo", "Inv No"],
              ["deliveryRequestDate", "วันส่งตามแผน"],
              ["pickupTime", "เวลารับ"],
              ["deliveryTime", "เวลาส่ง"],
              ["returnDate", "วันคืน"],
              ["returnTime", "เวลาคืน"],
            ]) {
              const inc = String(t[f] || "").trim();
              const ex = String(existingTrip?.[f] || "").trim();
              if (exists && inc && inc !== ex) transDiffs.push(`${label}: ${ex || "-"} ➔ ${inc}`);
            }

            const isDateChanged = exists && transDiffs.length > 0;
            const isActionable = !exists || isDateChanged;
            if (isActionable) actionableTrips++;

            const linkedJobClean = String(t.jobNo || "").trim().toUpperCase();
            const hasLinkedJob = Boolean(linkedJobClean && existingJobMap.has(linkedJobClean));

            const enriched = {
              ...t,
              id: `trans-${tripKey}`,
              actionType: exists ? "update" : "new",
              isNew: !exists,
              isDateChanged,
              isDriverChanged,
              isPlateChanged,
              oldDeliverDate: exDeliver || null,
              dateChangeDiff: transDiffs.join(" • "),
              hasLinkedJob,
              validationStatus: "valid",
              validationNote: !exists
                ? hasLinkedJob
                  ? `เที่ยวรถใหม่ • ผูกกับ Job ${linkedJobClean}`
                  : "เที่ยวรถใหม่ • ขนส่งทั่วไป"
                : isDateChanged
                ? `🔄 อัปเดตข้อมูล: ${transDiffs.join(" • ")}`
                : "⚪ เที่ยวเดิมในระบบ (ข้อมูลตรงกัน)",
            };

            combinedTripsMap.set(tripKey, enriched);
          }

          fileResults.push({
            name: file.name,
            fileType: "transport",
            fileTypeLabel: "รายงานการจองรถขนส่ง (Inland Transport)",
            isTransport: true,
            totalRows: parsed.transportTrips.length,
            actionableCount: actionableTrips,
          });
        } else if (Array.isArray(parsed.rows)) {
          let actionableJobs = 0;
          for (const rawR of parsed.rows) {
            const r = rawR as any;
            const rawKey = stripModeSuffix(String(r.jobNo || ""));
            const rawJoin = stripModeSuffix(String(r.joinNo || ""));
            if (!rawKey && !rawJoin) continue;

            const match = matchShipmentJob(jobIndex, {
              jobNo: rawKey,
              joinNo: rawJoin,
              bl: r.bl,
              mbl: r.mbl,
              hbl: r.hbl,
              invoiceNo: r.invoiceNo,
              customer: r.customer,
            });
            const isAmbiguous = match.status === "ambiguous";
            const existing = match.status === "matched" ? match.job : undefined;
            // ambiguous ถือว่ามีงานอยู่แล้ว (ห้ามสร้างงานใหม่) แต่ไม่อัปเดต
            const exists = Boolean(existing) || isAmbiguous;

            const canonicalKey = existing
              ? stripModeSuffix(existing.jobNo)
              : (rawKey && joinToPrimaryMap.get(rawKey)) ||
                (rawJoin && joinToPrimaryMap.get(rawJoin)) ||
                rawKey ||
                rawJoin;

            if (rawKey) joinToPrimaryMap.set(rawKey, canonicalKey);
            if (rawJoin) joinToPrimaryMap.set(rawJoin, canonicalKey);

            const isExp = isExportNo(canonicalKey);
            const opDate = isExp
              ? String(r.etd || r.submitDate || r.eta || "")
              : String(r.eta || r.submitDate || r.etd || "");

            const isPastOrOld = false;
            // เลข SH ชั่วคราว (ยังไม่ระบุประเภทงาน) ไม่นำเข้าเป็นงานใหม่
            const isTemporary = !exists && isTemporaryJob(r);
            const isBlankDummy =
              isTemporary || (!exists && !r.containerType && !r.grossWeight && !r.bl && !r.commodity);
            const isGenuineNew = !exists && !isPastOrOld && !isBlankDummy;

            const isActionable =
              isGenuineNew ||
              (exists &&
                !isAmbiguous &&
                (Boolean(r.isDateChanged) ||
                  Boolean(r.isStatusChanged) ||
                  Boolean(r.isCustomsChanged) ||
                  Boolean(r.isChanged)));
            if (isActionable) actionableJobs++;

            const currentStg = {
              ...r,
              jobNo: canonicalKey,
              joinNo:
                rawJoin && rawJoin !== canonicalKey
                  ? rawJoin
                  : rawKey !== canonicalKey
                  ? rawKey
                  : r.joinNo || "",
              fileType: parsed.fileType || "fwd",
              targetId: existing?.id,
              isAmbiguous,
              ...(isAmbiguous
                ? { validationNote: `⚠️ ข้ามการอัปเดต: ${match.reason} — กรุณาแก้ในทะเบียนชิปเมนท์เอง` }
                : {}),
              ...(isTemporary ? { validationNote: TEMPORARY_JOB_NOTE, isTemporary: true } : {}),
              isPastOrOld,
              isBlankDummy,
              isGenuineNew,
            };

            if (combinedJobsMap.has(canonicalKey)) {
              combinedJobsMap.set(
                canonicalKey,
                mergeStagingJobRows(combinedJobsMap.get(canonicalKey), currentStg)
              );
            } else {
              combinedJobsMap.set(canonicalKey, currentStg);
            }
          }

          fileResults.push({
            name: file.name,
            fileType: parsed.fileType || "fwd",
            fileTypeLabel: parsed.fileTypeLabel || "รายงานการขนส่ง",
            isTransport: false,
            totalRows: parsed.rows.length,
            actionableCount: actionableJobs,
          });
        }
      }

      // Check transport links to jobs
      combinedTripsMap.forEach((trip) => {
        const linkedJobClean = stripModeSuffix(String(trip.jobNo || ""));
        if (
          linkedJobClean &&
          (existingJobMap.has(linkedJobClean) || combinedJobsMap.has(linkedJobClean))
        ) {
          trip.hasLinkedJob = true;
          if (trip.validationNote.includes("ขนส่งทั่วไป")) {
            trip.validationNote = `เที่ยวรถใหม่ • ผูกกับ Job ${linkedJobClean}`;
          }
        }
      });

      const allTransportTrips = Array.from(combinedTripsMap.values());
      const allJobRows = Array.from(combinedJobsMap.values());

      // เที่ยวรถที่มีในระบบแต่ไม่อยู่ในไฟล์ที่อัปโหลด (ให้ตรวจเท่านั้น ไม่ลบอัตโนมัติ)
      // ตรวจเฉพาะเดือน (จากเลข TSyymm) ที่อยู่ในช่วงวันที่ของรายงานทั้งเดือน — รายงานบางช่วง (เช่นรายสัปดาห์)
      // จึงไม่ตรวจเดือนที่ครอบคลุมไม่ครบ เพื่อไม่ให้แจ้งเตือนผิด และข้ามเที่ยวที่ยกเลิกแล้ว
      const tsMonth = (key: string) => {
        const m = key.match(/^TS(\d{2})(\d{2})/);
        return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `20${m[1]}-${m[2]}` : null;
      };
      let rangeFrom = "";
      let rangeTo = "";
      const widen = (from?: string | null, to?: string | null) => {
        if (from && (!rangeFrom || from < rangeFrom)) rangeFrom = from;
        if (to && (!rangeTo || to > rangeTo)) rangeTo = to;
      };
      const newTripsByJob = new Map<string, string[]>();
      combinedTripsMap.forEach((t, key) => {
        // ช่วงจากหัวรายงาน ถ้าไม่มีใช้วันจองต่ำสุด–สูงสุดในไฟล์
        if (t.reportFrom && t.reportTo) widen(t.reportFrom, t.reportTo);
        else widen(t.bookingDate, t.bookingDate);
        const jn = String(t.jobNo || "").trim().toUpperCase();
        if (jn && !existingTransMap.has(key)) newTripsByJob.set(jn, [...(newTripsByJob.get(jn) || []), key]);
      });
      const monthFullyCovered = (ym: string) => {
        if (!rangeFrom || !rangeTo) return false;
        const [y, m] = ym.split("-").map(Number);
        const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
        return rangeFrom <= `${ym}-01` && rangeTo >= `${ym}-${String(lastDay).padStart(2, "0")}`;
      };
      const missingTrips =
        allTransportTrips.length === 0
          ? []
          : existingTransport
              .map((t: any) => ({ t, key: String(t.tripNo || t.transportNo || "").trim().toUpperCase() }))
              .filter(({ t, key }) => {
                if (!key || combinedTripsMap.has(key)) return false;
                const mo = tsMonth(key);
                if (!mo || !monthFullyCovered(mo)) return false;
                return tripStage(t) !== "Cancelled";
              })
              .map(({ t, key }) => {
                const jobNo = String(t.jobNo || "").trim();
                // เสนอว่า "ออกเลขใหม่" เฉพาะเมื่องานเดียวกันมีเที่ยวใหม่ในไฟล์ที่ระบบยังไม่มี
                const renumbered = jobNo ? newTripsByJob.get(jobNo.toUpperCase()) : undefined;
                return {
                  tripNo: key,
                  jobNo: jobNo || null,
                  customer: t.customer || "",
                  status: t.status || "",
                  deliverDate: t.deliverDate || t.deliver || null,
                  hint: renumbered
                    ? `งานนี้มีเที่ยวใหม่ในไฟล์เป็น ${renumbered.join(", ")} (น่าจะออกเลขใหม่)`
                    : "ไม่พบในไฟล์ — อาจถูกลบหรือยกเลิกในระบบ FWD",
                };
              })
              .sort((a: { tripNo: string }, b: { tripNo: string }) => a.tripNo.localeCompare(b.tripNo));

      const unreadWarning = unreadFiles.length
        ? `อ่านข้อมูลไม่ได้ ${unreadFiles.length} ไฟล์: ${unreadFiles.join(", ")}`
        : null;
      if (unreadFiles.length === rawFileList.length) {
        return NextResponse.json(
          { ok: false, error: unreadWarning },
          { status: 400 }
        );
      }

      const financeRecords = Array.from(financeMap.values());
      const storedFinance =
        financeRecords.length > 0 && isDbConfigured()
          ? await fetchFinanceFromPostgres()
          : null;
      if (financeRecords.length > 0 && isDbConfigured() && storedFinance === null) {
        return NextResponse.json({ ok: false, error: DB_UNAVAILABLE }, { status: 503 });
      }
      const finance = financeRecords.length
        ? { records: financeRecords, summary: diffFinance(financeRecords, storedFinance ?? undefined) }
        : undefined;

      // If Auto-Apply is requested: save immediately without waiting for preview
      if (autoApply) {
        const actionableJobsToApply: JobRecord[] = [];
        for (const stg of allJobRows) {
          if (stg.isAmbiguous) continue;
          if (
            stg.actionType === "update" &&
            (stg.isDateChanged || stg.isStatusChanged || stg.isCustomsChanged || stg.isChanged)
          ) {
            const existing = stg.targetId ? jobsById.get(String(stg.targetId)) : undefined;
            if (existing) {
              actionableJobsToApply.push(buildUpdatedJob(existing, stg));
            }
          } else if (stg.isGenuineNew && stg.actionType === "new") {
            actionableJobsToApply.push(buildNewJob(stg, existingJobs.length));
          }
        }

        const actionableTripsToApply = allTransportTrips.filter(
          (t) => t.isNew || t.isDateChanged || t.isDriverChanged || (t as any).isPlateChanged
        );

        const saveError = await persistUpload(actionableJobsToApply, actionableTripsToApply, {
          createSnapshot: true,
        });
        if (saveError) return saveFailed(saveError);
        if (finance) {
          const financeError = await persistFinance(financeRecords);
          if (financeError) return saveFailed(financeError);
        }

        const [fresh, freshFinance] = await Promise.all([
          readAfterSave(),
          finance ? getCurrentFinance() : Promise.resolve(null),
        ]);
        const ambiguousCount = allJobRows.filter((r) => r.isAmbiguous).length;

        return NextResponse.json({
          ok: true,
          autoApplied: true,
          financeSaved: financeRecords.length,
          financeOnly: Boolean(finance) && !allJobRows.length && !allTransportTrips.length,
          filesCount: rawFileList.length,
          files: fileResults,
          jobsUpdated: actionableJobsToApply.length,
          transportUpdated: actionableTripsToApply.length,
          ...fresh,
          ...(allTransportTrips.length > 0 ? { missingTrips } : {}),
          finance: freshFinance ?? undefined,
          message: `${unreadWarning ? `⚠️ ${unreadWarning} • ` : ""}บันทึกอัตโนมัติ: อัปเดตงาน ${actionableJobsToApply.length} รายการ และเที่ยวรถ ${actionableTripsToApply.length} เที่ยว ลง${savedTo()}${finance ? ` • ข้อมูลการเงิน ${financeRecords.length} งาน` : ""}${ambiguousCount > 0 ? ` • ข้าม ${ambiguousCount} งานที่เลขซ้ำและระบุแถวไม่ได้` : ""}`,
        });
      }

      // Return unified Staging preview
      const hasTransport = allTransportTrips.length > 0;
      const hasJobs = allJobRows.length > 0;
      const countsText =
        finance && !hasJobs && !hasTransport
          ? `ข้อมูลการเงิน ${financeRecords.length} งาน`
          : `${allJobRows.length} งาน • ${allTransportTrips.length} เที่ยวรถ${finance ? ` • การเงิน ${financeRecords.length} งาน` : ""}`;

      return NextResponse.json({
        ok: true,
        multiple: rawFileList.length > 1,
        filesCount: rawFileList.length,
        files: fileResults,
        warning: unreadWarning,
        hasTransport,
        hasJobs,
        isTransport: hasTransport && !hasJobs,
        totalRows: allJobRows.length,
        rows: allJobRows,
        transportTrips: allTransportTrips,
        ...(allTransportTrips.length > 0 ? { missingTrips } : {}),
        finance,
        message: `อ่านข้อมูลสำเร็จ ${rawFileList.length - unreadFiles.length} ไฟล์ (${countsText})`,
      });
    }

    return NextResponse.json(
      { ok: false, error: "รองรับเฉพาะ multipart/form-data หรือ JSON" },
      { status: 400 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { ok: false, error: msg || "เกิดข้อผิดพลาดในการประมวลผลไฟล์" },
      { status: 500 }
    );
  }
}
