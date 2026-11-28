import type { Interval, LocalDateTime, Permission } from "./model";

// Местное время браузера вида `ГГГГ-ММ-ДДTЧЧ:ММ` без секунд и без пояса
// (docs/adr/0001-temporary-permission-interval.md). Один модуль разбирает и сравнивает эти строки
// для расчёта, импорта и формы выдачи, чтобы у одной строки не было двух толкований.

const PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** Строка ровно вида `ГГГГ-ММ-ДДTЧЧ:ММ` с существующей датой, часами 00–23 и минутами 00–59. */
export const isLocalDateTime = (value: unknown): value is LocalDateTime => {
  if (typeof value !== "string") {
    return false;
  }
  const match = PATTERN.exec(value);
  if (match === null) {
    return false;
  }
  const [year, month, day, hours, minutes] = match.slice(1).map(Number);
  // Дату собираем в UTC, чтобы переход на летнее время не сдвинул проверяемые часы.
  const date = new Date(Date.UTC(year, month - 1, day, hours, minutes));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hours &&
    date.getUTCMinutes() === minutes
  );
};

const pad = (value: number): string => String(value).padStart(2, "0");

/** Момент в местном времени до минуты: секунды отбрасываются. Часы не читает, момент приходит аргументом. */
export const toLocalDateTime = (moment: Date): LocalDateTime =>
  `${String(moment.getFullYear()).padStart(4, "0")}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}` +
  `T${pad(moment.getHours())}:${pad(moment.getMinutes())}`;

// Строки фиксированной ширины сравниваются лексикографически в том же порядке, что и по времени.

/** Порядок проверяется, только когда заданы обе границы: начало строго раньше окончания. */
export const isOrderedInterval = ({ startsAt, expiresAt }: Interval): boolean =>
  startsAt === undefined || expiresAt === undefined || startsAt < expiresAt;

/** Момент внутри полуоткрытого интервала `[startsAt, expiresAt)`; отсутствующая граница не ограничивает. */
export const isWithinInterval = (
  { startsAt, expiresAt }: Interval,
  moment: LocalDateTime,
): boolean =>
  (startsAt === undefined || startsAt <= moment) && (expiresAt === undefined || moment < expiresAt);

/**
 * Разрешение действует в момент: момент внутри интервала и строго раньше момента отзыва, если он
 * есть. С минуты `revokedAt` включительно разрешение не действует (docs/adr/0002-early-revoke.md).
 */
export const isEffectiveAt = (
  permission: Pick<Permission, "startsAt" | "expiresAt" | "revokedAt">,
  moment: LocalDateTime,
): boolean =>
  isWithinInterval(permission, moment) &&
  (permission.revokedAt === undefined || moment < permission.revokedAt);

/** Момент отзыва допустим, если окончания нет или отзыв строго раньше него. Раньше начала — можно. */
export const isRevocableAt = ({ expiresAt }: Interval, revokedAt: LocalDateTime): boolean =>
  expiresAt === undefined || revokedAt < expiresAt;
