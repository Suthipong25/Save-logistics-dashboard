-- เวลารับ/ส่ง และวันเวลาคืนตู้ จากรายงาน examination_delivery
-- เพิ่มอย่างเดียว ไม่แตะข้อมูลเดิม รันซ้ำได้ (แอปเพิ่มคอลัมน์นี้เองตอนใช้งานครั้งแรก — ensureTransportColumns)
ALTER TABLE public.transport_trips
  ADD COLUMN IF NOT EXISTS pickup_time TEXT,
  ADD COLUMN IF NOT EXISTS delivery_time TEXT,
  ADD COLUMN IF NOT EXISTS return_date TEXT,
  ADD COLUMN IF NOT EXISTS return_time TEXT;
