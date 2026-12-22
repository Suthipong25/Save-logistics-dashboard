import { expect, it } from "vitest";
import { isShipmentJob } from "@/domain/jobs/completion";
import { makeJob } from "../helpers";

it("counts TI/TE truck jobs but not trip-copy Transport rows", () => {
  const job = (jobNo: string) => makeJob({ jobNo, service: "Transport" });
  expect(isShipmentJob(job("CBTI26120001"))).toBe(true);
  expect(isShipmentJob(job("CBTE26120001"))).toBe(true);
  expect(isShipmentJob(job("TS26120001"))).toBe(false);
});
