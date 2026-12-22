# สรุปการแก้ไขโค้ด Perkin Logistics Dashboard → นำไปใช้กับ Save Logistics Dashboard

> ที่มา: repo `perkin-logistics-dashboard` branch `main` (ธ.ค. 2026)
> ปลายทาง: `C:\Users\User\Desktop\Fullstack\savelogistics`
> เอกสารนี้ใช้เป็นคู่มือย้ายงาน ให้ทำทีละหัวข้อตามลำดับ แต่ละหัวข้อบอก **ทำอะไร · ไฟล์ไหน · ตรรกะหลัก · ข้อควรระวัง · วิธีตรวจ**

---

## 0. ก่อนเริ่ม — ความต่างของสองโปรเจคที่ต้องรู้

| เรื่อง | Perkin | Save Logistics | ผลต่อการย้าย |
|---|---|---|---|
| ฐานข้อมูล | Supabase โปรเจค `vdyg…` | Supabase **คนละโปรเจค** (`uknu…`) | ต้องรัน SQL migration ใน Supabase ของ Save เอง |
| Next.js | 14.2.16 | 14.2.35 | ไม่มีผล |
| `src/lib/job-match.ts` | `buildJobIndex` / `resolveByKeys` / `AMBIGUOUS_NOTE` | มีอยู่แล้วแต่คนละ API: `buildJobMatchIndex` / `matchShipmentJob` / `jobKey` | **อย่าคัดลอกทับ** ใช้ของ Save ที่มีอยู่ (หัวข้อ 7) |
| `src/lib/auth.ts`, `FinanceView`, `CompanyJobsView` | ไม่มี | มี | route ใหม่ต้องใส่การตรวจสิทธิ์แบบเดียวกับ route อื่นของ Save |
| `ServiceKey` มี `"Freight"` | มี | มีแล้ว | ใช้ได้เลย |
| `MatrixRow.cancelled?` | มี | มีแล้ว | หัวข้อ 5 แก้แค่การแสดงผล |
| `sql/migrations/` | มี | ยังไม่มีโฟลเดอร์ | สร้างใหม่ |

**ห้ามคัดลอกทั้งไฟล์ทับ** ไฟล์ที่ทั้งสองโปรเจคมี (DashboardClient, OverviewView, uploads route, db.ts, excel-parser) แต่ละโปรเจคแก้ไปคนละทางแล้ว ให้ย้ายเฉพาะส่วนที่ระบุ ดู diff ต้นฉบับได้ด้วย `git show <commit>` ใน repo Perkin

---

## 1. แท็บ AIR/OCEAN FREIGHT (งาน SI/SE/AI/AE)  — commit `d268122` + `3e7cf00` บางส่วน

**ทำอะไร:** เมนูใหม่ "AIR/OCEAN FREIGHT" แสดงงานขนส่งระหว่างประเทศจากรายงาน FWD
`SI` = Ocean Import · `SE` = Ocean Export · `AI` = Air Import · `AE` = Air Export

### ไฟล์ใหม่ (คัดลอกได้ทั้งไฟล์)
| ไฟล์ | หน้าที่ |
|---|---|
| `src/lib/freight-parser.ts` | ชนิดข้อมูล `FreightRecord`, ตัวอ่านรายงาน, ตรวจข้อมูลผิดปกติ, แปลงเป็น JobRecord |
| `src/components/dashboard/FreightView.tsx` | หน้าจอแท็บ |
| `scripts/build_freight.ts` | สร้างข้อมูลตั้งต้นจากไฟล์ (รันบนเครื่อง) |

