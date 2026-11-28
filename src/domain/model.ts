export type User = { id: string; name: string; groupIds: string[] };

export type Group = { id: string; name: string };

export type Service = { id: string; name: string };

export type Subject = { type: "user" | "group"; id: string };

/** Местное время браузера вида `ГГГГ-ММ-ДДTЧЧ:ММ`, как у `<input type="datetime-local">`. */
export type LocalDateTime = string;

/**
 * Разрешение. Необязательные границы задают полуоткрытый интервал действия
 * `[startsAt, expiresAt)`; отсутствующая граница интервал с этой стороны не ограничивает,
 * без обеих разрешение постоянное (docs/adr/0001-temporary-permission-interval.md).
 */
export type Interval = { startsAt?: LocalDateTime; expiresAt?: LocalDateTime };

/**
 * Разрешение. `revokedAt` — момент досрочного отзыва: с этой минуты включительно разрешение не
 * действует, даже если интервал не закончился (docs/adr/0002-early-revoke.md).
 */
export type Permission = Interval & {
  id: string;
  subject: Subject;
  serviceId: string;
  revokedAt?: LocalDateTime;
};

export type Config = {
  users: User[];
  groups: Group[];
  services: Service[];
  permissions: Permission[];
};
