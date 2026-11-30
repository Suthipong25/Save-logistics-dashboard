// แปลงรายงาน "Summary Shipment By Profit" (performance.xls) เป็น data/finance.json
// ใช้: node scripts/import_performance.js "<path ไฟล์ .xls>"
const fs = require("fs");
const path = require("path");
const XLSX = require("xlsx");

const file = process.argv[2];
if (!file) throw new Error('ระบุไฟล์: node scripts/import_performance.js "performance.xls"');

const wb = XLSX.readFile(file);
const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
const header = rows.find((r) => r.includes("Job No"));
if (!header) throw new Error("ไม่พบหัวตาราง Job No");
const col = (name) => {
  const i = header.indexOf(name);
  if (i < 0) throw new Error(`ไม่พบคอลัมน์ ${name}`);
  return i;
};
const [iNo, iJob, iCus, iEtd, iEta, iRev, iCost, iNet] =
  ["#", "Job No", "Customer Name", "ETD", "ETA", "Revenue", "Cost", "Net Profit"].map(col);

// dd/mm/yyyy (อาจมีหลายบรรทัด ใช้บรรทัดแรก) -> yyyy-mm
const toMonth = (v) => {
  const m = String(v).match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}` : null;
};

const out = rows
  .filter((r) => /^\d+$/.test(String(r[iNo])))
  .map((r) => {
    const jobNo = String(r[iJob]).trim();
    // งานขาออกยึด ETD, งานขาเข้ายึด ETA (กติกาเดียวกับ getJobMonth)
    const isExport = /^(CB|SH)?(SE|AE|TE)/i.test(jobNo);
    const [a, b] = isExport ? [r[iEtd], r[iEta]] : [r[iEta], r[iEtd]];
    return {
      jobNo,
      customer: String(r[iCus]).replace(/\s+/g, " ").trim(),
      month: toMonth(a) || toMonth(b),
      revenue: Number(r[iRev]) || 0,
      cost: Number(r[iCost]) || 0,
      profit: Number(r[iNet]) || 0,
    };
  });

// ไฟล์ผิดรูปแบบต้องไม่ทับ finance.json เดิมด้วยข้อมูลว่าง
if (!out.length) throw new Error("ไม่พบแถวข้อมูลงาน ไม่ได้เขียน data/finance.json");

const sum = (k) => out.reduce((a, r) => a + r[k], 0).toFixed(2);
fs.writeFileSync(path.join(__dirname, "..", "data", "finance.json"), JSON.stringify(out));
console.log(`${out.length} jobs | revenue ${sum("revenue")} | cost ${sum("cost")} | profit ${sum("profit")} | no month ${out.filter((r) => !r.month).length}`);