### รายงานต้นทางที่รองรับ (2 แถวต่อ 1 งานทั้งคู่)
| รายงาน | ชื่อไฟล์ตัวอย่าง | ตรวจจับจาก | คอลัมน์สำคัญ (แถวบน / แถวล่าง) |
|---|---|---|---|
| AIR "DAILY SHIPMENT REPORT" | `reportexport (n).xls` | หัวตารางมี `HAWB` | บน: NO, JOB NO, SHIPPER, AGENT, HAWB, FLIGHT, DEST, PKGS, ACTUAL, CHARGE, CS · ล่าง: JOB DATE, CONSIGNEE, MAWB, TIME(=เวลาเครื่องออก), ETA, คอลัมน์ 9 = "V." (คิดตามปริมาตร), SALE |
| SEA "BOOKING REPORT" | `receiptreport (n).xls` | หัวตารางมี `HBL NO.` หรือ `LINER BOOKING` | บน: NO, ETD, CARRIER, AGENT, BOOKING, JOB NO, HBL, LINER BKG, LOCAL CUST, I/V, FEEDER, POL, DISCH ETA, DEST ETA, LOADING, 20', 20'RF, 40', 40'HQ, 40'RF, LCL, TRANSPORT, SHIPPING, CS, COMMODITY · ล่าง: ETA, COLOAD, AGENT REF, BOOKING DATE, JOB DATE, POD DATE, M-B/L, OVERSEA CUST, P/O, VESSEL, DISCH PORT, DEST PORT, SALE |
| JOB SUBMITTED SUMMARY (PDF) | `doc.pdf` | — | สถานะ (Job Complete / Job Control / ว่าง), ชื่อลูกค้า, OPEN DATE, DAYS |

### ตรรกะที่ต้องรักษาไว้ (เจอจากการเทียบข้อมูลจริงทีละแถว)
- **SEA จัดกลุ่มตามสายเรือ** แถว `CARRIER : ชื่อ - ชื่อ` แล้วตามด้วยงาน และแถว `Total :` → ถ้าช่อง CARRIER ของงานว่างให้ใช้ชื่อจากหัวกลุ่ม
- **M-B/L อยู่แถวล่างคอลัมน์ 7** ห้าม fallback ไปใช้ LINER BOOKING (แถวบนคอลัมน์ 7) เพราะเป็นคนละเลข (ต่างกัน 96 งาน)
- **ETA (SEA):** แถวล่าง ETA → DISCHARGE ETA → DESTINATION ETA ตามลำดับ
- **ท่าขนถ่าย ≠ ปลายทาง:** เก็บ `dischargePort` แยกจาก `destination` (เช่น LAEM CHABANG → LAT KRABANG / SAHATHAI)
- **รหัสสายการบิน (AIR):** 2 ตัวแรกของ FLIGHT ต้องมีตัวอักษรอย่างน้อย 1 ตัว (`TG`, `5J`, `8K`) — `0615/26JUL` ไม่มีรหัส
- **วันบิน (AIR):** มาจาก `FLIGHT` เช่น `LX0087/05JAN` + ปีจากวันเปิดงาน (ข้ามปีถ้าเดือนบินน้อยกว่าเดือนเปิดงานเกิน 6)
- **ตัดอักขระขยะ** (`ÿ`, control chars) ออกจากทุกช่อง
- **ลูกค้า:** ใช้ชื่อจาก PDF ก่อน ถ้าไม่มี: Import = consignee, Export = shipper
- **PDF แปลงด้วย `pdftotext -raw`** — ห้ามใช้ `-layout` (ทำให้แถวสลับกัน)
- **วันที่:** SEA — OPEN DATE ใน PDF = BOOKING DATE ทุกงาน (ปกติ ไม่ใช่ error) · AIR — มี AE 43 งานที่ OPEN DATE ไม่ตรงอะไรเลย (งานคัดลอก) → ติดธง

### ตรวจข้อมูลผิดปกติ `freightWarnings()` (แสดง ⚠ ไม่แก้ข้อมูล)
ETA ก่อน ETD · ETA ก่อนวันเปิดงาน · ไม่มี ETA · OPEN DATE ไม่ตรงทั้ง jobDate และ bookingDate · ไม่มี HAWB/HBL · ไม่มี MAWB/M-B/L (รวม "TBA") · ไม่มีเที่ยวบิน/ชื่อเรือ · ชื่อมีคำว่า `unused` · ไม่มี Shipper/Consignee · ไม่มีสถานะ

