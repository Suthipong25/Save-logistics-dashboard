import * as XLSX from "xlsx";
import { expect, it } from "vitest";
import { parseUploadedExcelBuffer } from "@/lib/excel-parser";

it("reads stop times and return date from examination_delivery", () => {
  const row = (ts: string, ret: string) =>
    ["1", "02/01/26", "SE26010001", ts, "C", "CY", "20'", "Export", "", "A", "08/01/2026", "07:00", "B", "09/01/2026", "14:00", "D", ret, "00:00"];
  const ws = XLSX.utils.aoa_to_sheet([["EXAMINATION AND DELIVERY"], ["No.", "Booking Date", "Join no.", "Job no.", "Customer", "Stuffing", "Volume"], [], row("TS26010001", "10/01/2026"), row("TS26010002", "-")]);
  const buf = XLSX.write({ SheetNames: ["S"], Sheets: { S: ws } }, { type: "buffer", bookType: "xlsx" });
  const [a, b] = parseUploadedExcelBuffer(buf, "x.xlsx", []).transportTrips as any[];
  expect(a).toMatchObject({ pickupTime: "07:00", deliveryRequestDate: "2026-01-09", deliveryTime: "14:00", returnDate: "2026-01-10", returnTime: "00:00" });
  expect(b).toMatchObject({ returnDate: null, returnTime: "" });
});
