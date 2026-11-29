import { Container, List, NativeSelect, Paper, Stack, Text, TextInput, Title } from "@mantine/core";
import { useState } from "react";
import { useSimulator } from "../app";
import type { AccessSource, Config, PermissionStatus } from "../app";
import { ConfigTransfer } from "./ConfigTransfer";
import { PermissionsPanel } from "./PermissionsPanel";

const describeSource = (source: AccessSource, config: Config): string => {
  if (source.kind === "direct") {
    return "Прямое разрешение";
  }
  const group = config.groups.find((candidate) => candidate.id === source.groupId);
  return `Группа «${group?.name ?? source.groupId}»`;
};

const statusLabels: Record<PermissionStatus, string> = {
  active: "действует",
  pending: "ещё не началось",
  expired: "истекло",
  revoked: "отозвано",
};

export const App = () => {
  const {
    config,
    defaultEvaluationTime,
    checkAccess,
    explainAccess,
    grantPermission,
    removePermission,
    revokePermission,
    exportJson,
    importPreview,
    openImport,
    confirmImport,
    cancelImport,
  } = useSimulator();
  const [groupId, setGroupId] = useState("");
  const [userId, setUserId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [evaluationTime, setEvaluationTime] = useState(defaultEvaluationTime);

  // После импорта выбранной группы может не быть, тогда фильтр работает как «Все группы».
  const activeGroupId = config.groups.some(({ id }) => id === groupId) ? groupId : "";
  const visibleUsers =
    activeGroupId === ""
      ? config.users
      : config.users.filter((user) => user.groupIds.includes(activeGroupId));
  // После импорта выбранной записи может не быть в показанном списке, тогда она не выбрана.
  const selected =
    visibleUsers.some(({ id }) => id === userId) &&
    config.services.some(({ id }) => id === serviceId);
  // null от checkAccess — момент расчёта не задан.
  const result = selected ? checkAccess(userId, serviceId, evaluationTime) : null;
  const explanation = selected ? explainAccess(userId, serviceId, evaluationTime) : null;
  const answer = !selected
    ? "Выберите сотрудника и сервис"
    : result === null
      ? "Укажите момент расчёта"
      : result.granted
        ? "Доступ есть"
        : "Доступа нет";

  // Выбор «Все группы» сотрудника не трогает; выбор группы сбрасывает того, кто в неё не входит.
  const selectGroup = (nextGroupId: string) => {
    setGroupId(nextGroupId);
    const selectedUser = config.users.find((user) => user.id === userId);
    if (nextGroupId !== "" && !selectedUser?.groupIds.includes(nextGroupId)) {
      setUserId("");
    }
  };

  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Title order={1}>Симулятор политик доступа</Title>
        <NativeSelect
          label="Группа"
          data-testid="group-filter"
          value={activeGroupId}
          onChange={(event) => selectGroup(event.currentTarget.value)}
          data={[
            { value: "", label: "Все группы" },
            ...config.groups.map((group) => ({ value: group.id, label: group.name })),
          ]}
        />
        <NativeSelect
          label="Сотрудник"
          data-testid="user-select"
          value={userId}
          onChange={(event) => setUserId(event.currentTarget.value)}
          data={[
            { value: "", label: "Не выбран" },
            ...visibleUsers.map((user) => ({ value: user.id, label: user.name })),
          ]}
        />
        <NativeSelect
          label="Сервис"
          data-testid="service-select"
          value={serviceId}
          onChange={(event) => setServiceId(event.currentTarget.value)}
          data={[
            { value: "", label: "Не выбран" },
            ...config.services.map((service) => ({ value: service.id, label: service.name })),
          ]}
        />
        <TextInput
          type="datetime-local"
          label="Момент расчёта"
          data-testid="evaluation-time"
          value={evaluationTime}
          onChange={(event) => setEvaluationTime(event.currentTarget.value)}
        />
        <Paper withBorder p="md">
          <Text data-testid="access-result" fw={600}>
            {answer}
          </Text>
          {result?.granted && (
            <List data-testid="access-sources" mt="sm">
              {result.sources.map((source) => (
                <List.Item key={source.permissionId}>{describeSource(source, config)}</List.Item>
              ))}
            </List>
          )}
          {selected && (
            <>
              <Title order={2} size="h4" mt="md">
                Объяснение
              </Title>
              <div data-testid="access-explanation">
                {explanation === null ? (
                  <Text>Укажите момент расчёта</Text>
                ) : explanation.length === 0 ? (
                  <Text>Разрешений для этой пары нет</Text>
                ) : (
                  <List>
                    {explanation.map(({ source, status }) => (
                      <List.Item
                        key={source.permissionId}
                        data-testid={`explanation-item-${source.permissionId}`}
                        data-status={status}
                      >
                        {`${describeSource(source, config)} — ${statusLabels[status]}`}
                      </List.Item>
                    ))}
                  </List>
                )}
              </div>
            </>
          )}
        </Paper>
        <PermissionsPanel
          config={config}
          evaluationTime={evaluationTime}
          onGrant={grantPermission}
          onRemove={removePermission}
          onRevoke={revokePermission}
        />
        <ConfigTransfer
          exportJson={exportJson}
          preview={importPreview}
          onOpenImport={openImport}
          onConfirmImport={confirmImport}
          onCancelImport={cancelImport}
        />
      </Stack>
    </Container>
  );
};
