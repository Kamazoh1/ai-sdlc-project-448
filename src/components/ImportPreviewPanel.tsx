import { Button, Group, List, Paper, Stack, Text, Title } from "@mantine/core";
import type { Config, DirectoryDifference, ImportPreview, PermissionDifference } from "../app";
import { describePermission, showBoundary } from "./describe-permission";

type Props = {
  preview: ImportPreview;
  onConfirm: () => void;
  onCancel: () => void;
};

type Row = { id: string; text: string };

const lostRevocation = (losesRevocation: boolean): string =>
  losesRevocation ? "; текущий отзыв не сохранится" : "";

/** Прежнее содержимое называем по текущей конфигурации, новое — по результату импорта. */
const describeDifference = (
  difference: PermissionDifference,
  { before, after }: ImportPreview,
): Row => {
  switch (difference.kind) {
    case "added":
      return {
        id: difference.after.id,
        text: `Появится ${difference.after.id} — ${describePermission(difference.after, after)}`,
      };
    case "removed":
      return {
        id: difference.before.id,
        text: `Исчезнет ${difference.before.id} — ${describePermission(difference.before, before)}${lostRevocation(difference.losesRevocation)}`,
      };
    case "changed":
      return {
        id: difference.before.id,
        text: `Изменится ${difference.before.id} — ${describePermission(difference.before, before)} → ${describePermission(difference.after, after)}${lostRevocation(difference.losesRevocation)}`,
      };
    case "kept": {
      const { permission, fileRevokedAt } = difference;
      const inFile =
        fileRevokedAt === undefined
          ? "в файле отзыва нет"
          : `в файле отзыв ${showBoundary(fileRevokedAt)}`;
      return {
        id: permission.id,
        text: `Отзыв сохранится ${permission.id} — ${describePermission(permission, after)}; ${inFile}`,
      };
    }
  }
};

const typeLabels: Record<DirectoryDifference["type"], string> = {
  user: "сотрудник",
  group: "группа",
  service: "сервис",
};

const describeGroups = (groupIds: string[], { groups }: Config): string =>
  [...new Set(groupIds)]
    .map((groupId) => groups.find(({ id }) => id === groupId)?.name ?? groupId)
    .join(", ") || "без групп";

const describeDirectory = (
  difference: DirectoryDifference,
  { before, after }: ImportPreview,
): string => {
  const label = typeLabels[difference.type];
  switch (difference.kind) {
    case "added":
      return `Появится ${label} ${difference.after.id} — ${difference.after.name}`;
    case "removed":
      return `Исчезнет ${label} ${difference.before.id} — ${difference.before.name}`;
    case "changed": {
      const names = `${difference.before.name} → ${difference.after.name}`;
      const groups =
        difference.type === "user"
          ? `; группы: ${describeGroups(difference.before.groupIds, before)} → ${describeGroups(difference.after.groupIds, after)}`
          : "";
      return `Изменится ${label} ${difference.before.id} — ${names}${groups}`;
    }
  }
};

/** Предпросмотр импорта: показывает готовые различия и сам ничего не сравнивает. */
export const ImportPreviewPanel = ({ preview, onConfirm, onCancel }: Props) => (
  <Paper withBorder p="md" data-testid="import-preview">
    <Stack gap="sm">
      <Title order={3} size="h4">
        Предпросмотр импорта
      </Title>
      {preview.permissions.length > 0 && (
        <List>
          {preview.permissions.map((difference) => {
            const { id, text } = describeDifference(difference, preview);
            return (
              <List.Item key={id} data-testid={`import-preview-${difference.kind}-${id}`}>
                {text}
              </List.Item>
            );
          })}
        </List>
      )}
      {preview.directory.length > 0 && (
        <List data-testid="import-preview-directory">
          {preview.directory.map((difference) => {
            const { id } = difference.kind === "added" ? difference.after : difference.before;
            return (
              <List.Item key={`${difference.type}-${id}`}>
                {describeDirectory(difference, preview)}
              </List.Item>
            );
          })}
        </List>
      )}
      {preview.permissions.length === 0 && preview.directory.length === 0 && (
        <Text data-testid="import-preview-empty">Файл совпадает с текущей конфигурацией</Text>
      )}
      <Group>
        <Button data-testid="import-confirm" onClick={onConfirm}>
          Применить
        </Button>
        <Button variant="default" data-testid="import-cancel" onClick={onCancel}>
          Отмена
        </Button>
      </Group>
    </Stack>
  </Paper>
);
