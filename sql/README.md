# SQL Directory (Database Schemas & Migrations)

โฟลเดอร์นี้รวบรวมไฟล์สคริปต์ SQL ทั้งหมดสำหรับสร้างตารางและรัน Migration ของฐานข้อมูล **PostgreSQL** และ **SQLite** สำหรับ **SAVE LOGISTICS (THAILAND) CO., LTD.**

---

## รายการไฟล์ SQL

| ไฟล์ | วัตถุประสงค์ | ฐานข้อมูลเป้าหมาย |
| :--- | :--- | :--- |
| **`postgres_migration.sql`** | **[สคริปต์หลัก]** สร้างตาราง `public.jobs`, `public.transport_trips`, `public.job_history`, `public.snapshots` พร้อม Index | PostgreSQL |
| **`schema_sqlite.sql`** | DDL สร้าง Schema ฐานข้อมูลภายในเครื่องของ SQLite (`data/save_logistics.db`) | SQLite 3 |
| **`002_seed_data.sql`** | ข้อมูลตั้งต้นสำหรับทดสอบระบบ (Seed records) | PostgreSQL |
| **`update_status_only.sql`** | ชุดคำสั่ง SQL อัปเดตเฉพาะคอลัมน์สถานะและ Detail | PostgreSQL |
