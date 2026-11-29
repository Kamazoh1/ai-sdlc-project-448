import { describe, expect, it } from "vitest";
import type { Config, Permission } from "../domain/model";
import type { PermissionDifference } from "./index";
import { planImport } from "./import-preview";
import { seedConfig } from "./seed";

const withPermissions = (permissions: Permission[]): Config => ({ ...seedConfig, permissions });

const idOf = (difference: PermissionDifference): string => {
  switch (difference.kind) {
    case "added":
      return difference.after.id;
    case "removed":
    case "changed":
      return difference.before.id;
    case "kept":
      return difference.permission.id;
  }
};

/** Строки предпросмотра вида `вид-id` в порядке, не зависящем от порядка записей. */
const rows = (current: Config, imported: Config): string[] =>
  planImport(current, imported)
    .preview.permissions.map((difference) => `${difference.kind}-${idOf(difference)}`)
    .toSorted();

describe("различия разрешений", () => {
  const [p1, p2, p3, p4, p5] = seedConfig.permissions;
  const p6: Permission = { id: "p6", subject: { type: "user", id: "vera" }, serviceId: "ledger" };

  it("называет появляющееся, исчезающее и изменённое разрешения, а результат равен файлу", () => {
    const current = withPermissions([p1, p2, p3, p4, p6]);
    const imported = withPermissions([p1, p2, { ...p3, serviceId: "mail" }, p4, p5]);

    expect(rows(current, imported)).toEqual(["added-p5", "changed-p3", "removed-p6"]);
    expect(planImport(current, imported).config).toEqual(imported);
  });
  it("называет изменённым другое разрешение под тем же идентификатором", () => {
    const other: Permission = {
      id: "p3",
      subject: { type: "group", id: "support" },
      serviceId: "mail",
      startsAt: "2026-03-01T09:00",
    };

    expect(rows(withPermissions([p3]), withPermissions([other]))).toEqual(["changed-p3"]);
  });
  it.each<[string, Partial<Permission>]>([
    ["другое начало", { startsAt: "2026-03-02T09:00" }],
    ["другое окончание", { expiresAt: "2026-03-14T18:00" }],
    ["нет начала", { startsAt: undefined }],
    ["нет окончания", { expiresAt: undefined }],
    ["отзыв только в файле", { revokedAt: "2026-03-08T12:00" }],
  ])("называет только изменённым неотозванное разрешение, если отличается одно: %s", (_, patch) => {
    const term = { ...p6, startsAt: "2026-03-01T09:00", expiresAt: "2026-03-15T18:00" };

    expect(rows(withPermissions([term]), withPermissions([{ ...term, ...patch }]))).toEqual([
      "changed-p6",
    ]);
  });
});

describe("отзывы в предпросмотре", () => {
  const p6: Permission = {
    id: "p6",
    subject: { type: "user", id: "vera" },
    serviceId: "ledger",
    startsAt: "2026-03-01T09:00",
    expiresAt: "2026-03-15T18:00",
  };
  const revoked: Permission = { ...p6, revokedAt: "2026-03-08T12:00" };
  const differences = (current: Permission[], imported: Permission[]) =>
    planImport(withPermissions(current), withPermissions(imported)).preview.permissions;

  it("называет только сохранённым отзыв, которого нет в файле", () => {
    expect(differences([revoked], [p6])).toEqual([{ kind: "kept", permission: revoked }]);
  });
  it("называет только сохранённым отзыв с другим моментом в файле и отдаёт оба момента", () => {
    expect(differences([revoked], [{ ...p6, revokedAt: "2026-03-12T12:00" }])).toEqual([
      { kind: "kept", permission: revoked, fileRevokedAt: "2026-03-12T12:00" },
    ]);
  });

  it("не называет отзыв, момент которого совпадает с файлом", () => {
    expect(differences([revoked], [revoked])).toEqual([]);
  });

  it("отмечает потерю отзыва, если отозванной записи нет в файле", () => {
    expect(differences([revoked], [])).toEqual([
      { kind: "removed", before: revoked, losesRevocation: true },
    ]);
  });

  it("отмечает потерю отзыва, если под тем же идентификатором другие условия", () => {
    const other = { ...p6, serviceId: "mail" };

    expect(differences([revoked], [other])).toEqual([
      { kind: "changed", before: revoked, after: other, losesRevocation: true },
    ]);
  });

  it("не отмечает потерю отзыва у неотозванных разрешений", () => {
    const other = { ...p6, id: "p7", serviceId: "mail" };

    expect(differences([p6, { ...other, serviceId: "ledger" }], [other])).toEqual([
      { kind: "removed", before: p6, losesRevocation: false },
      {
        kind: "changed",
        before: { ...other, serviceId: "ledger" },
        after: other,
        losesRevocation: false,
      },
    ]);
  });
});

describe("различия пользователей, групп и сервисов", () => {
  const [anna, boris, vera] = seedConfig.users;
  const [accounting] = seedConfig.groups;
  const mail = seedConfig.services[2];
  const directory = (imported: Config) => planImport(seedConfig, imported).preview.directory;

  it("называет сотрудника, который перешёл в другую группу", () => {
    const moved = { ...anna, groupIds: ["support"] };

    expect(directory({ ...seedConfig, users: [moved, boris, vera] })).toEqual([
      { type: "user", kind: "changed", before: anna, after: moved },
    ]);
  });
  it("называет исчезающего сотрудника, новую группу и переименованный сервис", () => {
    const audit = { id: "audit", name: "Аудит" };
    const renamed = { ...mail, name: "Новая почта" };
    const imported = {
      ...seedConfig,
      users: [anna, boris],
      groups: [...seedConfig.groups, audit],
      services: [...seedConfig.services.slice(0, 2), renamed],
    };

    expect(directory(imported)).toEqual([
      { type: "user", kind: "removed", before: vera },
      { type: "group", kind: "added", after: audit },
      { type: "service", kind: "changed", before: mail, after: renamed },
    ]);
  });
  it("не называет участников группы, если переименована только группа", () => {
    const renamed = { ...accounting, name: "Финансы" };

    expect(directory({ ...seedConfig, groups: [renamed, ...seedConfig.groups.slice(1)] })).toEqual([
      { type: "group", kind: "changed", before: accounting, after: renamed },
    ]);
  });
});

describe("порядок в файле", () => {
  it("не считает различием порядок записей и групп, повтор группы и порядок полей", () => {
    const [anna, boris, vera] = seedConfig.users;
    const current: Config = {
      ...seedConfig,
      users: [{ ...anna, groupIds: ["accounting", "support"] }, boris, vera],
    };
    const imported: Config = {
      users: [vera, boris, { ...anna, groupIds: ["support", "accounting", "support"] }],
      groups: seedConfig.groups.toReversed(),
      services: seedConfig.services.toReversed(),
      permissions: seedConfig.permissions.toReversed().map(({ id, subject, serviceId }) => ({
        serviceId,
        subject: { id: subject.id, type: subject.type },
        id,
      })),
    };
    const { config, preview } = planImport(current, imported);

    expect(preview.permissions).toEqual([]);
    expect(preview.directory).toEqual([]);
    expect(config).toEqual(imported);
  });
});
