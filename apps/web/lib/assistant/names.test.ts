import { describe, expect, it } from "vitest";
import { matchName } from "./names";

const id = (n: number) => `0b0e7a3c-0000-4000-8000-00000000000${n}`;
const list = [
  { id: id(1), name: "Food › Groceries" },
  { id: id(2), name: "Food › Eating out" },
  { id: id(3), name: "Travel › Eating out" },
  { id: id(4), name: "Home" },
  { id: id(5), name: "Home loan" },
];
const match = (text: string, strict = false) => matchName(list, text, "category", strict).id;

describe("names an assistant sends (R11, FR-016)", () => {
  it("takes an id, a full name or a category's own name, in any letter case", () => {
    expect(match(id(3))).toBe(id(3));
    expect(match("food › groceries")).toBe(id(1));
    expect(match("GROCERIES", true)).toBe(id(1));
  });
  it("prefers the exact name to names that contain it", () => {
    expect(match("home", true)).toBe(id(4));
  });
  it("never picks one of several: it lists them", () => {
    expect(() => match("eating out")).toThrow(/Food › Eating out.*Travel › Eating out/);
  });
  it("accepts a single near name for looking up, but not for recording", () => {
    expect(match("grocer")).toBe(id(1));
    expect(() => match("grocer", true)).toThrow(/is not the exact name/);
  });
  it("says when nothing fits", () => {
    expect(() => match("Pets")).toThrow(/No category is called "Pets"/);
    expect(() => match(id(9))).toThrow(/No category has the id/);
    expect(() => match("  ")).toThrow(/No category/);
  });
});
