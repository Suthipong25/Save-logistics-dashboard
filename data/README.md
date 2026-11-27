# Data Directory (Application State, Master Workbooks & Cache)

โฟลเดอร์นี้รวบรวมไฟล์ข้อมูลหลักที่ระบบแดชบอร์ดของ **บริษัท เซฟ โลจิสติคส์ (ประเทศไทย) จำกัด (SAVE LOGISTICS (THAILAND) CO., LTD.)** ใช้งาน ทั้งไฟล์ Master Excel, In-memory JSON Cache และ SQLite Database

---

## รายการไฟล์ในโฟลเดอร์

| ไฟล์ | คำอธิบาย |
| :--- | :--- |
| **`jobs.json`** | ข้อมูลชิปเมนท์หลักทั้งหมด ใช้เป็น In-memory Cache ความเร็วสูงและเป็น Offline Fallback |
| **`transport.json`** | ข้อมูลเที่ยวรถขนส่งสินค้า (Inland Transport) พร้อมรายละเอียดคนขับ ทะเบียน ประเภทรถ และสถานะส่งมอบ |
| **`quality.json`** | รายงานวิเคราะห์คุณภาพข้อมูล สรุปจำนวนงานตาม Service, Status, Missing Fields, Duplicate Checks |
| **`quality_alerts.json`** | รายการแจ้งเตือนความผิดปกติของข้อมูล |
| **`save_logistics.db`** | ฐานข้อมูล SQLite ในเครื่อง สำหรับจัดเก็บข้อมูล Audit Trail และประวัติการแก้ไขในระดับ Local |
