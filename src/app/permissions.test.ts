import { describe, expect, it } from "vitest";
import { calculateAccess } from "../domain/access";
import { addPermission, keepRevocations, removePermission, revokePermission } from "./permissions";
import { seedConfig } from "./seed";

const accessOf = (config: typeof seedConfig, userId: string, serviceId: string) =>
  calculateAccess(config, { userId, serviceId, at: new Date("2026-01-01T00:00:00Z") });

describe("добавление разрешения", () => {
  it("добавляет постоянное разрешение пользователю и не трогает остальные", () => {
    const next = addPermission(seedConfig, { type: "user", id: "vera" }, "ledger");

    expect(next.permissions).toHaveLength(seedConfig.permissions.length + 1);
    expect(next.permissions.slice(0, seedConfig.permissions.length)).toEqual(
      seedConfig.permissions,
    );
    expect(accessOf(next, "vera", "ledger").granted).toBe(true);
  });

  it("добавляет разрешение группе, и доступ получают её участники", () => {
    const next = addPermission(seedConfig, { type: "group", id: "support" }, "ledger");

    expect(accessOf(next, "boris", "ledger").granted).toBe(true);
    expect(accessOf(next, "vera", "ledger").granted).toBe(false);
  });

  it("не создаёт дубль уже выданного разрешения", () => {
    const next = addPermission(seedConfig, { type: "user", id: "anna" }, "ledger");

    expect(next).toEqual(seedConfig);
  });

  it("не мутирует исходную конфигурацию и выдаёт уникальные идентификаторы", () => {
    const before = structuredClone(seedConfig);
    const first = addPermission(seedConfig, { type: "user", id: "vera" }, "ledger");
    const second = addPermission(first, { type: "user", id: "vera" }, "mail");

    expect(seedConfig).toEqual(before);
    const ids = second.permissions.map((permission) => permission.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("выдача разрешения с интервалом", () => {
  const vera = { type: "user", id: "vera" } as const;
  const march = { startsAt: "2026-03-01T09:00", expiresAt: "2026-03-15T18:00" };

  it("выдаёт временное разрешение рядом с постоянным на тот же сервис", () => {
    const next = addPermission(seedConfig, { type: "user", id: "anna" }, "ledger", march);

    expect(next.permissions).toHaveLength(seedConfig.permissions.length + 1);
    expect(next.permissions.at(-1)).toEqual({
      id: "p6",
      subject: { type: "user", id: "anna" },
      serviceId: "ledger",
      ...march,
    });
  });

  it("не создаёт дубль разрешения с тем же интервалом", () => {
    const once = addPermission(seedConfig, vera, "ledger", march);

    expect(addPermission(once, vera, "ledger", { ...march })).toBe(once);
  });

  it("выдаёт как новое разрешение с другим интервалом", () => {
    const once = addPermission(seedConfig, vera, "ledger", march);
    const twice = addPermission(once, vera, "ledger", { ...march, expiresAt: "2026-03-20T18:00" });

    expect(twice.permissions).toHaveLength(seedConfig.permissions.length + 2);
  });

  it("не путает разрешение с одной границей с постоянным", () => {
    const permanent = addPermission(seedConfig, vera, "ledger", {});
    const onlyEnd = addPermission(permanent, vera, "ledger", { expiresAt: "2026-03-15T18:00" });

    expect(onlyEnd.permissions).toHaveLength(seedConfig.permissions.length + 2);
    expect(onlyEnd.permissions.at(-1)).not.toHaveProperty("startsAt");
    expect(onlyEnd.permissions.at(-1)?.expiresAt).toBe("2026-03-15T18:00");
  });

  it("с пустым интервалом выдаёт постоянное разрешение без ключей границ", () => {
    const next = addPermission(seedConfig, vera, "ledger", {});

    expect(next.permissions.at(-1)).toEqual({ id: "p6", subject: vera, serviceId: "ledger" });
  });

  it("оставляет прежние записи равными прежним", () => {
    const next = addPermission(seedConfig, vera, "ledger", march);

    expect(next.permissions.slice(0, 5)).toEqual(seedConfig.permissions);
    expect(next.users).toBe(seedConfig.users);
    expect(next.groups).toBe(seedConfig.groups);
    expect(next.services).toBe(seedConfig.services);
  });
});

describe("отзыв разрешения", () => {
  it("убирает только выбранное разрешение", () => {
    const next = removePermission(seedConfig, "p1");

    expect(next.permissions.map((permission) => permission.id)).toEqual(["p2", "p3", "p4", "p5"]);
  });

  it("сохраняет независимый источник доступа того же сотрудника", () => {
    const next = removePermission(seedConfig, "p1");
    const result = accessOf(next, "anna", "ledger");

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([{ kind: "group", permissionId: "p2", groupId: "accounting" }]);
  });

  it("закрывает доступ, когда источник был единственным", () => {
    const next = removePermission(seedConfig, "p3");

    expect(accessOf(next, "boris", "repository").granted).toBe(false);
  });

  it("не меняет конфигурацию при неизвестном идентификаторе", () => {
    expect(removePermission(seedConfig, "missing")).toEqual(seedConfig);
  });
});

describe("досрочный отзыв разрешения", () => {
  const vera = { type: "user", id: "vera" } as const;
  const march = { startsAt: "2026-03-01T09:00", expiresAt: "2026-03-15T18:00" };
  const withTemporary = addPermission(seedConfig, vera, "ledger", march);

  it("записывает момент отзыва только в отзываемое разрешение", () => {
    const next = revokePermission(withTemporary, "p6", "2026-03-05T12:00");

    expect(next.permissions).toHaveLength(6);
    expect(next.permissions.slice(0, 5)).toEqual(seedConfig.permissions);
    expect(next.permissions[5]).toEqual({
      id: "p6",
      subject: vera,
      serviceId: "ledger",
      ...march,
      revokedAt: "2026-03-05T12:00",
    });
    expect(next.users).toBe(withTemporary.users);
    expect(next.groups).toBe(withTemporary.groups);
    expect(next.services).toBe(withTemporary.services);
    expect(withTemporary.permissions[5]).not.toHaveProperty("revokedAt");
  });

  it("не меняет конфигурацию для постоянного, уже отозванного и несуществующего разрешения", () => {
    const revoked = revokePermission(withTemporary, "p6", "2026-03-05T12:00");

    expect(revokePermission(withTemporary, "p1", "2026-03-05T12:00")).toBe(withTemporary);
    expect(revokePermission(revoked, "p6", "2026-03-06T12:00")).toBe(revoked);
    expect(revokePermission(withTemporary, "missing", "2026-03-05T12:00")).toBe(withTemporary);
  });

  it("не считает отозванное разрешение дубликатом при повторной выдаче", () => {
    const revoked = revokePermission(withTemporary, "p6", "2026-03-05T12:00");
    const next = addPermission(revoked, vera, "ledger", march);

    expect(next.permissions).toHaveLength(7);
    expect(next.permissions[5]).toEqual(revoked.permissions[5]);
    expect(next.permissions[6]).toEqual({ id: "p7", subject: vera, serviceId: "ledger", ...march });
  });
});

describe("сохранение отзывов при импорте", () => {
  const vera = { type: "user", id: "vera" } as const;
  const march = { startsAt: "2026-03-01T09:00", expiresAt: "2026-03-15T18:00" };
  const beforeRevoke = addPermission(seedConfig, vera, "ledger", march);
  const current = revokePermission(beforeRevoke, "p6", "2026-03-08T12:00");

  it("не переносит отзыв на другое разрешение", () => {
    const original = beforeRevoke.permissions[5];
    const { startsAt, expiresAt } = march;
    const others: typeof seedConfig.permissions = [
      { ...original, subject: { type: "user", id: "boris" } },
      { ...original, subject: { type: "group", id: "vera" } },
      { ...original, serviceId: "mail" },
      { ...original, startsAt: "2026-03-02T09:00" },
      { ...original, expiresAt: "2026-03-07T18:00" },
      { id: "p6", subject: vera, serviceId: "ledger", startsAt },
      { id: "p6", subject: vera, serviceId: "ledger", expiresAt },
      { id: "p6", subject: vera, serviceId: "ledger" },
      { ...original, id: "p7" },
    ];

    for (const other of others) {
      const imported = { ...seedConfig, permissions: [other] };
      expect(keepRevocations(current, imported).config).toEqual(imported);
    }
  });

  it("сохраняет текущий момент отзыва, даже если в файле другой, и не меняет остальное", () => {
    const { permissions } = beforeRevoke;
    for (const revokedAt of ["2026-03-05T12:00", "2026-03-12T12:00"]) {
      const imported = { ...beforeRevoke, permissions: [{ ...permissions[5], revokedAt }] };
      const next = keepRevocations(current, imported).config;

      expect(next.permissions).toEqual([{ ...permissions[5], revokedAt: "2026-03-08T12:00" }]);
    }
    const next = keepRevocations(current, beforeRevoke).config;
    expect(next.permissions.slice(0, 5)).toEqual(seedConfig.permissions);
  });

  it("берёт отзыв из файла, если в текущей конфигурации запись не отозвана", () => {
    expect(keepRevocations(beforeRevoke, current).config).toEqual(current);
  });

  it("считает только отзывы, которых в файле нет или у которых другой момент", () => {
    const term = { subject: vera, serviceId: "ledger", ...march };
    const revokedAt = "2026-03-08T12:00";
    const revoked = ["t1", "t2", "t3"].map((id) => ({ id, ...term, revokedAt }));
    const imported = [
      { id: "t1", ...term },
      { id: "t2", ...term, revokedAt: "2026-03-05T12:00" },
      { id: "t3", ...term, revokedAt },
    ];

    expect(
      keepRevocations(
        { ...seedConfig, permissions: revoked },
        { ...seedConfig, permissions: imported },
      ),
    ).toEqual({
      config: { ...seedConfig, permissions: revoked },
      kept: [
        { permission: { id: "t1", ...term, revokedAt } },
        { permission: { id: "t2", ...term, revokedAt }, fileRevokedAt: "2026-03-05T12:00" },
      ],
    });
  });
});
