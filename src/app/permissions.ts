import type { Config, Interval, LocalDateTime, Subject } from "../domain/model";

const sameSubject = (left: Subject, right: Subject): boolean =>
  left.type === right.type && left.id === right.id;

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
      sameSubject(permission.subject, subject) &&
      permission.serviceId === serviceId &&
      permission.startsAt === startsAt &&
      permission.expiresAt === expiresAt,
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
