import type { Config, Permission, User } from "../domain/model";
import type {
  DirectoryDifference,
  ImportPreview,
  PermissionDifference,
  RecordChange,
} from "./index";
import { keepRevocations, sameTerms } from "./permissions";

/** Сопоставляет записи по `id`, место в списке не важно. Сначала прежние записи, затем новые. */
const compareRecords = <T extends { id: string }>(
  before: T[],
  after: T[],
  same: (left: T, right: T) => boolean,
): RecordChange<T>[] => {
  const beforeIds = new Set(before.map(({ id }) => id));
  const afterById = new Map(after.map((record) => [record.id, record]));
  return [
    ...before.flatMap((record): RecordChange<T>[] => {
      const next = afterById.get(record.id);
      if (next === undefined) {
        return [{ kind: "removed", before: record }];
      }
      return same(record, next) ? [] : [{ kind: "changed", before: record, after: next }];
    }),
    ...after
      .filter(({ id }) => !beforeIds.has(id))
      .map((record): RecordChange<T> => ({ kind: "added", after: record })),
  ];
};

const samePermission = (left: Permission, right: Permission): boolean =>
  sameTerms(left, right) && left.revokedAt === right.revokedAt;

// Отзыв той же записи сохранился бы, и она не отличалась бы: у отличий текущий отзыв теряется.
const comparePermissions = (before: Config, after: Config): PermissionDifference[] =>
  compareRecords(before.permissions, after.permissions, samePermission).map((change) =>
    change.kind === "added"
      ? change
      : { ...change, losesRevocation: change.before.revokedAt !== undefined },
  );

const sameName = (left: { name: string }, right: { name: string }): boolean =>
  left.name === right.name;

/** Группы сравниваются как множество: порядок и повторы на доступ не влияют. */
const sameUser = (left: User, right: User): boolean => {
  const leftIds = new Set(left.groupIds);
  const rightIds = new Set(right.groupIds);
  return (
    sameName(left, right) &&
    leftIds.size === rightIds.size &&
    [...leftIds].every((id) => rightIds.has(id))
  );
};

const compareDirectory = (before: Config, after: Config): DirectoryDifference[] => [
  ...compareRecords(before.users, after.users, sameUser).map((change) => ({
    type: "user" as const,
    ...change,
  })),
  ...compareRecords(before.groups, after.groups, sameName).map((change) => ({
    type: "group" as const,
    ...change,
  })),
  ...compareRecords(before.services, after.services, sameName).map((change) => ({
    type: "service" as const,
    ...change,
  })),
];

/**
 * Считает итог импорта и его отличия от текущей конфигурации. Сравнивается итог, а не файл:
 * сохранённый отзыв отличает файл от конфигурации, но подтверждение такую запись не изменит.
 */
export const planImport = (
  current: Config,
  imported: Config,
): { config: Config; preview: ImportPreview } => {
  const { config, kept } = keepRevocations(current, imported);
  return {
    config,
    preview: {
      before: current,
      after: config,
      permissions: [
        ...comparePermissions(current, config),
        ...kept.map((revocation) => ({ kind: "kept" as const, ...revocation })),
      ],
      directory: compareDirectory(current, config),
    },
  };
};
