import { useRef, useState } from "react";
import { calculateAccess, explainAccess } from "../domain/access";
import type { AccessQuery, AccessResult, ExplanationItem } from "../domain/access";
import {
  isLocalDateTime,
  isOrderedInterval,
  isRevocableAt,
  toLocalDateTime,
} from "../domain/local-time";
import type { Config, Interval, LocalDateTime, Subject } from "../domain/model";
import { exportConfig, parseConfigFile } from "./config-file";
import { addPermission, keepRevocations, removePermission, revokePermission } from "./permissions";
import { loadConfig, saveConfig } from "./storage";

export type {
  AccessResult,
  AccessSource,
  ExplanationItem,
  PermissionStatus,
} from "../domain/access";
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
/** Итог отзыва: отозвано, момент не задан, момент не раньше окончания срока. */
export type RevokeResult = "revoked" | "missing-moment" | "after-expiry";
/** При успехе `keptRevocations` — число отзывов, сохранённых вопреки файлу. */
export type ImportResult = { ok: true; keptRevocations: number } | { ok: false; errors: string[] };

export type Simulator = {
  config: Config;
  /** Момент расчёта по умолчанию: местное время открытия экрана до минуты. Берётся один раз. */
  defaultEvaluationTime: LocalDateTime;
  /** Расчёт на момент из поля `ГГГГ-ММ-ДДTЧЧ:ММ`. `null`, если момент не задан или неверного вида. */
  checkAccess: (userId: string, serviceId: string, evaluationTime: string) => AccessResult | null;
  /**
   * Все разрешения пары и их статусы на тот же момент, что у `checkAccess`. Пустой список — у пары
   * нет разрешений, `null` — момент не задан или неверного вида.
   */
  explainAccess: (
    userId: string,
    serviceId: string,
    evaluationTime: string,
  ) => ExplanationItem[] | null;
  grantPermission: (subject: Subject, serviceId: string, interval: GrantInterval) => GrantResult;
  /** Удаляет запись разрешения целиком. */
  removePermission: (permissionId: string) => void;
  /**
   * Отзывает разрешение со сроком. Момент — значение поля отзыва, а если оно пусто, момент расчёта.
   * Конфигурация меняется только при `"revoked"`.
   */
  revokePermission: (
    permissionId: string,
    revokedAtField: string,
    evaluationTime: string,
  ) => RevokeResult;
  /** Текст файла экспорта для текущей конфигурации. */
  exportJson: () => string;
  /**
   * Проверяет файл целиком. При ошибке конфигурация не меняется, при успехе заменяется и
   * сохраняется. Отзывы совпавших записей текущей конфигурации остаются в силе.
   */
  importJson: (text: string) => ImportResult;
};

/** Местная строка в `Date`. Вызывается только для строки, прошедшей `isLocalDateTime`. */
const fromLocalDateTime = (value: LocalDateTime): Date => {
  const [date, time] = value.split("T");
  const [year, month, day] = date.split("-").map(Number);
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(year, month - 1, day, hours, minutes);
};

/** Запрос к расчёту на момент из поля; `null`, если момент не задан или неверного вида. */
const toQuery = (userId: string, serviceId: string, evaluationTime: string): AccessQuery | null =>
  isLocalDateTime(evaluationTime)
    ? { userId, serviceId, at: fromLocalDateTime(evaluationTime) }
    : null;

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
  // Файл импорта читается асинхронно, и к концу чтения `config` из замыкания может устареть.
  const latestConfig = useRef(config);
  const [defaultEvaluationTime] = useState<LocalDateTime>(() => toLocalDateTime(new Date()));

  const replace = (next: Config): void => {
    latestConfig.current = next;
    setConfig(next);
    saveConfig(window.localStorage, next);
  };

  return {
    config,
    defaultEvaluationTime,
    checkAccess: (userId, serviceId, evaluationTime) => {
      const query = toQuery(userId, serviceId, evaluationTime);
      return query === null ? null : calculateAccess(config, query);
    },
    explainAccess: (userId, serviceId, evaluationTime) => {
      const query = toQuery(userId, serviceId, evaluationTime);
      return query === null ? null : explainAccess(config, query);
    },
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
    removePermission: (permissionId) => replace(removePermission(config, permissionId)),
    revokePermission: (permissionId, revokedAtField, evaluationTime) => {
      const moment = revokedAtField === "" ? evaluationTime : revokedAtField;
      if (!isLocalDateTime(moment)) {
        return "missing-moment";
      }
      const permission = config.permissions.find(({ id }) => id === permissionId);
      if (permission !== undefined && !isRevocableAt(permission, moment)) {
        return "after-expiry";
      }
      const next = revokePermission(config, permissionId, moment);
      if (next !== config) {
        replace(next);
      }
      return "revoked";
    },
    exportJson: () => exportConfig(config),
    importJson: (text) => {
      const result = parseConfigFile(text);
      if (!result.ok) {
        return result;
      }
      const { config: next, keptRevocations } = keepRevocations(
        latestConfig.current,
        result.config,
      );
      replace(next);
      return { ok: true, keptRevocations };
    },
  };
};
