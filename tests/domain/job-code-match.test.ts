import { describe, expect, it } from "vitest";
import { buildJobIndex, resolveByKeys } from "@/domain/jobs/job-match";
import { buildJobMatchIndex, matchShipmentJob } from "@/lib/job-match";
import { correctStoredJob } from "@/domain/jobs/job-code";
import { makeJob } from "../helpers";

const freight = makeJob({ id: "f", jobNo: "SI26100007", service: "SEA Import", bl: "BL123456" });
const truckIn = makeJob({ id: "ti", jobNo: "CBTI26120001", service: "Transport", joinNo: "CBSI26120001" });
const truckOut = makeJob({ id: "te", jobNo: "CBTE26120001", service: "Transport" });
const master = makeJob({ id: "m", jobNo: "CBSI26120001", service: "SEA Import" });
const jobs = [freight, truckIn, truckOut, master];

describe("matching CB jobs", () => {
  it("does not merge a CB job into a Freight row by Join or B/L", () => {
    const q = { jobNo: "CBSI26100999", joinNo: "SI26100007", bl: "BL123456" };
    expect(matchShipmentJob(buildJobMatchIndex(jobs), q).status).toBe("none");
    expect(resolveByKeys(buildJobIndex(jobs), q.jobNo, q.joinNo).job).toBeUndefined();
  });

  it.each([
    [truckIn, "CBSI26120001"],
    [truckOut, undefined],
  ])("matches a truck job to its own row", (truck, joinNo) => {
    const res = matchShipmentJob(buildJobMatchIndex(jobs), { jobNo: truck.jobNo, joinNo });
    expect(res).toMatchObject({ status: "matched", job: { id: truck.id } });
    expect(resolveByKeys(buildJobIndex(jobs), truck.jobNo, joinNo).job?.id).toBe(truck.id);
  });
});

describe("correctStoredJob", () => {
  const stored = { jobNo: "CBSE26040001", service: "SEA Import", month: "2026-05", etd: "2026-04-20", eta: "2026-05-25" };
  it("fixes service and export month", () => {
    expect(correctStoredJob(stored)).toMatchObject({ service: "SEA Export", month: "2026-04", jobDate: "2026-04-20" });
  });
  it("keeps the month when the dates look mistyped, and leaves non-CB rows alone", () => {
    expect(correctStoredJob({ ...stored, etd: "2025-04-20" }).month).toBe("2026-05");
    const other = { ...stored, jobNo: "SE26040001" };
    expect(correctStoredJob(other)).toBe(other);
  });
});