### หน้าจอ FreightView
แท็บย่อย ทั้งหมด/SI/SE/AI/AE พร้อมจำนวน · การ์ด KPI (จำนวนงาน, Job Control, CW kg, TEU, LCL CBM) · ค้นหา · กรองเดือน/สถานะ/"ข้อมูลผิดปกติ" · เรียงลำดับ · แบ่งหน้า 50 · คลิกแถวดูรายละเอียด · ปุ่มอัปโหลด `.xls` (แยก AIR/SEA อัตโนมัติ, `mergeFreight` คงสถานะเดิมของงานที่มีอยู่)

### ขั้นตอนใน Save
1. คัดลอก 3 ไฟล์ใหม่ข้างบน
2. `DashboardClient.tsx`: เพิ่ม `"freight"` ใน `PageKey`, `PAGE_META`, รายการเมนู (ไอคอน `Globe2` จาก lucide), state `freight`, prop `initialFreight`, และ `{page === "freight" && <FreightView .../>}`
3. `src/app/page.tsx`: เพิ่ม `"freight"` ใน `validPages` และส่ง `initialFreight` (ดูหัวข้อ 2)
4. ใช้สีและ class ของ Save แทนสี Perkin ถ้า theme ต่างกัน (FreightView ใช้ `#071a2f`, `#f56a22`)

**ตรวจ:** ยอด CW รวมของ AIR ต้องเท่าแถว `TOTAL :` ในไฟล์ · ยอดตู้รายสายเรือต้องเท่าแถว `Total :` ทุกกลุ่ม · จำนวนงานเท่ากับ PDF

---

## 2. เก็บข้อมูล Freight ใน Supabase — commit `15ee3c2`

**ทำไม:** Vercel เขียนไฟล์ไม่ได้ ถ้าเก็บแค่ `data/freight.json` การอัปโหลดในเว็บจริงจะหาย

### ไฟล์
- ใหม่: `sql/migrations/2026-12-01_freight_jobs.sql` — ตาราง `public.freight_jobs` (job_no PK, mode CHECK SI/SE/AI/AE, job_date, customer, status, data jsonb, updated_at) + `public.freight_imports` (ประวัติการนำเข้า) + **เปิด RLS ทั้งสองตาราง**
- `src/lib/db.ts`: เพิ่ม `fetchFreightFromPostgres()` และ `replaceFreightInPostgres()`
- `src/lib/data-store.ts`: เพิ่ม `getFreight()` / `saveFreight()` (ไฟล์สำรอง)
- ใหม่: `src/app/api/freight/route.ts` — GET อ่าน Postgres ก่อน ไม่มีค่อยใช้ไฟล์ · POST บันทึกทั้งชุด
- `src/app/page.tsx`: โหลด `fetchFreightFromPostgres()` ใน `Promise.all` เดียวกับข้อมูลอื่น

### ตรรกะที่ต้องรักษาไว้
- `replaceFreightInPostgres`: upsert ทีละ 200 แถว → ลบงานที่ไม่อยู่ในชุดใหม่ → บันทึก `freight_imports` **ทั้งหมดใน transaction เดียว** และปฏิเสธชุดว่าง
- POST: ตรวจทุกแถวมี jobNo และ mode ถูก, ตัดเลขงานซ้ำ (ไม่งั้น `ON CONFLICT` ใน INSERT เดียวกันจะ error), บันทึก DB ไม่สำเร็จต้องตอบ error ไม่ใช่ "บันทึกแล้ว"
- ไม่ได้รันบน Vercel → เขียนสำเนาลงไฟล์ด้วย (ล้มเหลวได้ถ้ามี DB แล้ว)

### ขั้นตอนใน Save
1. **สำรองข้อมูลก่อน** แล้วรัน migration ใน Supabase SQL Editor ของ Save (คนละโปรเจคกับ Perkin)
2. ย้ายโค้ดตามไฟล์ข้างบน
3. ใส่ข้อมูลตั้งต้น: รัน dev server แล้ว POST `data/freight.json` ของ Save ไปที่ `/api/freight` หรืออัปโหลด `.xls` ในแท็บ
4. **route `/api/freight` ต้องผ่าน `auth.ts` ของ Save** เหมือน route เขียนข้อมูลอื่น (Perkin ไม่มี auth)

