import { Alert, Button, Group, List, Paper, Stack, Text, Title } from "@mantine/core";
import { useRef, useState } from "react";
import type { ImportPreview, ImportResult } from "../app";
import { ImportPreviewPanel } from "./ImportPreviewPanel";

type Props = {
  exportJson: () => string;
  preview: ImportPreview | null;
  onOpenImport: (text: string) => ImportResult;
  onConfirmImport: () => number | null;
  onCancelImport: () => void;
};

export const ConfigTransfer = ({
  exportJson,
  preview,
  onOpenImport,
  onConfirmImport,
  onCancelImport,
}: Props) => {
  const [errors, setErrors] = useState<string[]>([]);
  // Число сохранённых отзывов применённого импорта; null — статуса нет.
  const [appliedKept, setAppliedKept] = useState<number | null>(null);

  // Номер последнего выбора: файлы читаются асинхронно, прежний может дочитаться позже нового.
  const lastSelection = useRef(0);

  const handleFile = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    lastSelection.current += 1;
    const selection = lastSelection.current;
    // Прежний итог убираем до чтения, чтобы не подтвердить старый файл вместо нового.
    onCancelImport();
    setErrors([]);
    setAppliedKept(null);
    let text: string | null;
    try {
      text = await file.text();
    } catch {
      text = null;
    }
    if (selection !== lastSelection.current) {
      return;
    }
    if (text === null) {
      setErrors(["Не удалось прочитать файл"]);
      return;
    }
    const result = onOpenImport(text);
    setErrors(result.ok ? [] : result.errors);
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={2} size="h3">
          Конфигурация
        </Title>
        <Group>
          <Button
            component="a"
            variant="default"
            data-testid="export-link"
            download="access-policy-config.json"
            href={`data:application/json;charset=utf-8,${encodeURIComponent(exportJson())}`}
          >
            Экспортировать
          </Button>
          <input
            type="file"
            accept=".json,application/json"
            aria-label="Импортировать конфигурацию"
            data-testid="import-input"
            onChange={(event) => {
              void handleFile(event.currentTarget.files?.[0]);
              event.currentTarget.value = "";
            }}
          />
        </Group>
        {preview !== null && (
          <ImportPreviewPanel
            preview={preview}
            onConfirm={() => setAppliedKept(onConfirmImport())}
            onCancel={onCancelImport}
          />
        )}
        {appliedKept !== null && <Text data-testid="import-status">Конфигурация заменена</Text>}
        {appliedKept !== null && appliedKept > 0 && (
          <Text data-testid="import-kept-revocations">{`Сохранено отзывов: ${appliedKept}`}</Text>
        )}
        {errors.length > 0 && (
          <Alert
            color="red"
            title="Файл не принят, конфигурация осталась прежней"
            data-testid="import-error"
          >
            <List>
              {errors.map((error) => (
                <List.Item key={error}>{error}</List.Item>
              ))}
            </List>
          </Alert>
        )}
      </Stack>
    </Paper>
  );
};
