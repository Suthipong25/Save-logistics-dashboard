import { describe, expect, it } from "vitest";
import { tripMonth } from "@/domain/transport/trip-status";
import { makeTrip } from "../helpers";

describe("tripMonth", () => {
  it("uses the TS number, not a mistyped delivery year", () => {
    expect(tripMonth(makeTrip({ tripNo: "TSI25120066", deliveryActualDate: "2026-12-09" }))).toBe("2025-12");
    expect(tripMonth(makeTrip({ tripNo: "TS26120001", deliverDate: "2027-01-02" }))).toBe("2026-12");
  });
});