**ตรวจ:** `GET /api/freight` ได้ `source: "postgres"` และจำนวนงานเท่ากับไฟล์

---

## 3. หน้าภาพรวม: แถว Freight นับงาน AIR/OCEAN — commit `3e7cf00`

**ทำอะไร:** แถว Freight (FRT) เดิมนับเฉพาะงานที่ service = "Freight" (Perkin มีแค่ 2 งาน) → เปลี่ยนเป็นงาน Freight ทั้งหมด และ **ไม่นับซ้ำ** ในแถว SEA/AIR

### ไฟล์
- `src/lib/freight-parser.ts`: `freightToJobRecord()`, `mergeFreightIntoJobs()`, `FREIGHT_ROW_PREFIX = "freight:"`
- `DashboardClient.tsx`: `overviewJobs = useMemo(() => mergeFreightIntoJobs(jobs, freight.records))` ส่งให้ OverviewView แทน `jobs`
- `OverviewView.tsx`: `isFreightRow()` ตัดงาน Freight ออกจากคิวงานค้างเลยกำหนด (คลิกแล้วเปิด drawer ของทะเบียนชิปเมนท์ไม่ได้)

### การแปลงสถานะ
Job Complete → Completed · Job Control → In Progress (นับเป็น Control) · ว่าง → Booking
เดือน: Export ใช้ ETD, Import ใช้ ETA, ไม่มีใช้ jobDate

**ใน Perkin:** แถวชิปเมนท์ 168 แถวใช้เลข Freight (62 แถวในนั้นมีงาน SH คู่ในทะเบียนด้วย = เคยนับซ้ำ) → ย้ายไปนับที่ Freight
**ใน Save:** ตรวจก่อนว่ามีแถวลักษณะนี้กี่แถว แล้วแจ้งผู้ใช้ก่อนเปลี่ยน เพราะตัวเลขแถว SEA/AIR จะลดลง

---

## 4. ทะเบียนชิปเมนท์ไม่แสดงงาน Freight — commit `4a1d53a`

**กติกา:** เลขงาน Freight = `/^(SI|SE|AI|AE)\d{8}$/` · งานชิปปิ้งขึ้นต้นด้วย `SH` (SHSI, SHSE, SHAI, SHAE, SH, SHT)

- `freight-parser.ts`: `isFreightJobNo()`, `withoutFreightJobs()` (คงแถว `service === "Transport"` ไว้ เพราะเป็นเที่ยวรถของงาน Freight)
- `mergeFreightIntoJobs()` เรียก `withoutFreightJobs()` ก่อน (กันเลข Freight ที่ไม่อยู่ในรายงาน)
- `DashboardClient.tsx`: `shipmentJobs = useMemo(() => withoutFreightJobs(jobs))` ส่งให้ `JobsTable`
- **อย่า**ส่ง `shipmentJobs` ให้ `StagingUploadView` (ต้องใช้ jobs เต็มในการจับคู่ตอนอัปโหลด)
- ข้อมูลในฐานข้อมูลไม่ถูกลบ แค่ไม่แสดง

**ตรวจ:** ค้นหา `AI26120001` (หรือเลข Freight ใดๆ) ในทะเบียนชิปเมนท์ต้องได้ 0

---

## 5. หน้าภาพรวมแสดงจำนวน "ยกเลิก" — commit `a778da8`

**ปัญหา:** แถบมีแค่ Booking/Control/Waiting/Complete → ตัวเลขรวมไม่เท่ายอดทั้งหมด (Perkin: 27 + 2,322 = 2,349 แต่ยอด 2,353 เพราะยกเลิก 4)

