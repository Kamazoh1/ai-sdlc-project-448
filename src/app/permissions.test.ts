import { describe, expect, it } from "vitest";
import { calculateAccess } from "../domain/access";
import { addPermission, removePermission } from "./permissions";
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
