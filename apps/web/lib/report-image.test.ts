import { describe, expect, it } from "vitest";
import { pageCuts, reportFileName } from "./report-image";

describe("report pages (R11, FR-012)", () => {
  it("keeps a short report on one page", () => {
    expect(pageCuts(900, [0, 300, 850], 1000)).toEqual([[0, 900]]);
  });
  it("ends a page between blocks, and covers the whole report without gaps", () => {
    const pages = pageCuts(2500, [0, 400, 900, 1300, 1850, 2400], 1000);
    expect(pages).toEqual([[0, 900], [900, 1850], [1850, 2500]]);
  });
  it("cuts inside a block only when the block is taller than a page or would leave it nearly empty", () => {
    expect(pageCuts(2200, [0, 100], 1000)).toEqual([[0, 1000], [1000, 2000], [2000, 2200]]);
  });
  it("names files safely", () => {
    expect(reportFileName("Where the money went: 2026/27?", "pdf")).toBe("Where-the-money-went-2026-27.pdf");
    expect(reportFileName("???", "png")).toBe("report.png");
  });
});
