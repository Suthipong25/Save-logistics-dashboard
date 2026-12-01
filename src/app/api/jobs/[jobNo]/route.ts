import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { verifyWriteRequest } from "@/lib/auth";
import { getJobs, updateJobInMemory } from "@/lib/data-store";
import {
  updateJobInPostgres,
  fetchJobByNoFromPostgres,
  fetchJobRowsByNoFromPostgres,
  isDbConfigured,
} from "@/lib/db";

const SHEET_COLUMN_MAP: Record<
  string,
  Record<string, string>
> = {
  "SEA Import": {
    job: "D",
    status: "C",
    etd: "A",
    eta: "B",
    customer: "E",
    bl: "G",
    draft: "H",
    advance: "L",
    do: "N",
    customs: "O",
    cleared: "P",
    updateStatus: "X",
    remark: "Y",
  },
  "AIR Import": {
    job: "D",
    status: "C",
    etd: "A",
    eta: "B",
    customer: "E",
    bl: "G",
    draft: "H",
    advance: "J",
    do: "L",
    customs: "M",
    cleared: "N",
    updateStatus: "V",
    remark: "W",
  },
  "Air Export": {
    job: "F",
    status: "E",
    etd: "C",
    eta: "D",
    customer: "G",
    bl: "I",
    draft: "J",
    advance: "N",
    do: "P",
    customs: "Q",
    cleared: "R",
    updateStatus: "Z",
    remark: "AA",
  },
  "AIR Export": {
    job: "F",
    status: "E",
    etd: "C",
    eta: "D",
    customer: "G",
    bl: "I",
    draft: "J",
    advance: "N",
    do: "P",
    customs: "Q",
    cleared: "R",
    updateStatus: "Z",
    remark: "AA",
  },
  "SEA Export": {
    job: "G",
    status: "F",
    etd: "D",
    eta: "E",
    customer: "H",
    bl: "J",
    draft: "K",
    advance: "O",
    do: "T",
    customs: "Q",
    cleared: "S",
    updateStatus: "AD",
    remark: "AE",
  },
  Freight: {
    job: "E",
    status: "D",
    etd: "A",
    eta: "B",
    customer: "F",
    updateStatus: "AA",
    remark: "AB",
  },
};

