import type { Config, Permission, Subject } from "../app";

const subjectName = (subject: Subject, config: Config): string => {
  if (subject.type === "user") {
    return config.users.find(({ id }) => id === subject.id)?.name ?? subject.id;
  }
  const name = config.groups.find(({ id }) => id === subject.id)?.name ?? subject.id;
  return `Группа «${name}»`;
};

// Граница хранится как `ГГГГ-ММ-ДДTЧЧ:ММ`, в списке показывается с пробелом вместо `T`.
export const showBoundary = (boundary: string): string => boundary.replace("T", " ");

const describeTerm = ({ startsAt, expiresAt, revokedAt }: Permission): string => {
  const from = startsAt === undefined ? "" : ` с ${showBoundary(startsAt)}`;
  const to = expiresAt === undefined ? "" : ` до ${showBoundary(expiresAt)}`;
  const term = from || to ? `,${from}${to}` : "";
  return revokedAt === undefined ? term : `${term}, отозвано ${showBoundary(revokedAt)}`;
};

export const describePermission = (permission: Permission, config: Config): string => {
  const service = config.services.find(({ id }) => id === permission.serviceId);
  const name = `${subjectName(permission.subject, config)}: ${service?.name ?? permission.serviceId}`;
  return `${name}${describeTerm(permission)}`;
};