- `OverviewView.tsx`: แถวชิปเมนท์นับ `cancelled` ด้วย `classifyJob(j) === "Cancelled"` (กฎเดียวกับสถานะอื่น) และเพิ่ม `matrixTotals.cancelled`
- `overview/ServiceBreakdown.tsx`: เพิ่มส่วนสีเทา `#94a3b8` ในแถบ, ป้าย "N ยกเลิก" (แสดงเมื่อ > 0), คอลัมน์ "ยกเลิก" ในตารางสรุปและแถวรวม, คำอธิบายใต้ตาราง

**ตรวจ:** ทุกแถว Booking + Control + Waiting + Complete + ยกเลิก = Total

---

## 6. แจ้งเที่ยวรถที่หายไปจากรายงาน Transport — commit `364efc8`

**ปัญหา:** ตอนนำเข้า `examination_delivery.xls` ระบบเพิ่ม/อัปเดตเที่ยวรถแต่ไม่เคยรู้ว่าเที่ยวไหนหายไป → เที่ยวที่ FWD ลบหรือออกเลข TS ใหม่ค้างอยู่ (Perkin: TS26090103 ค้าง "กำลังวิ่ง" ทั้งที่ออกเลขใหม่เป็น TS26100006)

### ไฟล์
- `src/lib/excel-parser.ts` `parseTransportRows()`: อ่านช่วงวันที่จากหัวรายงาน `(dd/mm/yyyy - dd/mm/yyyy)` → `reportFrom`/`reportTo` และ `bookingDate` (คอลัมน์ 1 รูปแบบ `dd/mm/yy`) ใส่ในแต่ละเที่ยว — **ไม่บันทึกลง DB** (upsert เลือกคอลัมน์เอง)
- `src/app/api/uploads/route.ts` (ส่วน multipart): คำนวณ `missingTrips` แล้วส่งกลับทั้งโหมดพรีวิวและโหมด auto-apply
- `StagingUploadView.tsx`: แผงสีเหลืองแสดงรายการ, หลัง auto-apply แสดงจำนวนใน toast และคงแผงไว้

### กฎที่ต้องรักษาไว้ (แก้ตาม code review แล้ว)
1. ตรวจเฉพาะเดือน (จากเลข `TSyymm`) ที่ **ช่วงวันที่ของรายงานครอบคลุมทั้งเดือน** — รายงานรายสัปดาห์จึงไม่แจ้งเตือนผิด · ไม่มีหัวรายงานใช้วันจองต่ำสุด–สูงสุด
2. ข้ามเที่ยวที่ยกเลิกด้วย `tripStage(t) !== "Cancelled"` (กฎเดียวกับหน้าภาพรวม)
3. ขึ้น "น่าจะออกเลขใหม่" **เฉพาะ** เมื่องานเดียวกันมีเที่ยวในไฟล์ที่ **ระบบยังไม่มี** — งานหลายตู้ที่มีเที่ยวอื่นอยู่แล้วใช้ข้อความทั่วไป
4. แจ้งเท่านั้น **ห้ามลบหรือแก้อัตโนมัติ** ให้ผู้ใช้ตัดสินเอง (Perkin: ผู้ใช้สั่งตั้ง TS26090103 / TS26100004 เป็น "ยกเลิก")

**ตรวจ:** อัปโหลดแบบพรีวิว (ไม่เปิด auto-apply) ด้วยไฟล์ทั้งปี → ได้รายการที่คาดไว้ · แก้หัวรายงานเป็นช่วง 7 วัน → ต้องได้ 0 รายการ

---

## 7. จัดการเลขงานซ้ำ + ส่งออก/สำรองข้อมูล — commit `2e2fef2`

> งานนี้ค้างอยู่ใน Perkin ก่อนเริ่ม session นี้ (commit รวมไว้) **Save มี `job-match.ts` ของตัวเองแล้ว** ให้เทียบแนวคิด ไม่ใช่คัดลอก

