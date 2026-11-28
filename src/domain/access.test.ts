import { describe, expect, it } from "vitest";
import { calculateAccess } from "./access";
import type { Config } from "./model";

const config: Config = {
  users: [
    { id: "anna", name: "Анна Белова", groupIds: ["accounting", "support"] },
    { id: "boris", name: "Борис Каримов", groupIds: ["support"] },
    { id: "vera", name: "Вера Лисицына", groupIds: [] },
  ],
  groups: [
    { id: "accounting", name: "Бухгалтерия" },
    { id: "support", name: "Поддержка" },
  ],
  services: [
    { id: "ledger", name: "Учёт" },
    { id: "mail", name: "Почта" },
  ],
  permissions: [
    { id: "p1", subject: { type: "user", id: "boris" }, serviceId: "ledger" },
    { id: "p2", subject: { type: "group", id: "accounting" }, serviceId: "ledger" },
    { id: "p3", subject: { type: "group", id: "support" }, serviceId: "mail" },
    { id: "p4", subject: { type: "user", id: "anna" }, serviceId: "mail" },
  ],
};

const at = new Date("2026-10-06T12:00:00Z");

describe("calculateAccess", () => {
  it("даёт доступ по прямому разрешению", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "ledger", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([{ kind: "direct", permissionId: "p1" }]);
  });

  it("даёт доступ по разрешению группы", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "mail", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([{ kind: "group", permissionId: "p3", groupId: "support" }]);
  });

  it("называет прямой и групповой источники вместе", () => {
    const result = calculateAccess(config, { userId: "anna", serviceId: "mail", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([
      { kind: "direct", permissionId: "p4" },
      { kind: "group", permissionId: "p3", groupId: "support" },
    ]);
  });

  it("называет источники нескольких групп", () => {
    const result = calculateAccess(config, { userId: "anna", serviceId: "ledger", at });

    expect(result.sources).toEqual([{ kind: "group", permissionId: "p2", groupId: "accounting" }]);
  });

  it("не даёт доступ без разрешений", () => {
    const result = calculateAccess(config, { userId: "vera", serviceId: "ledger", at });

    expect(result).toEqual({ granted: false, sources: [] });
  });

  it("не берёт разрешения чужих групп и других сервисов", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "unknown", at });

    expect(result.granted).toBe(false);
  });

  it("для постоянных разрешений даёт тот же ответ в любой момент расчёта", () => {
    const early = calculateAccess(config, {
      userId: "boris",
      serviceId: "ledger",
      at: new Date("2020-01-01T00:00:00Z"),
    });
    const late = calculateAccess(config, {
      userId: "boris",
      serviceId: "ledger",
      at: new Date("2040-01-01T00:00:00Z"),
    });

    expect(config.permissions.every((p) => !p.startsAt && !p.expiresAt)).toBe(true);
    expect(early).toEqual(late);
  });
});

describe("calculateAccess с интервалом действия", () => {
  const base: Config = { ...config, permissions: [] };
  const withPermissions = (...permissions: Config["permissions"]): Config => ({
    ...base,
    permissions,
  });
  const temporary = {
    id: "t1",
    subject: { type: "user", id: "vera" },
    serviceId: "ledger",
    startsAt: "2026-03-01T09:00",
    expiresAt: "2026-03-15T18:00",
  } as const;
  const veraLedger = (target: Config, at: Date) =>
    calculateAccess(target, { userId: "vera", serviceId: "ledger", at });

  it("даёт доступ внутри интервала", () => {
    expect(veraLedger(withPermissions(temporary), new Date(2026, 2, 10, 12, 0))).toEqual({
      granted: true,
      sources: [{ kind: "direct", permissionId: "t1" }],
    });
  });

  it("не даёт доступ до начала интервала", () => {
    expect(veraLedger(withPermissions(temporary), new Date(2026, 2, 1, 8, 59))).toEqual({
      granted: false,
      sources: [],
    });
  });

  it("включает начало интервала", () => {
    expect(veraLedger(withPermissions(temporary), new Date(2026, 2, 1, 9, 0))).toEqual({
      granted: true,
      sources: [{ kind: "direct", permissionId: "t1" }],
    });
  });

  it("не включает окончание интервала", () => {
    expect(veraLedger(withPermissions(temporary), new Date(2026, 2, 15, 18, 0))).toEqual({
      granted: false,
      sources: [],
    });
  });

  it("не даёт доступ после окончания интервала", () => {
    expect(veraLedger(withPermissions(temporary), new Date(2026, 3, 1, 0, 0))).toEqual({
      granted: false,
      sources: [],
    });
  });

  it("с одним началом действует с этого момента без окончания", () => {
    const onlyStart = withPermissions({
      id: "t1",
      subject: { type: "user", id: "vera" },
      serviceId: "ledger",
      startsAt: "2026-03-01T09:00",
    });

    expect(veraLedger(onlyStart, new Date(2026, 1, 28, 23, 59)).granted).toBe(false);
    expect(veraLedger(onlyStart, new Date(2040, 0, 1, 0, 0)).granted).toBe(true);
  });

  it("с одним окончанием действует на любой момент строго раньше него", () => {
    const onlyEnd = withPermissions({
      id: "t1",
      subject: { type: "user", id: "vera" },
      serviceId: "ledger",
      expiresAt: "2026-03-15T18:00",
    });

    expect(veraLedger(onlyEnd, new Date(2020, 0, 1, 0, 0)).granted).toBe(true);
    expect(veraLedger(onlyEnd, new Date(2026, 2, 15, 18, 0)).granted).toBe(false);
  });

  it("даёт участнику группы доступ по временному разрешению группы только внутри интервала", () => {
    const groupTemporary = withPermissions({
      id: "t2",
      subject: { type: "group", id: "support" },
      serviceId: "ledger",
      startsAt: "2026-03-01T09:00",
      expiresAt: "2026-03-15T18:00",
    });
    const borisAt = (at: Date) =>
      calculateAccess(groupTemporary, { userId: "boris", serviceId: "ledger", at });

    expect(borisAt(new Date(2026, 2, 10, 12, 0)).sources).toEqual([
      { kind: "group", permissionId: "t2", groupId: "support" },
    ]);
    expect(borisAt(new Date(2026, 2, 20, 12, 0))).toEqual({ granted: false, sources: [] });
  });

  it("оставляет постоянный источник после окончания временного", () => {
    const both = withPermissions(
      { id: "p1", subject: { type: "user", id: "boris" }, serviceId: "ledger" },
      { ...temporary, subject: { type: "user", id: "boris" } },
    );
    const borisAt = (at: Date) =>
      calculateAccess(both, { userId: "boris", serviceId: "ledger", at });

    expect(borisAt(new Date(2026, 2, 10, 12, 0)).sources).toEqual([
      { kind: "direct", permissionId: "p1" },
      { kind: "direct", permissionId: "t1" },
    ]);
    expect(borisAt(new Date(2026, 2, 20, 12, 0))).toEqual({
      granted: true,
      sources: [{ kind: "direct", permissionId: "p1" }],
    });
  });
});

