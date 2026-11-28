import { Button, Group, NativeSelect, Paper, Stack, Text, TextInput, Title } from "@mantine/core";
import { useState } from "react";
import type { Config, GrantInterval, GrantResult, Permission, RevokeResult, Subject } from "../app";

type Props = {
  config: Config;
  onGrant: (subject: Subject, serviceId: string, interval: GrantInterval) => GrantResult;
  /** Момент расчёта с экрана проверки: им отзывают, когда поле момента отзыва пусто. */
  evaluationTime: string;
  onRemove: (permissionId: string) => void;
  onRevoke: (permissionId: string, revokedAtField: string, evaluationTime: string) => RevokeResult;
};

const subjectName = (subject: Subject, config: Config): string => {
  if (subject.type === "user") {
    return config.users.find(({ id }) => id === subject.id)?.name ?? subject.id;
  }
  const name = config.groups.find(({ id }) => id === subject.id)?.name ?? subject.id;
  return `Группа «${name}»`;
};

// Граница хранится как `ГГГГ-ММ-ДДTЧЧ:ММ`, в списке показывается с пробелом вместо `T`.
const showBoundary = (boundary: string): string => boundary.replace("T", " ");

const describeTerm = ({ startsAt, expiresAt, revokedAt }: Permission): string => {
  const from = startsAt === undefined ? "" : ` с ${showBoundary(startsAt)}`;
  const to = expiresAt === undefined ? "" : ` до ${showBoundary(expiresAt)}`;
  const term = from || to ? `,${from}${to}` : "";
  return revokedAt === undefined ? term : `${term}, отозвано ${showBoundary(revokedAt)}`;
};

const describePermission = (permission: Permission, config: Config): string => {
  const service = config.services.find(({ id }) => id === permission.serviceId);
  const name = `${subjectName(permission.subject, config)}: ${service?.name ?? permission.serviceId}`;
  return `${name}${describeTerm(permission)}`;
};

const grantMessages: Record<GrantResult, string> = {
  granted: "Разрешение выдано",
  exists: "Это разрешение уже выдано",
  "invalid-interval": "Начало срока должно быть раньше окончания",
};

const revokeMessages: Record<RevokeResult, string> = {
  revoked: "Разрешение отозвано",
  "missing-moment": "Укажите момент отзыва",
  "after-expiry": "Момент отзыва должен быть раньше окончания срока",
};

// Отозвать можно только неотозванное разрешение со сроком; постоянное только удаляют.
const canRevoke = ({ startsAt, expiresAt, revokedAt }: Permission): boolean =>
  (startsAt !== undefined || expiresAt !== undefined) && revokedAt === undefined;

const toSubject = (value: string): Subject | null => {
  const [type, id] = value.split(":");
  return (type === "user" || type === "group") && id ? { type, id } : null;
};

export const PermissionsPanel = ({
  config,
  evaluationTime,
  onGrant,
  onRemove,
  onRevoke,
}: Props) => {
  const [subjectValue, setSubjectValue] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [revokedAt, setRevokedAt] = useState("");
  const [message, setMessage] = useState("");

  const subject = toSubject(subjectValue);

  const grant = () => {
    if (!subject || !serviceId) {
      return;
    }
    setMessage(grantMessages[onGrant(subject, serviceId, { startsAt, expiresAt })]);
  };

  const revoke = (permissionId: string) => {
    setMessage(revokeMessages[onRevoke(permissionId, revokedAt, evaluationTime)]);
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={2} size="h3">
          Разрешения
        </Title>
        {config.permissions.map((permission) => (
          <Group
            key={permission.id}
            justify="space-between"
            data-testid={`permission-item-${permission.id}`}
          >
            <Text>{describePermission(permission, config)}</Text>
            <Group gap="xs">
              {canRevoke(permission) && (
                <Button
                  variant="default"
                  size="xs"
                  data-testid={`permission-revoke-${permission.id}`}
                  onClick={() => revoke(permission.id)}
                >
                  Отозвать
                </Button>
              )}
              <Button
                variant="default"
                size="xs"
                data-testid={`permission-remove-${permission.id}`}
                onClick={() => onRemove(permission.id)}
              >
                Удалить
              </Button>
            </Group>
          </Group>
        ))}
        <TextInput
          type="datetime-local"
          label="Момент отзыва"
          description="Пусто — по моменту расчёта"
          data-testid="permission-revoked-at"
          value={revokedAt}
          onChange={(event) => setRevokedAt(event.currentTarget.value)}
        />
        <Group align="flex-end">
          <NativeSelect
            label="Кому выдать"
            data-testid="permission-subject-select"
            value={subjectValue}
            onChange={(event) => setSubjectValue(event.currentTarget.value)}
            data={[
              { value: "", label: "Не выбрано" },
              ...config.users.map((user) => ({ value: `user:${user.id}`, label: user.name })),
              ...config.groups.map((group) => ({
                value: `group:${group.id}`,
                label: `Группа «${group.name}»`,
              })),
            ]}
          />
          <NativeSelect
            label="К какому сервису"
            data-testid="permission-service-select"
            value={serviceId}
            onChange={(event) => setServiceId(event.currentTarget.value)}
            data={[
              { value: "", label: "Не выбран" },
              ...config.services.map((service) => ({ value: service.id, label: service.name })),
            ]}
          />
          <TextInput
            type="datetime-local"
            label="Начало срока"
            data-testid="permission-starts-at"
            value={startsAt}
            onChange={(event) => setStartsAt(event.currentTarget.value)}
          />
          <TextInput
            type="datetime-local"
            label="Окончание срока"
            data-testid="permission-expires-at"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.currentTarget.value)}
          />
          <Button data-testid="permission-add" disabled={!subject || !serviceId} onClick={grant}>
            Выдать
          </Button>
        </Group>
        {message && <Text data-testid="permission-message">{message}</Text>}
      </Stack>
    </Paper>
  );
};
