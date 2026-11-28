import { describe, expect, it } from "vitest";
import { isLocalDateTime, isOrderedInterval, isRevocableAt, toLocalDateTime } from "./local-time";

describe("isLocalDateTime", () => {
  it("принимает местное время вида ГГГГ-ММ-ДДTЧЧ:ММ", () => {
    expect(isLocalDateTime("2026-03-01T09:00")).toBe(true);
    expect(isLocalDateTime("2024-02-29T23:59")).toBe(true);
  });

  it.each([
    ["число", 5],
    ["пустая строка", ""],
    ["null", null],
    ["дата без времени", "2026-03-15"],
    ["время с секундами", "2026-03-15T18:00:00"],
    ["время с поясом", "2026-03-15T18:00Z"],
    ["несуществующая дата", "2026-02-30T09:00"],
    ["29 февраля невисокосного года", "2026-02-29T09:00"],
    ["час 24", "2026-03-01T24:00"],
    ["минута 60", "2026-03-01T09:60"],
    ["месяц 13", "2026-13-01T09:00"],
  ])("отвергает %s", (_, value) => {
    expect(isLocalDateTime(value)).toBe(false);
  });
});

describe("toLocalDateTime", () => {
  it("записывает момент местным временем до минуты и отбрасывает секунды", () => {
    expect(toLocalDateTime(new Date(2026, 2, 10, 12, 34, 56, 789))).toBe("2026-03-10T12:34");
  });

  it("дополняет месяц, день, часы и минуты нулями", () => {
    expect(toLocalDateTime(new Date(2026, 0, 2, 3, 4))).toBe("2026-01-02T03:04");
  });
});

describe("isOrderedInterval", () => {
  it("принимает интервал без границ и с одной границей", () => {
    expect(isOrderedInterval({})).toBe(true);
    expect(isOrderedInterval({ startsAt: "2026-03-01T09:00" })).toBe(true);
    expect(isOrderedInterval({ expiresAt: "2026-03-15T18:00" })).toBe(true);
  });

  it("принимает начало раньше окончания", () => {
    expect(isOrderedInterval({ startsAt: "2026-03-01T09:00", expiresAt: "2026-03-01T09:01" })).toBe(
      true,
    );
  });

  it("отвергает начало, равное окончанию или позже него", () => {
    expect(isOrderedInterval({ startsAt: "2026-03-01T09:00", expiresAt: "2026-03-01T09:00" })).toBe(
      false,
    );
    expect(isOrderedInterval({ startsAt: "2026-03-15T18:00", expiresAt: "2026-03-01T09:00" })).toBe(
      false,
    );
  });
});

describe("isRevocableAt", () => {
  it("принимает любой момент у разрешения без окончания", () => {
    expect(isRevocableAt({}, "2099-12-31T23:59")).toBe(true);
    expect(isRevocableAt({ startsAt: "2026-03-01T09:00" }, "2026-02-20T09:00")).toBe(true);
  });

  it("принимает момент раньше окончания", () => {
    expect(isRevocableAt({ expiresAt: "2026-03-15T18:00" }, "2026-03-15T17:59")).toBe(true);
  });

  it("отвергает момент, равный окончанию или позже него", () => {
    expect(isRevocableAt({ expiresAt: "2026-03-15T18:00" }, "2026-03-15T18:00")).toBe(false);
    expect(isRevocableAt({ expiresAt: "2026-03-15T18:00" }, "2026-03-20T12:00")).toBe(false);
  });
});