export async function GET(
  _req: NextRequest,
  { params }: { params: { jobNo: string } }
) {
  const jobNo = decodeURIComponent(params.jobNo);
  const currentJob =
    (await fetchJobByNoFromPostgres(jobNo)) ||
    getJobs().find((j) => j.jobNo === jobNo);
  if (!currentJob) {
    return NextResponse.json({ error: "ไม่พบหมายเลขงานนี้" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, job: currentJob });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { jobNo: string } }
) {
  const authResult = await verifyWriteRequest(req);
  if (!authResult.authorized) {
    return authResult.response;
  }
  const role = authResult.role;

  const jobNo = decodeURIComponent(params.jobNo);
  const body = await req.json();

  // 1. หาแถวที่จะแก้ (ฐานข้อมูลก่อน ไฟล์ jobs.json อาจเก่า)
  // เลขงานซ้ำได้ จึงต้องระบุด้วย id — ระบุไม่ได้ชัดเจนให้ตอบ 409 ห้ามเดา
  const pgRows = await fetchJobRowsByNoFromPostgres(jobNo);
  const candidates =
    pgRows && pgRows.length > 0 ? pgRows : getJobs().filter((j) => j.jobNo === jobNo);
  if (candidates.length === 0) {
    return NextResponse.json({ error: "ไม่พบหมายเลขงานนี้" }, { status: 404 });
  }
  const requestedId = body?.id ? String(body.id) : "";
  const currentJob = requestedId
    ? candidates.find((j) => String(j.id) === requestedId)
    : candidates.length === 1
    ? candidates[0]
    : undefined;
  if (!currentJob) {
    return NextResponse.json(
      { ok: false, error: "ระบุงานที่จะแก้ไม่ได้ (เลขงานซ้ำหรือข้อมูลเปลี่ยนแล้ว) กรุณารีเฟรชหน้าแล้วลองใหม่" },
      { status: 409 }
    );
  }
  const rowId = currentJob.id ? String(currentJob.id) : undefined;

  // Whitelist ฟิลด์ที่อนุญาตให้แก้ไขผ่านหน้าเว็บ (ไม่รวม status / statusDetail / statusRaw เพราะสถานะจะเปลี่ยนเฉพาะเมื่ออัปโหลดไฟล์เอกสารเท่านั้น)
  const allowedKeys = [
    "bl",
    "mbl",
    "hbl",
    "invoiceNo",
    "declarationNo",
    "containerType",
    "etd",
    "eta",
    "draftDate",
    "customsDate",
    "doDate",
    "clearDate",
    "advanceDate",
    "draftCustoms",
    "advanceDoc",
    "doReleased",
    "customsFiled",
    "cleared",
    "updateStatus",
    "remark",
    ...(role === "admin" ? ["customer", "consignee"] : []),
  ];

  const sanitizedPatch: Record<string, any> = {};
  for (const k of allowedKeys) {
    if (body[k] !== undefined) {
      sanitizedPatch[k] = body[k];
    }
  }

  // 3. จัดการเลข version (Last-Write-Wins: อนุญาตให้ผู้ใช้ทุกคนบันทึกได้ทันทีเสมอ ไม่บล็อกด้วย 409 Conflict)
  const currentVersion = (currentJob as { version?: number }).version || 1;
  const nextVersion =
    Math.max(currentVersion, Number(body.expectedVersion) || 1) + 1;

  // 4. บันทึกลงฐานข้อมูลก่อน ถ้าไม่สำเร็จต้องหยุด ไม่ส่งต่อไป Excel หรือไฟล์ในเครื่อง
  const dbConfigured = isDbConfigured();
  const dbSynced = dbConfigured
    ? await updateJobInPostgres(jobNo, { ...sanitizedPatch, version: nextVersion }, rowId)
    : false;
  if (dbConfigured && !dbSynced) {
    return NextResponse.json(
      { ok: false, error: "บันทึกลงฐานข้อมูลไม่สำเร็จ ข้อมูลยังไม่ถูกแก้ไข กรุณาลองใหม่" },
      { status: 500 }
    );
  }

  // 5. สร้างรายการแก้ไขและส่ง Webhook ไปหา n8n (POST /webhook/job-edit-v031)
  const editId = crypto.randomUUID();
  const sourceSheet = currentJob.sourceSheet || currentJob.service || "SEA Import";
  const sourceRow = currentJob.sourceRow || 2;
  const cols = SHEET_COLUMN_MAP[sourceSheet] || SHEET_COLUMN_MAP["SEA Import"];

  const webhookPayload = {
    editId,
    jobNo,
    sourceSheet,
    sourceRow,
    expectedVersion: currentVersion,
    excelColMap: cols,
    // ส่งเฉพาะฟิลด์ที่ผ่าน whitelist และถูกบันทึกจริง (ห้ามใช้ body ดิบ)
    changes: Object.fromEntries(
      [
        "etd",
        "eta",
        "draftDate",
        "customsDate",
        "doDate",
        "clearDate",
        "advanceDate",
        "updateStatus",
        "remark",
      ].map((k) => [k, sanitizedPatch[k]])
    ),
  };

  const n8nWebhookUrl = process.env.N8N_EDIT_WEBHOOK_URL;
  let syncedViaN8n = false;
  if (n8nWebhookUrl) {
    try {
      const rawBody = JSON.stringify(webhookPayload);
      const secret = process.env.WEBHOOK_HMAC_SECRET || "perkin-logistics-secret";
      const signature = crypto
        .createHmac("sha256", secret)
        .update(rawBody)
        .digest("hex");

      const resp = await fetch(n8nWebhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Signature": signature,
        },
        body: rawBody,
        // ฐานข้อมูลบันทึกแล้ว ไม่ให้ n8n ที่ค้างทำให้ผู้ใช้เข้าใจว่าบันทึกไม่สำเร็จ
        signal: AbortSignal.timeout(10_000),
      });
      syncedViaN8n = resp.ok;
    } catch {
      syncedViaN8n = false;
    }
  }

  // 6. อัปเดตข้อมูลในระบบเว็บและเพิ่มเลข version + 1
  const updated = updateJobInMemory(
    jobNo,
    { ...sanitizedPatch, version: nextVersion },
    rowId
  );

  // ไม่มีฐานข้อมูล: ต้องมีงานในไฟล์ในเครื่องจึงถือว่าบันทึกได้
  if (!dbConfigured && !updated) {
    return NextResponse.json(
      { ok: false, error: "ไม่ได้บันทึก: ไม่พบงานนี้ในที่เก็บข้อมูล" },
      { status: 500 }
    );
  }

  const finalJob = {
    ...currentJob,
    ...sanitizedPatch,
    version: nextVersion,
  };

  return NextResponse.json({
    ok: true,
    editId,
    syncedToExcel: syncedViaN8n,
    syncedViaN8n,
    syncedToDb: dbSynced,
    job: finalJob,
    version: nextVersion,
  });
}