- **หลักการ:** เลขงานซ้ำได้ (เช่น แถวชิปเมนท์กับแถว Transport) → ถ้าระบุแถวไม่ได้ชัดเจน **ข้ามการอัปเดตและแจ้ง ห้ามเดา**
- แก้งานด้วย **row id** ไม่ใช่ job_no · API `PATCH /api/jobs/[jobNo]` ตอบ **409** เมื่อระบุแถวไม่ได้ · JobDrawer สลับดูแถวที่ใช้เลขเดียวกันได้
- `src/lib/export-workbook.ts`: สร้าง Excel ใช้ร่วมกันทั้งปุ่มส่งออกและการสำรองข้อมูล
- `src/lib/snapshots.ts`: บันทึกไฟล์สำรองลงดิสก์เฉพาะ server ที่เก็บไฟล์ได้ (ไม่ใช่ Vercel) และไม่บันทึกถี่กว่า 60 วินาที
- `sql/migrations/2026-11-30_jobs_shipping_fields.sql`: เพิ่มคอลัมน์ `vessel, feeder, carrier, flight_no, flight_time, customs_status` ใน `public.jobs` (ADD IF NOT EXISTS) · โค้ดตรวจว่ามีคอลัมน์หรือไม่และใช้ได้ทั้งก่อน/หลังรัน

**ใน Save:** ตรวจว่า `matchShipmentJob` ของ Save คืนค่า "ambiguous" แล้วข้ามการอัปเดตหรือยัง ถ้ายัง ย้ายเฉพาะพฤติกรรมนี้

---

## 8. การจับคู่งาน SH ↔ Freight (ยังไม่ได้ทำโค้ด — ข้อมูลอ้างอิง)

จาก Booking List Report (`receiptreport (5).xls`, 3,122 งาน SH):
- คอลัมน์ `JOIN NO.` = เลขงาน Freight + `(AIR)`/`(SEA)` เช่น `SHSI26010131 → SI26010020 (SEA)`
- คู่กันแบบ 1:1 เสมอ, ประเภทตรงกันทุกคู่, ช่อง `joinNo` ใน jobs ตรงกับรายงาน 315/315
- 346 งาน SH มี JOIN NO. (327 ตรงกับงาน Freight, 19 เป็นงานข้ามปี/ไม่อยู่ในรายงาน) · งาน Freight ไม่มี SH คู่ 405 งาน
- ข้อมูลผิดที่เจอ: `SH26030380 → SE26040012` ลูกค้าไม่ตรงกัน, 1 แถว JOIN NO. เป็น "(SEA)" เปล่า
- REMARK ภาษาไทยในไฟล์ `.xls` จาก FWD เป็นรหัส **TIS-620** (อ่านแบบ latin1 จะเพี้ยน)

---

## 9. งานข้อมูล (ไม่ใช่โค้ด) ที่ทำใน Perkin

| เรื่อง | รายละเอียด |
|---|---|
| ข้อมูล Freight ตั้งต้น | 732 งาน (SI 390 · SE 191 · AI 88 · AE 63) ใส่ใน `freight_jobs` ผ่าน `/api/freight` |
| เที่ยวรถยกเลิก | `TS26090103` (เดิม กำลังวิ่ง) และ `TS26100004` (เดิม ส่งมอบแล้ว) ตั้งเป็น "ยกเลิก" ใน `transport_trips` ตามที่ผู้ใช้สั่ง |

---

## 10. ข้อควรระวังด้านความปลอดภัย (พบใน Perkin — ตรวจ Save ด้วย)

- **RLS:** ตารางเดิมของ Perkin (`jobs`, `advances`, `transport_trips`, ...) **ปิด RLS** → ถ้า anon key หลุด อ่าน/แก้ได้ผ่าน Supabase API · ตารางใหม่ให้เปิด RLS เสมอ (เว็บใช้ role `postgres` ซึ่งข้าม RLS)
- **รหัสผ่านฐานข้อมูลใน git history:** Perkin มีรหัสหลุดใน history ของ repo public → ตรวจ Save ว่าไม่ได้ commit `.env`
- **ข้อมูลลูกค้าใน repo:** `data/freight.json` มีชื่อลูกค้า — ถ้า repo ของ Save เป็น public ให้พิจารณาไม่ commit ไฟล์นี้ (เว็บอ่านจาก Supabase อยู่แล้ว)

