import type { Config, Interval, LocalDateTime, Permission, Subject } from "../domain/model";
import type { KeptRevocation } from "./index";

const sameSubject = (left: Subject, right: Subject): boolean =>
  left.type === right.type && left.id === right.id;

type Terms = Pick<Permission, "subject" | "serviceId" | "startsAt" | "expiresAt">;

/** Те же субъект, сервис и границы. Отсутствие границы равно только отсутствию. */
export const sameTerms = (left: Terms, right: Terms): boolean =>
  sameSubject(left.subject, right.subject) &&
  left.serviceId === right.serviceId &&
  left.startsAt === right.startsAt &&
  left.expiresAt === right.expiresAt;

const nextPermissionId = (config: Config): string => {
  const taken = new Set(config.permissions.map(({ id }) => id));
  let number = config.permissions.length + 1;
  while (taken.has(`p${number}`)) {
    number += 1;
  }
  return `p${number}`;
};

/**
 * Выдаёт разрешение с интервалом (без границ — постоянное). Дубликат — неотозванное разрешение с тем
 * же субъектом, сервисом и границами, где отсутствие границы равно только отсутствию; на дубликат
 * конфигурация не меняется. Отозванное разрешение дубликатом не считается.
 */
export const addPermission = (
  config: Config,
  subject: Subject,
  serviceId: string,
  { startsAt, expiresAt }: Interval = {},
): Config => {
  const exists = config.permissions.some(
    (permission) =>
      permission.revokedAt === undefined &&
      sameTerms(permission, { subject, serviceId, startsAt, expiresAt }),
  );
  if (exists) {
    return config;
  }
  return {
    ...config,
    permissions: [
      ...config.permissions,
      {
        id: nextPermissionId(config),
        subject: { ...subject },
        serviceId,
        // Отсутствующая граница не создаёт ключа: запись совпадает с прочитанной из файла.
        ...(startsAt === undefined ? {} : { startsAt }),
        ...(expiresAt === undefined ? {} : { expiresAt }),
      },
    ],
  };
};

/** Снимает ровно одно разрешение по идентификатору. Остальные источники доступа не трогает. */
export const removePermission = (config: Config, permissionId: string): Config => ({
  ...config,
  permissions: config.permissions.filter(({ id }) => id !== permissionId),
});

/**
 * Отзывает разрешение со сроком с момента `revokedAt`: меняет только эту запись, остальные передаёт
 * как есть. Для постоянного, уже отозванного или несуществующего разрешения возвращает ту же
 * конфигурацию. Вид и порядок момента проверяет вызывающий.
 */
export const revokePermission = (
  config: Config,
  permissionId: string,
  revokedAt: LocalDateTime,
): Config => {
  const target = config.permissions.find(({ id }) => id === permissionId);
  const hasTerm = target?.startsAt !== undefined || target?.expiresAt !== undefined;
  if (target === undefined || !hasTerm || target.revokedAt !== undefined) {
    return config;
  }
  return {
    ...config,
    permissions: config.permissions.map((permission) =>
      permission === target ? { ...permission, revokedAt } : permission,
    ),
  };
};

/**
 * Переносит отзывы текущей конфигурации в импортированную: отзыв необратим
 * (docs/adr/0002-early-revoke.md, решение 6), и файл, сохранённый до отзыва, его не отменяет.
 * Та же запись — совпали идентификатор, субъект, сервис и границы: один и тот же идентификатор в
 * другом файле может быть у другого разрешения. Остальное берётся из файла. `kept` — записи, у
 * которых отзыва в файле не было или он был с другим моментом.
 */
export const keepRevocations = (
  current: Config,
  imported: Config,
): { config: Config; kept: KeptRevocation[] } => {
  const kept: KeptRevocation[] = [];
  const permissions = imported.permissions.map((permission) => {
    const revoked = current.permissions.find(
      (candidate) =>
        candidate.revokedAt !== undefined &&
        candidate.id === permission.id &&
        sameTerms(candidate, permission),
    );
    if (revoked === undefined || revoked.revokedAt === permission.revokedAt) {
      return permission;
    }
    const { revokedAt: fileRevokedAt } = permission;
    const result = { ...permission, revokedAt: revoked.revokedAt };
    kept.push({ permission: result, ...(fileRevokedAt === undefined ? {} : { fileRevokedAt }) });
    return result;
  });
  return { config: { ...imported, permissions }, kept };
};
