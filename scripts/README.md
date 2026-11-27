# Scripts Directory (ETL, Data Pipelines & Maintenance)

โฟลเดอร์นี้รวบรวม Python Script สำหรับการประมวลผลข้อมูล (ETL), การแปลงไฟล์ Excel, การซิงค์ฐานข้อมูล และการบำรุงรักษาข้อมูลของ **SAVE LOGISTICS (THAILAND) CO., LTD.**

---

## รายการสคริปต์สำคัญ (Core Pipelines)

| สคริปต์ | หน้าที่การทำงาน | การเรียกใช้ |
| :--- | :--- | :--- |
| **`standardize_pipeline.py`** | **[สคริปต์หลัก]** ประมวลผลไฟล์ Master Excel เพื่อสร้างไฟล์ `jobs.json` และ `transport.json` ที่สมบูรณ์ พร้อมคำนวณ KPIs | `python scripts/standardize_pipeline.py` |
| **`sqlite_db.py`** | อัปเดตและซิงค์ข้อมูลลงฐานข้อมูล SQLite ในเครื่อง (`data/save_logistics.db`) พร้อมบันทึก Audit History | `python scripts/sqlite_db.py` |
| **`migrate_to_postgres.py`** | แปลงข้อมูลจาก SQLite/JSON ไปเป็น PostgreSQL SQL (`sql/postgres_migration.sql`) | `python scripts/migrate_to_postgres.py` |
| **`sync_from_postgres.py`** | ดึงข้อมูลชิปเมนท์และเที่ยวรถล่าสุดจาก PostgreSQL กลับมาอัปเดตไฟล์ `data/jobs.json` และ `data/transport.json` | `python scripts/sync_from_postgres.py` |
| **`parse_uploaded_excel.py`** | สคริปต์ที่ Next.js API (`/api/uploads`) เรียกใช้เพื่อแกะโครงสร้างไฟล์ Excel ที่ผู้ใช้อัปโหลดสำหรับทำ Staging Preview | เรียกใช้อัตโนมัติผ่าน Web API |
| **`update_job_postgres.py`** | อัปเดตข้อมูลงานเดี่ยวลงตาราง `public.jobs` ใน PostgreSQL พร้อมบันทึกประวัติการแก้ไข | `python scripts/update_job_postgres.py <JobNo> '<JSON>'` |
| **`update_job_sqlite.py`** | อัปเดตข้อมูลงานเดี่ยวลงตาราง SQLite พร้อมบันทึกประวัติ | `python scripts/update_job_sqlite.py <JobNo> '<JSON>'` |
