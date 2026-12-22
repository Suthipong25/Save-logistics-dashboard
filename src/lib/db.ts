import { correctStoredJob } from "@/domain/jobs/job-code";
import { Pool, PoolClient } from "pg";
import { FinanceRecord, JobRecord, TransportRecord } from "@/types/dashboard";
import type { FreightDataset, FreightRecord } from "@/lib/freight-parser";
import { FREIGHT_ROW_PREFIX, freightToJobRecord } from "@/lib/freight-parser";
import { classifyJob } from "@/domain/jobs/job-status";
import { diffStages, fetchJobStages, insertStageChanges, stageOf } from "@/lib/stage-log";

let pool: Pool | null = null;
let localPool: Pool | null = null;

/** true เมื่อตั้งค่าให้ PostgreSQL เป็นแหล่งข้อมูลหลัก */
export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL || process.env.DATABASE_URL_WEB);
}

export function getDbPool(): Pool | null {
  const connStr = process.env.DATABASE_URL || process.env.DATABASE_URL_WEB;
  if (!connStr) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: connStr,
      ssl: { rejectUnauthorized: false },
      max: 10,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
    });
    pool.on("error", (err) => {
      console.error("[DB] Idle cloud pool client error:", err.message);
    });
  }
  return pool;
}

export function getLocalDbPool(): Pool | null {
  if (process.env.VERCEL) return null;
  const connStr = process.env.DATABASE_URL_LOCAL;
  if (!connStr) return null;
  if (!localPool) {
    localPool = new Pool({
      connectionString: connStr,
      connectionTimeoutMillis: 2500,
      idleTimeoutMillis: 30000,
      max: 5,
    });
    localPool.on("error", (err) => {
      console.warn("[DB] Idle local pool client error:", err.message);
    });
  }
  return localPool;
}