describe("calculateAccess с досрочным отзывом", () => {
  const base: Config = { ...config, permissions: [] };
  const withPermissions = (...permissions: Config["permissions"]): Config => ({
    ...base,
    permissions,
  });
  const revoked = {
    id: "t1",
    subject: { type: "user", id: "vera" },
    serviceId: "ledger",
    startsAt: "2026-03-01T09:00",
    expiresAt: "2026-03-15T18:00",
    revokedAt: "2026-03-05T12:00",
  } as const;
  const veraLedger = (target: Config, at: Date) =>
    calculateAccess(target, { userId: "vera", serviceId: "ledger", at });

  it("даёт доступ до момента отзыва внутри интервала", () => {
    expect(veraLedger(withPermissions(revoked), new Date(2026, 2, 5, 11, 59))).toEqual({
      granted: true,
      sources: [{ kind: "direct", permissionId: "t1" }],
    });
  });

  it("не даёт доступ ровно в минуту отзыва", () => {
    expect(veraLedger(withPermissions(revoked), new Date(2026, 2, 5, 12, 0))).toEqual({
      granted: false,
      sources: [],
    });
  });

  it("не даёт доступ после отзыва, пока интервал ещё не закончился", () => {
    expect(veraLedger(withPermissions(revoked), new Date(2026, 2, 10, 12, 0))).toEqual({
      granted: false,
      sources: [],
    });
  });

  it("с отзывом раньше начала срока не действует ни в один момент", () => {
    const beforeStart = withPermissions({ ...revoked, revokedAt: "2026-02-20T09:00" });

    expect(veraLedger(beforeStart, new Date(2026, 1, 25, 12, 0)).granted).toBe(false);
    expect(veraLedger(beforeStart, new Date(2026, 2, 10, 12, 0)).granted).toBe(false);
  });

  it("после отзыва прямого разрешения оставляет источник группы", () => {
    const target = withPermissions(
      { ...revoked, subject: { type: "user", id: "anna" } },
      { id: "p2", subject: { type: "group", id: "accounting" }, serviceId: "ledger" },
    );

    expect(
      calculateAccess(target, {
        userId: "anna",
        serviceId: "ledger",
        at: new Date(2026, 2, 10, 12, 0),
      }),
    ).toEqual({
      granted: true,
      sources: [{ kind: "group", permissionId: "p2", groupId: "accounting" }],
    });
  });

  it("после отзыва одного из двух прямых временных оставляет второе, пока идёт его срок", () => {
    const target = withPermissions(revoked, {
      id: "t2",
      subject: { type: "user", id: "vera" },
      serviceId: "ledger",
      startsAt: "2026-03-01T09:00",
      expiresAt: "2026-03-20T18:00",
    });

    expect(veraLedger(target, new Date(2026, 2, 10, 12, 0))).toEqual({
      granted: true,
      sources: [{ kind: "direct", permissionId: "t2" }],
    });
    expect(veraLedger(target, new Date(2026, 2, 20, 18, 0)).granted).toBe(false);
  });

  it("отзыв разрешения группы действует на её участника", () => {
    const target = withPermissions({ ...revoked, subject: { type: "group", id: "support" } });
    const borisAt = (at: Date) =>
      calculateAccess(target, { userId: "boris", serviceId: "ledger", at });

    expect(borisAt(new Date(2026, 2, 4, 12, 0)).sources).toEqual([
      { kind: "group", permissionId: "t1", groupId: "support" },
    ]);
    expect(borisAt(new Date(2026, 2, 6, 12, 0)).granted).toBe(false);
  });
});
