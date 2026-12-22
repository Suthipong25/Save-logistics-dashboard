import { describe, expect, it } from "vitest";
import { buildNewJob } from "@/domain/jobs/job-merge";
import { isExportNo, serviceFromJobNo } from "@/domain/jobs/job-code";

describe("Save job codes (CB + AE/AI/SE/SI/TE/TI)", () => {
  it.each([
    ["CBSI26120014", "SEA Import"],
    ["CBSE26120014", "SEA Export"],
    ["CBAI26120014", "AIR Import"],
    ["CBAE26120014", "AIR Export"],
    ["CBTI26120014", "Transport"],
    ["CBTE26120014", "Transport"],
    ["AE26120001", "AIR Export"],
    ["SHAI26010001", "AIR Import"],
    ["TS26070003", "Transport"],
  ])("%s → %s", (no, service) => {
    expect(serviceFromJobNo(no)).toBe(service);
    expect(buildNewJob({ jobNo: no }, 0).service).toBe(service);
  });

  it("uses ETD for export jobs", () => {
    expect(isExportNo("CBTE26120014")).toBe(true);
    expect(isExportNo("CBTI26120014")).toBe(false);
    expect(buildNewJob({ jobNo: "CBAE26010001", etd: "2026-01-05", eta: "2026-02-09" }, 0).jobDate).toBe("2026-01-05");
  });
});