function sanitizeDate(d: unknown): string | null {
  if (!d) return null;
  const s = String(d).trim();
  if (!s || s === "null" || s === "undefined") return null;
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    let y = parseInt(m[1], 10);
    if (y > 2400) y -= 543;
    const mo = parseInt(m[2], 10);
    const day = parseInt(m[3], 10);
    if (y >= 1990 && y <= 2050 && mo >= 1 && mo <= 12 && day >= 1 && day <= 31) {
      const check = new Date(Date.UTC(y, mo - 1, day));
      if (check.getUTCFullYear() === y && check.getUTCMonth() === mo - 1 && check.getUTCDate() === day) {
        return `${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      }
    }
  }
  return null;
}

function sanitizeNum(n: unknown): number | null {
  if (n === null || n === undefined || n === "") return null;
  const num = Number(n);
  return isNaN(num) ? null : num;
}

const JOB_SELECT_SQL = `
  SELECT 
    id,
    job_no AS "jobNo",
    service,
    service_label AS "serviceLabel",
    status,
    status_detail AS "statusDetail",
    status_raw AS "statusRaw",
    customer,
    consignee,
    bl,
    mbl,
    hbl,
    join_no AS "joinNo",
    update_status AS "updateStatus",
    to_char(etd, 'YYYY-MM-DD') AS etd,
    to_char(eta, 'YYYY-MM-DD') AS eta,
    to_char(job_date, 'YYYY-MM-DD') AS "jobDate",
    month,
    year,
    draft_customs AS "draftCustoms",
    advance_doc AS "advanceDoc",
    do_released AS "doReleased",
    customs_filed AS "customsFiled",
    cleared,
    to_char(draft_date, 'YYYY-MM-DD') AS "draftDate",
    to_char(customs_date, 'YYYY-MM-DD') AS "customsDate",
    to_char(do_date, 'YYYY-MM-DD') AS "doDate",
    to_char(clear_date, 'YYYY-MM-DD') AS "clearDate",
    to_char(advance_date, 'YYYY-MM-DD') AS "advanceDate",
    remark,
    source_sheet AS "sourceSheet",
    source_row AS "sourceRow",
    running_no AS "runningNo",
    version,
    next_action AS "nextAction",
    age_days AS "ageDays",
    flags,
    invoice_no AS "invoiceNo",
    declaration_no AS "declarationNo",
    container_type AS "containerType",
    gross_weight AS "grossWeight",
    cbm,
    commodity,
    cs_name AS "csName",
    data_source AS "dataSource"
  FROM public.jobs
`;

function mapPostgresJobRow(row: any): JobRecord {
  return {
    ...correctStoredJob(row),
    customsStatus: ["0109", "0209", "0309", "0409"].includes(String(row.updateStatus || ""))
      ? String(row.updateStatus)
      : row.cleared || row.status === "Completed"
      ? "0409"
      : row.customsFiled || Boolean(row.declarationNo)
      ? "0309"
      : undefined,
    grossWeight: row.grossWeight ? Number(row.grossWeight) : 0,
    cbm: row.cbm ? Number(row.cbm) : 0,
    flags: Array.isArray(row.flags) ? row.flags : [],
  } as JobRecord;
}

export async function fetchJobsFromPostgres(): Promise<JobRecord[] | null> {
  const p = getDbPool();
  if (!p) return null;
  try {
    const res = await p.query(`${JOB_SELECT_SQL} ORDER BY id ASC;`);
    return res.rows.map(mapPostgresJobRow);
  } catch (err) {
    console.warn("[DB] Failed to fetch jobs from PostgreSQL:", err);
    return null;
  }
}

export async function fetchJobByNoFromPostgres(jobNo: string): Promise<JobRecord | null> {
  const p = getDbPool();
  if (!p) return null;
  try {
    const res = await p.query(`${JOB_SELECT_SQL} WHERE job_no = $1 LIMIT 1;`, [jobNo]);
    return res.rows[0] ? mapPostgresJobRow(res.rows[0]) : null;
  } catch (err) {
    console.warn("[DB] Failed to fetch single job from PostgreSQL:", err);
    return null;
  }
}

export async function fetchTransportFromPostgres(): Promise<TransportRecord[] | null> {
  const p = getDbPool();
  if (!p) return null;
  try {
    await ensureTransportColumns(p);
    const res = await p.query(`
      SELECT
        trip_no AS "tripNo",
        trip_no AS "transportNo",
        job_no AS "jobNo",
        customer,
        driver,
        COALESCE(driver_name, driver) AS "driverName",
        transporter,
        plate_no AS "plateNo",
        truck_type AS "truckType",
        truck_type AS "container",
        pickup_location AS "pickupLocation",
        pickup_date AS "pickupDate",
        delivery_location AS "deliveryLocation",
        deliver_date AS "deliverDate",
        deliver_date AS "deliver",
        return_depot AS "returnDepot",
        status,
        pod,
        NULLIF(join_no, '') AS "joinNo",
        NULLIF(delivery_by, '') AS "deliveryBy",
        NULLIF(delivery_request_date, '') AS "deliveryRequestDate",
        NULLIF(delivery_actual_date, '') AS "deliveryActualDate",
        NULLIF(invoice_no, '') AS "invoiceNo",
        NULLIF(erp_status, '') AS "erpStatus",
        NULLIF(pickup_time, '') AS "pickupTime",
        NULLIF(delivery_time, '') AS "deliveryTime",
        NULLIF(return_date, '') AS "returnDate",
        NULLIF(return_time, '') AS "returnTime"
      FROM public.transport_trips
      ORDER BY trip_no ASC;
    `);
    return res.rows as TransportRecord[];
  } catch (err) {
    console.warn("[DB] Failed to fetch transport from PostgreSQL:", err);
    return null;
  }
}

/** ทุกแถวที่ใช้เลขงานนี้ (เลขงานซ้ำได้ เช่น แถวชิปเมนท์กับแถว Transport) — null = อ่านฐานข้อมูลไม่ได้ */
export async function fetchJobRowsByNoFromPostgres(jobNo: string): Promise<JobRecord[] | null> {
  const p = getDbPool();
  if (!p) return null;
  try {
    const res = await p.query(`${JOB_SELECT_SQL} WHERE job_no = $1 ORDER BY id ASC;`, [jobNo]);
    return res.rows.map(mapPostgresJobRow);
  } catch (err) {
    console.warn("[DB] Failed to fetch job rows from PostgreSQL:", err);
    return null;
  }
}

/** rowId: แก้เฉพาะแถวนั้น (ใช้เสมอเมื่อรู้ id เพราะเลขงานซ้ำได้) */
export async function updateJobInPostgres(
  jobNo: string,
  patch: Partial<JobRecord>,
  rowId?: string
): Promise<boolean> {
  const p = getDbPool();
  if (!p) return false;

  const fieldMap: Record<string, string> = {
    updateStatus: "update_status",
    status: "status",
    statusDetail: "status_detail",
    statusRaw: "status_raw",
    remark: "remark",
    version: "version",
    etd: "etd",
    eta: "eta",
    draftDate: "draft_date",
    customsDate: "customs_date",
    doDate: "do_date",
    clearDate: "clear_date",
    advanceDate: "advance_date",
    draftCustoms: "draft_customs",
    advanceDoc: "advance_doc",
    doReleased: "do_released",
    customsFiled: "customs_filed",
    cleared: "cleared",
    customer: "customer",
    bl: "bl",
    mbl: "mbl",
    hbl: "hbl",
    invoiceNo: "invoice_no",
    declarationNo: "declaration_no",
    containerType: "container_type",
    consignee: "consignee",
  };

  const setClauses: string[] = [];
  const values: any[] = [];
  let paramIdx = 1;

  const DATE_PATCH_KEYS = new Set([
    "etd", "eta", "jobDate", "draftDate", "customsDate", "doDate", "clearDate", "advanceDate",
  ]);
  for (const [key, val] of Object.entries(patch)) {
    if (key in fieldMap) {
      setClauses.push(`${fieldMap[key]} = $${paramIdx++}`);
      if (DATE_PATCH_KEYS.has(key)) {
        values.push(sanitizeDate(val));
      } else {
        values.push(val === "" ? null : val);
      }
    }
  }

  if (setClauses.length === 0) return false;
  setClauses.push("updated_at = CURRENT_TIMESTAMP");
  values.push(rowId ?? jobNo);
  const whereCol = rowId ? "id" : "job_no";

  const applyUpdate = async (poolInstance: Pool) => {
    let client: PoolClient;
    try {
      client = await poolInstance.connect();
    } catch (err) {
      console.error("[DB] update connect error:", err);
      return false;
    }
    try {
      await client.query("BEGIN");
      // สถานะเดิมก่อนแก้ (ใช้บันทึก log สถานะ)
      const touchesStatus = ["status", "statusDetail", "statusRaw"].some((k) => k in patch);
      const before = touchesStatus
        ? await client.query(
            `SELECT id, status, status_detail, status_raw FROM public.jobs WHERE ${whereCol} = $1 FOR UPDATE`,
            [rowId ?? jobNo]
          )
        : null;
      const result = await client.query(
        `UPDATE public.jobs SET ${setClauses.join(", ")} WHERE ${whereCol} = $${paramIdx}`,
        values
      );
      // ไม่มีแถวถูกแก้ = ไม่ได้บันทึกจริง ห้ามรายงานว่าสำเร็จ
      if (!result.rowCount) {
        await client.query("ROLLBACK");
        return false;
      }
      if (before && before.rows.length === 1) {
        const r = before.rows[0];
        const prev = stageOf(r.status, r.status_detail, r.status_raw);
        const next = stageOf(
          patch.status ?? r.status,
          patch.statusDetail ?? r.status_detail,
          patch.statusRaw ?? r.status_raw
        );
        if (prev !== next) {
          await insertStageChanges(client, [{ key: String(r.id), prev, next, source: "web_edit" }]);
        }
      }

      for (const [key, val] of Object.entries(patch)) {
        if (key in fieldMap && key !== "version") {
          await client.query(
            `INSERT INTO public.job_history (job_no, field_name, new_value, source_file, changed_at)
             VALUES ($1, $2, $3, 'web_edit', CURRENT_TIMESTAMP)`,
            [jobNo, key, String(val ?? "")]
          );
        }
      }

      await client.query("COMMIT");
      return true;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      console.error("[DB] update error:", err);
      return false;
    } finally {
      client.release();
    }
  };

  const successCloud = await applyUpdate(p);

  // Best effort sync to local LAN PostgreSQL if reachable
  const localP = getLocalDbPool();
  if (localP) {
    applyUpdate(localP).catch(() => {});
  }

  return successCloud;
}

const JOB_COLS = [
  "id", "job_no", "service", "service_label", "status", "status_detail", "status_raw",
  "customer", "consignee", "bl", "mbl", "hbl", "join_no", "update_status",
  "etd", "eta", "job_date", "month", "year",
  "draft_customs", "advance_doc", "do_released", "customs_filed", "cleared",
  "draft_date", "customs_date", "do_date", "clear_date", "advance_date",
  "remark", "source_sheet", "source_row", "running_no", "version",
  "next_action", "age_days", "flags", "invoice_no", "declaration_no", "container_type",
  "gross_weight", "cbm", "commodity", "cs_name", "data_source"
];

const CUSTOMS_CODES = ["0109", "0209", "0309", "0409"];

/**
 * คอลัมน์ update_status ใช้เก็บได้ทั้งข้อความที่ผู้ใช้พิมพ์และรหัสใบขน
 * ข้อความของผู้ใช้ต้องคงไว้เสมอ ส่วนรหัสใบขนให้ขยับไปข้างหน้าตาม customsStatus ที่ใหม่กว่า
 */
export function resolveUpdateStatus(j: Pick<JobRecord, "updateStatus" | "customsStatus">): string {
  const current = j.updateStatus || "";
  const next = j.customsStatus || "";
  if (!current) return next;
  const from = CUSTOMS_CODES.indexOf(current);
  return from >= 0 && CUSTOMS_CODES.indexOf(next) > from ? next : current;
}

/** รหัสแถวงานที่ใช้เป็น primary key (เหมือนกันทั้งตอนบันทึกและตอนเก็บ log สถานะ) */
function jobRowId(j: JobRecord, idx: number): string {
  return j.id || `${j.month || "M"}_${j.sourceRow || (idx + 1)}_${j.jobNo || "UNKNOWN"}`;
}

async function executeJobsUpsertOnPool(poolInstance: Pool, jobs: JobRecord[], chunkSize = 100): Promise<number> {
  // Deduplicate by primary key `id` to prevent PostgreSQL "ON CONFLICT DO UPDATE command cannot affect row a second time"
  const dedupedMap = new Map<string, JobRecord>();
  jobs.forEach((j, idx) => {
    const rowId = jobRowId(j, idx);
    dedupedMap.set(rowId, { ...j, id: rowId });
  });
  const uniqueJobs = Array.from(dedupedMap.values());

  const client: PoolClient = await poolInstance.connect();
  let totalProcessed = 0;

  try {
    await client.query("BEGIN");

    for (let i = 0; i < uniqueJobs.length; i += chunkSize) {
      const chunk = uniqueJobs.slice(i, i + chunkSize);
      const valueRows: string[] = [];
      const params: any[] = [];
      let pIdx = 1;

      for (const j of chunk) {
        const rowId = j.id;
        const rowPlaceholders: string[] = [];
        const rowVals = [
          rowId,
          j.jobNo || "UNKNOWN",
          j.service || "SEA Import",
          j.serviceLabel || j.service || "SEA Import",
          j.status || "In Progress",
          j.statusDetail || "",
          j.statusRaw || "",
          j.customer || "",
          j.consignee || "",
          j.bl || "",
          j.mbl || "",
          j.hbl || "",
          j.joinNo || "",
          resolveUpdateStatus(j),
          sanitizeDate(j.etd),
          sanitizeDate(j.eta),
          sanitizeDate(j.jobDate),
          j.month || "",
          sanitizeNum(j.year),
          Boolean(j.draftCustoms),
          Boolean(j.advanceDoc),
          Boolean(j.doReleased),
          Boolean(j.customsFiled),
          Boolean(j.cleared),
          sanitizeDate(j.draftDate),
          sanitizeDate(j.customsDate),
          sanitizeDate(j.doDate),
          sanitizeDate(j.clearDate),
          sanitizeDate(j.advanceDate),
          j.remark || "",
          j.sourceSheet || "",
          sanitizeNum(j.sourceRow),
          sanitizeNum(j.runningNo),
          sanitizeNum(j.version) || 1,
          j.nextAction || "",
          sanitizeNum(j.ageDays),
          JSON.stringify(Array.isArray(j.flags) ? j.flags : []),
          j.invoiceNo || "",
          j.declarationNo || "",
          j.containerType || "",
          sanitizeNum(j.grossWeight),
          sanitizeNum(j.cbm),
          j.commodity || "",
          j.csName || "",
          j.dataSource || "upload"
        ];

        for (const val of rowVals) {
          rowPlaceholders.push(`$${pIdx++}`);
          params.push(val);
        }
        valueRows.push(`(${rowPlaceholders.join(", ")})`);
      }

      const updateSet = JOB_COLS
        .filter((c) => c !== "id")
        .map((c) => `${c} = EXCLUDED.${c}`)
        .join(", ") + ", updated_at = CURRENT_TIMESTAMP";

      const query = `
        INSERT INTO public.jobs (${JOB_COLS.join(", ")})
        VALUES ${valueRows.join(",\n")}
        ON CONFLICT (id) DO UPDATE SET
          ${updateSet};
      `;

      await client.query(query, params);
      totalProcessed += chunk.length;
    }

    await client.query("COMMIT");
    return totalProcessed;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function upsertJobsToPostgres(
  jobs: JobRecord[]
): Promise<{ success: boolean; total: number; error?: string }> {
  if (!jobs || jobs.length === 0) return { success: true, total: 0 };
  const p = getDbPool();
  if (!p) return { success: false, total: 0, error: "No DATABASE_URL configured" };

  try {
    // อ่านสถานะเดิมก่อนบันทึก เพื่อเก็บ log การเปลี่ยนสถานะ (deduplicate ตาม jobRowId ก่อนกัน log ซ้ำ)
    const keyedMap = new Map<string, { key: string; stage: ReturnType<typeof classifyJob> }>();
    jobs.forEach((j, idx) => {
      const key = jobRowId(j, idx);
      keyedMap.set(key, { key, stage: classifyJob(j) });
    });
    const keyed = Array.from(keyedMap.values());
    const before = await fetchJobStages(p, keyed.map((k) => k.key)).catch((err) => {
      console.warn("[DB] stage log read warning:", err?.message);
      return null;
    });

    const total = await executeJobsUpsertOnPool(p, jobs);

    if (before) {
      await insertStageChanges(p, diffStages(before, keyed, "upload")).catch((err) => {
        console.warn("[DB] stage log write warning:", err?.message);
      });
    }
    
    // Also sync to local LAN PostgreSQL if accessible
    const localP = getLocalDbPool();
    if (localP) {
      executeJobsUpsertOnPool(localP, jobs).catch((err) => {
        console.warn("[DB] Local LAN postgres jobs sync warning:", err?.message);
      });
    }

    return { success: true, total };
  } catch (err: any) {
    console.error("[DB] upsertJobsToPostgres error:", err);
    return { success: false, total: 0, error: err?.message || String(err) };
  }
}

const TRANSPORT_COLS = [
  "trip_no", "job_no", "customer", "driver", "truck_type", "deliver_date", "status", "pod",
  "driver_name", "transporter", "plate_no", "pickup_location", "pickup_date", "delivery_location", "return_depot",
  "join_no", "delivery_by", "delivery_request_date", "delivery_actual_date", "invoice_no", "erp_status",
  "pickup_time", "delivery_time", "return_date", "return_time"
];

/** ตรวจคอลัมน์ Transport Performance แบบ read-only ก่อน (หลีกเลี่ยง ALTER TABLE ACCESS EXCLUSIVE lock ทุก cold start) */
const EXTRA_TRANSPORT_COLS = ["join_no", "delivery_by", "delivery_request_date", "delivery_actual_date", "invoice_no", "erp_status", "pickup_time", "delivery_time", "return_date", "return_time"];
const transportSchemaReady = new WeakMap<Pool, Promise<void>>();
function ensureTransportColumns(poolInstance: Pool): Promise<void> {
  let ready = transportSchemaReady.get(poolInstance);
  if (!ready) {
    ready = poolInstance
      .query(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'transport_trips' AND column_name = ANY($1::text[])`,
        [EXTRA_TRANSPORT_COLS]
      )
      .then(async (res) => {
        if (res.rows.length >= EXTRA_TRANSPORT_COLS.length) return;
        await poolInstance.query(`
          ALTER TABLE public.transport_trips
            ADD COLUMN IF NOT EXISTS join_no TEXT,
            ADD COLUMN IF NOT EXISTS delivery_by TEXT,
            ADD COLUMN IF NOT EXISTS delivery_request_date TEXT,
            ADD COLUMN IF NOT EXISTS delivery_actual_date TEXT,
            ADD COLUMN IF NOT EXISTS invoice_no TEXT,
            ADD COLUMN IF NOT EXISTS erp_status TEXT,
            ADD COLUMN IF NOT EXISTS pickup_time TEXT,
            ADD COLUMN IF NOT EXISTS delivery_time TEXT,
            ADD COLUMN IF NOT EXISTS return_date TEXT,
            ADD COLUMN IF NOT EXISTS return_time TEXT;
        `);
      })
      .catch((err) => {
        transportSchemaReady.delete(poolInstance);
        throw err;
      });
    transportSchemaReady.set(poolInstance, ready);
  }
  return ready;
}

