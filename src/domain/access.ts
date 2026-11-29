import { toLocalDateTime } from "./local-time";
import type { Config, LocalDateTime, Permission } from "./model";

export type AccessQuery = {
  userId: string;
  serviceId: string;
  /** Момент расчёта. Модуль не читает часы, время приходит от вызывающего. */
  at: Date;
};

export type AccessSource =
  | { kind: "direct"; permissionId: string }
  | { kind: "group"; permissionId: string; groupId: string };

export type AccessResult = { granted: boolean; sources: AccessSource[] };

/** Состояние разрешения на момент расчёта. */
export type PermissionStatus = "active" | "pending" | "expired" | "revoked";

/** Статус разрешения в момент по порядку правил из docs/adr/0003-access-explanation.md. */
const permissionStatusAt = (
  { startsAt, expiresAt, revokedAt }: Pick<Permission, "startsAt" | "expiresAt" | "revokedAt">,
  moment: LocalDateTime,
): PermissionStatus => {
  if (expiresAt !== undefined && moment >= expiresAt) {
    return "expired";
  }
  if (revokedAt !== undefined && moment >= revokedAt) {
    return "revoked";
  }
  if (startsAt !== undefined && moment < startsAt) {
    return "pending";
  }
  return "active";
};

/** Разрешение, которое относится к паре «сотрудник — сервис», и его статус на момент расчёта. */
export type ExplanationItem = { source: AccessSource; status: PermissionStatus };

/** Все разрешения пары в любом состоянии: сначала прямые, затем групповые в порядке конфигурации. */
export const explainAccess = (config: Config, query: AccessQuery): ExplanationItem[] => {
  const user = config.users.find((candidate) => candidate.id === query.userId);
  const groupIds = user?.groupIds ?? [];
  // Границы минутные, поэтому момент сравнивается с ними местным временем до минуты.
  const moment = toLocalDateTime(query.at);
  const explain = (permission: Permission, source: AccessSource): ExplanationItem => ({
    source,
    status: permissionStatusAt(permission, moment),
  });
  const forService = config.permissions.filter(({ serviceId }) => serviceId === query.serviceId);

  const direct = forService
    .filter(({ subject }) => subject.type === "user" && subject.id === query.userId)
    .map((permission) => explain(permission, { kind: "direct", permissionId: permission.id }));
  const viaGroups = forService
    .filter(({ subject }) => subject.type === "group" && groupIds.includes(subject.id))
    .map((permission) =>
      explain(permission, {
        kind: "group",
        permissionId: permission.id,
        groupId: permission.subject.id,
      }),
    );

  return [...direct, ...viaGroups];
};

/** Доступ держится на действующих записях объяснения, поэтому ответ и объяснение не расходятся. */
export const calculateAccess = (config: Config, query: AccessQuery): AccessResult => {
  const sources = explainAccess(config, query)
    .filter(({ status }) => status === "active")
    .map(({ source }) => source);

  return { granted: sources.length > 0, sources };
};
