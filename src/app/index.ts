import { useState } from "react";
import { calculateAccess } from "../domain/access";
import type { AccessResult } from "../domain/access";
import { isLocalDateTime, isOrderedInterval, toLocalDateTime } from "../domain/local-time";
import type { Config, Interval, LocalDateTime, Subject } from "../domain/model";
import { exportConfig, parseConfigFile } from "./config-file";
import { addPermission, removePermission } from "./permissions";
import { loadConfig, saveConfig } from "./storage";

export type { AccessResult, AccessSource } from "../domain/access";
export type {
  Config,
  Group,
  Interval,
  LocalDateTime,
  Permission,
  Service,
  Subject,
  User,
} from "../domain/model";

export type GrantResult = "granted" | "exists" | "invalid-interval";
/** Значения полей интервала из формы: пустая строка — границы нет. */
export type GrantInterval = { startsAt: string; expiresAt: string };
export type ImportResult = { ok: true } | { ok: false; errors: string[] };

export type Simulator = {
  config: Config;
  /** Момент расчёта по умолчанию: местное время открытия экрана до минуты. Берётся один раз. */
  defaultEvaluationTime: LocalDateTime;
  /** Расчёт на момент из поля `ГГГГ-ММ-ДДTЧЧ:ММ`. `null`, если момент не задан или неверного вида. */
  checkAccess: (userId: string, serviceId: string, evaluationTime: string) => AccessResult | null;
  grantPermission: (subject: Subject, serviceId: string, interval: GrantInterval) => GrantResult;
  revokePermission: (permissionId: string) => void;
  /** Текст файла экспорта для текущей конфигурации. */
  exportJson: () => string;
  /** Проверяет файл целиком. При ошибке конфигурация не меняется, при успехе заменяется и сохраняется. */
  importJson: (text: string) => ImportResult;
};

/** Местная строка в `Date`. Вызывается только для строки, прошедшей `isLocalDateTime`. */
const fromLocalDateTime = (value: LocalDateTime): Date => {
  const [date, time] = value.split("T");
  const [year, month, day] = date.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(year, month - 1, day, hours, minutes);
};

/** Пустое поле формы — границы нет. */
const toInterval = ({ startsAt, expiresAt }: GrantInterval): Interval => ({
  ...(startsAt === "" ? {} : { startsAt }),
  ...(expiresAt === "" ? {} : { expiresAt }),
});

const isValidInterval = (interval: Interval): boolean =>
  [interval.startsAt, interval.expiresAt].every(
    (boundary) => boundary === undefined || isLocalDateTime(boundary),
  ) && isOrderedInterval(interval);

// Слой приложения единственный отдаёт компонентам конфигурацию и результат расчёта и единственный
// обращается к хранилищу браузера. Момент расчёта берётся здесь, модуль расчёта часы не читает.
export const useSimulator = (): Simulator => {
  const [config, setConfig] = useState<Config>(() => loadConfig(window.localStorage));
  const [defaultEvaluationTime] = useState<LocalDateTime>(() => toLocalDateTime(new Date()));

  const replace = (next: Config): void => {
    setConfig(next);
    saveConfig(window.localStorage, next);
  };

  return {
    config,
    defaultEvaluationTime,
    checkAccess: (userId, serviceId, evaluationTime) =>
      isLocalDateTime(evaluationTime)
        ? calculateAccess(config, { userId, serviceId, at: fromLocalDateTime(evaluationTime) })
        : null,
    grantPermission: (subject, serviceId, formInterval) => {
      const interval = toInterval(formInterval);
      if (!isValidInterval(interval)) {
        return "invalid-interval";
      }
      const next = addPermission(config, subject, serviceId, interval);
      if (next === config) {
        return "exists";
      }
      replace(next);
      return "granted";
    },
    revokePermission: (permissionId) => replace(removePermission(config, permissionId)),
    exportJson: () => exportConfig(config),
    importJson: (text) => {
      const result = parseConfigFile(text);
      if (!result.ok) {
        return result;
      }
      replace(result.config);
      return { ok: true };
    },
  };
};
