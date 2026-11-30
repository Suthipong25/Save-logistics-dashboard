"use client";

/** พรีวิวรายงาน Summary Shipment By Profit ก่อนบันทึก */

import React from "react";
import { FinanceRecord } from "@/types/dashboard";
import { fmtNum } from "@/lib/dashboard-helpers";
import { Wallet } from "lucide-react";

export interface FinancePreview {
  records: FinanceRecord[];
  summary: {
    total: number;
    added: number;
    changed: number;
    unchanged: number;
    revenue: number;
    cost: number;
    profit: number;
  };
}

interface Props {
  preview: FinancePreview;
  saving: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const baht = (n: number) => `${n < 0 ? "-" : ""}฿${fmtNum(Math.round(Math.abs(n)))}`;

export default function FinanceImportCard({ preview, saving, onConfirm, onCancel }: Props) {
  const s = preview.summary;
  const nothingNew = s.added + s.changed === 0;
  return (
    <section className="bg-white rounded-xl border border-[#e7e5e4] p-5">
      <h3 className="text-[15px] font-bold text-[#1c1917] flex items-center gap-2">
        <Wallet className="w-4 h-4 text-[#ea580c]" /> รายรับ-ต้นทุน (Summary Shipment By Profit)
      </h3>
      <p className="mt-2 text-sm text-[#44403c] num">
        อ่านได้ {fmtNum(s.total)} งาน · ใหม่ {fmtNum(s.added)} · เปลี่ยนแปลง {fmtNum(s.changed)} · เหมือนเดิม{" "}
        {fmtNum(s.unchanged)}
      </p>
      <dl className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          ["Revenue (ในไฟล์)", s.revenue],
          ["Cost (ในไฟล์)", s.cost],
          ["Net Profit (ในไฟล์)", s.profit],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-[#e7e5e4] p-3">
            <dt className="text-xs text-[#57534e]">{label}</dt>
            <dd className="text-lg font-extrabold text-[#1c1917] num">{baht(value as number)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-[#57534e]">
        {nothingNew
          ? "ข้อมูลตรงกับในระบบทั้งหมด ไม่มีอะไรต้องบันทึก"
          : "บันทึกแบบรวมตามเลขงาน: งานในไฟล์จะทับของเดิม งานที่ไม่อยู่ในไฟล์ยังคงไว้"}
      </p>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onConfirm}
          disabled={saving || nothingNew}
          className="h-9 px-4 rounded-lg bg-[#ea580c] text-white text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-default"
        >
          {saving ? "กำลังบันทึก..." : "บันทึกข้อมูลการเงิน"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="h-9 px-4 rounded-lg border border-[#d6d3d1] text-xs font-semibold text-[#44403c] cursor-pointer"
        >
          ปิด
        </button>
      </div>
    </section>
  );
}