---

## ลำดับที่แนะนำสำหรับ Save

1. หัวข้อ 5 (ยกเลิกในหน้าภาพรวม) — เล็ก ไม่มีความเสี่ยง
2. หัวข้อ 6 (เที่ยวรถที่หายไป) — ใช้รายงาน Transport ชุดเดียวกัน
3. หัวข้อ 1 → 2 → 4 → 3 (Freight: แท็บ → Supabase → ซ่อนจากทะเบียน → นับในภาพรวม)
4. หัวข้อ 7 เทียบกับ `job-match.ts` ของ Save
5. ทุกขั้น: `npx tsc --noEmit -p .` ต้องผ่าน และเทียบตัวเลขกับไฟล์ต้นทางก่อน commit

## อ้างอิง commit ใน Perkin (`git show <hash>`)

| Commit | เรื่อง |
|---|---|
| `d268122` | แท็บ AIR/OCEAN FREIGHT |
| `2e2fef2` | เลขงานซ้ำ + ส่งออก/สำรองข้อมูล |
| `3e7cf00` | แถว Freight ในหน้าภาพรวม |
| `15ee3c2` | เก็บ Freight ใน Supabase |
| `4a1d53a` | ซ่อนงาน Freight จากทะเบียนชิปเมนท์ |
| `a778da8` | แสดงจำนวนยกเลิกในหน้าภาพรวม |
| `364efc8` | แจ้งเที่ยวรถที่หายไปจากรายงาน Transport |

## Port รอบ 2026-12-15 (Perkin 2129126 → perkin/main)

ต้องทำบน Supabase ของ Save ก่อน deploy:
1. `sql/migrations/2026-12-10_transport_invoice_fields.sql` (Invoice / Join No / Delivery By / Request / Actual Date)
2. `sql/migrations/2026-12-15_transport_erp_status.sql` (สถานะจาก PDF TRUCK)
   (แอปเพิ่มคอลัมน์ให้เองผ่าน ensureTransportColumns ได้ แต่ควรรัน migration ให้ชัด)

สิ่งที่ไม่ port (เฉพาะ Perkin): advances, per-user permissions, login throttle, src/server (repositories/services), tests/api, tests/services
กฎของ Save ที่คงไว้: งานเดือนเก่าไม่ถูก flag isPastOrOld, ไม่บังคับ customer, การจับคู่งานใน lib/job-match.ts, นับ Transport จาก jobs

## Port รอบ 2026-12-22 (Perkin 63a4e5d → 8c1e273)

- Transport: แสดง Pickup / Delivery / Return (สถานที่ วัน เวลา), อ่านเวลาและวันคืนตู้จาก examination_delivery, เดือนตามเลข TS (รองรับ TSI/TSE)
- UI: ขนาดตัวอักษรขั้นต่ำ 11px, คอนทราสต์ข้อความบางส่วน (ปุ่ม/ข้อความสีส้ม #ea580c ของ Save คงเดิม), JobDrawer focus trap, กราฟรายวันใช้คีย์บอร์ดได้

ต้องรันบน Supabase ของ Save ก่อน deploy: `sql/migrations/2026-12-22_transport_stop_times.sql`

ไม่ port: หน้า login, คู่มือ PDF, `.hallmark/`, สี `#c2470a` ของ Perkin (Save คงธีมเดิม), การนับ Transport ในหน้าภาพรวม (Save นับจาก jobs)

## เลขงาน Save (ต่างจาก Perkin)

`[CB]<AE|AI|SE|SI|TE|TI><YYMM><ลำดับ>` — TE/TI = Truck ขาออก/เข้า นับเป็น Transport · กฎอยู่ที่ `src/domain/jobs/job-code.ts` (ตอนพอร์ตจาก Perkin อย่านำ prefix `SH` มาใช้ตรง ๆ)