async function executeTransportUpsertOnPool(poolInstance: Pool, trips: any[], chunkSize = 100): Promise<number> {
  // Deduplicate by primary key `trip_no` to prevent PostgreSQL "ON CONFLICT DO UPDATE command cannot affect row a second time"
  const dedupedTripsMap = new Map<string, any>();
  for (const t of trips) {
    const tripNo = (t.tripNo || t.transportNo || "").trim();
    if (tripNo) dedupedTripsMap.set(tripNo, t);
  }
  const uniqueTrips = Array.from(dedupedTripsMap.values());

  await ensureTransportColumns(poolInstance);
  const client: PoolClient = await poolInstance.connect();
  let totalProcessed = 0;

  try {
    await client.query("BEGIN");

    for (let i = 0; i < uniqueTrips.length; i += chunkSize) {
      const chunk = uniqueTrips.slice(i, i + chunkSize);
      const valueRows: string[] = [];
      const params: any[] = [];
      let pIdx = 1;

      for (const t of chunk) {
        const tripNo = (t.tripNo || t.transportNo || "").trim();
        if (!tripNo) continue;

        const placeholders: string[] = [];
        const rowVals = [
          tripNo,
          t.jobNo || "",
          t.customer || "",
          t.driver || t.driverName || "",
          t.truckType || t.container || "",
          t.deliverDate || t.deliver || null,
          t.status || "",
          t.pod || "",
          t.driverName || t.driver || "",
          t.transporter || "",
          t.plateNo || "",
          t.pickupLocation || "",
          t.pickupDate || null,
          t.deliveryLocation || "",
          t.returnDepot || "",
          t.joinNo || "",
          t.deliveryBy || "",
          t.deliveryRequestDate || null,
          t.deliveryActualDate || null,
          t.invoiceNo || "",
          t.erpStatus || "",
          t.pickupTime || "",
          t.deliveryTime || "",
          t.returnDate || null,
          t.returnTime || ""
        ];

        for (const v of rowVals) {
          placeholders.push(`$${pIdx++}`);
          params.push(v);
        }
        valueRows.push(`(${placeholders.join(", ")})`);
      }

      if (valueRows.length === 0) continue;

      // ค่าว่างจากไฟล์ต้องไม่ล้างข้อมูลเดิม (เช่น ทะเบียนรถ) และเที่ยวที่ยกเลิกไว้ไม่ถูกเปลี่ยนสถานะ
      // (การบันทึกสถานะ ERP จาก PDF ส่งมาแค่เลข TS + erpStatus จึงต้องไม่ล้างช่องอื่น)
      const updateSet = TRANSPORT_COLS
        .filter((c) => c !== "trip_no")
        .map((c) =>
          c === "status"
            ? `status = CASE WHEN public.transport_trips.status = 'ยกเลิก' THEN public.transport_trips.status ELSE COALESCE(NULLIF(EXCLUDED.status, ''), public.transport_trips.status) END`
            : `${c} = COALESCE(NULLIF(EXCLUDED.${c}, ''), public.transport_trips.${c})`
        )
        .join(", ") + ", updated_at = CURRENT_TIMESTAMP";

      const query = `
        INSERT INTO public.transport_trips (${TRANSPORT_COLS.join(", ")})
        VALUES ${valueRows.join(",\n")}
        ON CONFLICT (trip_no) DO UPDATE SET
          ${updateSet};
      `;

      await client.query(query, params);
      totalProcessed += valueRows.length;
    }

    await client.query("COMMIT");
    return totalProcessed;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function upsertTransportToPostgres(
  trips: any[]
): Promise<{ success: boolean; total: number; error?: string }> {
  if (!trips || trips.length === 0) return { success: true, total: 0 };
  const p = getDbPool();
  if (!p) return { success: false, total: 0, error: "No DATABASE_URL configured" };

  try {
    const total = await executeTransportUpsertOnPool(p, trips);

    const localP = getLocalDbPool();
    if (localP) {
      executeTransportUpsertOnPool(localP, trips).catch((err) => {
        console.warn("[DB] Local LAN postgres transport sync warning:", err?.message);
      });
    }

    return { success: true, total };
  } catch (err: any) {
    console.error("[DB] upsertTransportToPostgres error:", err);
    return { success: false, total: 0, error: err?.message || String(err) };
  }
}

const FINANCE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS public.finance_records (
    job_no TEXT PRIMARY KEY,
    customer TEXT NOT NULL DEFAULT '',
    month TEXT,
    revenue DOUBLE PRECISION NOT NULL DEFAULT 0,
    cost DOUBLE PRECISION NOT NULL DEFAULT 0,
    profit DOUBLE PRECISION NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`;

export async function fetchFinanceFromPostgres(): Promise<FinanceRecord[] | null> {
  const p = getDbPool();
  if (!p) return null;

  try {
    const res = await p.query(
      `SELECT
        job_no AS "jobNo",
        customer,
        month,
        revenue,
        cost,
        profit
      FROM public.finance_records
      ORDER BY month DESC NULLS LAST, job_no ASC`
    );
    return res.rows.map((row: any) => ({
      jobNo: String(row.jobNo),
      customer: String(row.customer || ""),
      month: row.month ? String(row.month) : null,
      revenue: Number(row.revenue) || 0,
      cost: Number(row.cost) || 0,
      profit: Number(row.profit) || 0,
    }));
  } catch (err: any) {
    if (err?.code === "42P01") {
      return [];
    }
    console.warn("[DB] Failed to fetch finance from PostgreSQL:", err);
    return null;
  }
}

async function executeFinanceUpsertOnPool(
  poolInstance: Pool,
  records: FinanceRecord[],
  chunkSize = 200
): Promise<number> {
  const deduped = new Map<string, FinanceRecord>();
  for (const r of records) {
    const jobNo = String(r.jobNo || "").trim();
    if (jobNo) deduped.set(jobNo, { ...r, jobNo });
  }
  const uniqueRecords = Array.from(deduped.values());
  if (uniqueRecords.length === 0) return 0;

  const client: PoolClient = await poolInstance.connect();
  let totalProcessed = 0;

  try {
    await client.query("BEGIN");
    await client.query(FINANCE_TABLE_SQL);

    for (let i = 0; i < uniqueRecords.length; i += chunkSize) {
      const chunk = uniqueRecords.slice(i, i + chunkSize);
      const valueRows: string[] = [];
      const params: any[] = [];
      let pIdx = 1;

      for (const r of chunk) {
        valueRows.push(`($${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++})`);
        params.push(
          r.jobNo,
          r.customer || "",
          r.month || null,
          Number(r.revenue) || 0,
          Number(r.cost) || 0,
          Number(r.profit) || 0
        );
      }

      await client.query(
        `INSERT INTO public.finance_records (job_no, customer, month, revenue, cost, profit)
         VALUES ${valueRows.join(",\n")}
         ON CONFLICT (job_no) DO UPDATE SET
           customer = EXCLUDED.customer,
           month = EXCLUDED.month,
           revenue = EXCLUDED.revenue,
           cost = EXCLUDED.cost,
           profit = EXCLUDED.profit,
           updated_at = CURRENT_TIMESTAMP;`,
        params
      );
      totalProcessed += chunk.length;
    }

    await client.query("COMMIT");
    return totalProcessed;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function upsertFinanceToPostgres(
  records: FinanceRecord[]
): Promise<{ success: boolean; total: number; error?: string }> {
  if (!records || records.length === 0) return { success: true, total: 0 };
  const p = getDbPool();
  if (!p) return { success: false, total: 0, error: "No DATABASE_URL configured" };

  try {
    const total = await executeFinanceUpsertOnPool(p, records);

    const localP = getLocalDbPool();
    if (localP) {
      executeFinanceUpsertOnPool(localP, records).catch((err) => {
        console.warn("[DB] Local LAN postgres finance sync warning:", err?.message);
      });
    }

    return { success: true, total };
  } catch (err: any) {
    console.error("[DB] upsertFinanceToPostgres error:", err);
    return { success: false, total: 0, error: err?.message || String(err) };
  }
}

/* ============================================================================
 * AIR / OCEAN FREIGHT (public.freight_jobs + public.freight_imports)
 * ตารางสร้างด้วย sql/migrations/2026-12-01_freight_jobs.sql
 * ============================================================================ */

/** null = ไม่มีฐานข้อมูล / ยังไม่ได้รัน migration / อ่านไม่ได้ → ให้ผู้เรียกใช้ไฟล์สำรอง */
export async function fetchFreightFromPostgres(): Promise<FreightDataset | null> {
  const p = getDbPool();
  if (!p) return null;
  try {
    const [jobsRes, importRes] = await Promise.all([
      p.query(`SELECT data FROM public.freight_jobs ORDER BY job_date DESC NULLS LAST, job_no DESC`),
      p.query(`SELECT imported_at, sources FROM public.freight_imports ORDER BY imported_at DESC LIMIT 1`),
    ]);
    const last = importRes.rows[0];
    return {
      records: jobsRes.rows.map((r) => r.data as FreightRecord),
      generatedAt: last ? new Date(last.imported_at).toISOString() : "",
      sources: last?.sources ?? [],
    };
  } catch (err: any) {
    console.warn("[DB] fetchFreightFromPostgres:", err?.message);
    return null;
  }
}

/**
 * บันทึกชุดข้อมูล Freight ทั้งชุด (ผู้เรียกส่งชุดที่รวมแล้ว) ภายใน transaction เดียว:
 * upsert ทุกงาน แล้วเอางานที่ไม่อยู่ในชุดใหม่ออก — ถ้าขั้นใดล้มเหลวจะย้อนกลับทั้งหมด
 */
export async function replaceFreightInPostgres(
  dataset: FreightDataset
): Promise<{ success: boolean; total: number; error?: string }> {
  const p = getDbPool();
  if (!p) return { success: false, total: 0, error: "No DATABASE_URL configured" };
  if (dataset.records.length === 0) return { success: false, total: 0, error: "ชุดข้อมูลว่าง ไม่บันทึกทับ" };
  let client: PoolClient | null = null;
  try {
    client = await p.connect();
    await client.query("BEGIN");
    // สถานะ Freight เดิม เพื่อเก็บ log การเปลี่ยนสถานะ
    const freightStage = (r: FreightRecord) => classifyJob(freightToJobRecord(r));
    const prevRes = await client.query(`SELECT job_no, data FROM public.freight_jobs`);
    const beforeStages = new Map(
      prevRes.rows
        .filter((r) => r.data && typeof r.data === "object")
        .map((r) => [`${FREIGHT_ROW_PREFIX}${r.job_no}`, freightStage(r.data as FreightRecord)] as const)
    );
    // Deduplicate by primary key `job_no` before chunked ON CONFLICT DO UPDATE
    const uniqueRecords = Array.from(new Map(dataset.records.map((r) => [r.jobNo, r])).values());
    const stageChanges = diffStages(
      beforeStages,
      uniqueRecords.map((r) => ({ key: `${FREIGHT_ROW_PREFIX}${r.jobNo}`, stage: freightStage(r) })),
      "freight_upload"
    );
    const CHUNK = 200;
    for (let i = 0; i < uniqueRecords.length; i += CHUNK) {
      const chunk = uniqueRecords.slice(i, i + CHUNK);
      const values: unknown[] = [];
      const rows = chunk.map((r, k) => {
        const b = k * 6;
        values.push(r.jobNo, r.mode, sanitizeDate(r.jobDate), r.customer || null, r.status || null, JSON.stringify(r));
        return `($${b + 1}, $${b + 2}, $${b + 3}::date, $${b + 4}, $${b + 5}, $${b + 6}::jsonb, now())`;
      });
      await client.query(
        `INSERT INTO public.freight_jobs (job_no, mode, job_date, customer, status, data, updated_at)
         VALUES ${rows.join(",")}
         ON CONFLICT (job_no) DO UPDATE SET
           mode = EXCLUDED.mode, job_date = EXCLUDED.job_date, customer = EXCLUDED.customer,
           status = EXCLUDED.status, data = EXCLUDED.data, updated_at = now()`,
        values
      );
    }
    await client.query(`DELETE FROM public.freight_jobs WHERE NOT (job_no = ANY($1::text[]))`, [
      uniqueRecords.map((r) => r.jobNo),
    ]);
    await client.query(`INSERT INTO public.freight_imports (sources, job_count) VALUES ($1::text[], $2)`, [
      dataset.sources,
      uniqueRecords.length,
    ]);
    await insertStageChanges(client, stageChanges);
    await client.query("COMMIT");
    return { success: true, total: uniqueRecords.length };
  } catch (err: any) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("[DB] replaceFreightInPostgres error:", err);
    return { success: false, total: 0, error: err?.message || String(err) };
  } finally {
    client?.release();
  }
}
