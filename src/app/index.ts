import { useRef, useState } from "react";
import { calculateAccess, explainAccess } from "../domain/access";
import type { AccessQuery, AccessResult, ExplanationItem } from "../domain/access";
import {
  isLocalDateTime,
  isOrderedInterval,
  isRevocableAt,
  toLocalDateTime,
} from "../domain/local-time";
import type {
  Config,
  Group,
  Interval,
  LocalDateTime,
  Permission,
  Service,
  Subject,
  User,
} from "../domain/model";
import { exportConfig, parseConfigFile } from "./config-file";
import { planImport } from "./import-preview";
import { addPermission, removePermission, revokePermission } from "./permissions";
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
/** Итог проверки файла. При успехе открыт предпросмотр, конфигурация ещё не изменена. */
export type ImportResult = { ok: true } | { ok: false; errors: string[] };

/** Отзыв, сохранённый вопреки файлу. `fileRevokedAt` — момент из файла, если он там был. */
export type KeptRevocation = { permission: Permission; fileRevokedAt?: LocalDateTime };

/**
 * Отличие разрешения в итоге импорта от текущей конфигурации или сохранённый вопреки файлу отзыв.
 * `losesRevocation` — текущее разрешение отозвано, и этот отзыв не сохранится.
 */
export type PermissionDifference =
  | { kind: "added"; after: Permission }
  | { kind: "removed"; before: Permission; losesRevocation: boolean }
  | { kind: "changed"; before: Permission; after: Permission; losesRevocation: boolean }
  | ({ kind: "kept" } & KeptRevocation);

/** Отличие записи, найденное по `id`. */
export type RecordChange<T> =
  | { kind: "added"; after: T }
  | { kind: "removed"; before: T }
  | { kind: "changed"; before: T; after: T };

/** Отличие пользователя, группы или сервиса в итоге импорта от текущей конфигурации. */
export type DirectoryDifference =
  | ({ type: "user" } & RecordChange<User>)
  | ({ type: "group" } & RecordChange<Group>)
  | ({ type: "service" } & RecordChange<Service>);

/**
 * Что изменит подтверждение импорта. `before` и `after` — конфигурация до и после него: из них
 * берутся названия, которые в файле могут быть другими.
 */
export type ImportPreview = {
  before: Config;
  after: Config;
  permissions: PermissionDifference[];
  directory: DirectoryDifference[];
};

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
  /** Предпросмотр выбранного файла относительно текущей конфигурации; `null` — не открыт. */
  importPreview: ImportPreview | null;
  /**
   * Проверяет файл целиком. При успехе открывает предпросмотр, при ошибке закрывает. Конфигурацию
   * и хранилище не меняет: файл остаётся только в памяти.
   */
  openImport: (text: string) => ImportResult;
  /**
   * Применяет и сохраняет показанный результат и закрывает предпросмотр. Отзывы совпавших записей
   * текущей конфигурации остаются в силе; возвращает число тех, что сохранены вопреки файлу.
   * `null` — предпросмотр не открыт, ничего не изменилось.
   */
  confirmImport: () => number | null;
  /** Закрывает предпросмотр. Конфигурация не меняется. */
  cancelImport: () => void;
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
  // Подтверждение сверяет отзывы с последней конфигурацией, а не с `config` из замыкания.
  const latestConfig = useRef(config);
  // Проверенный файл, а не готовый результат: результат зависит от текущей конфигурации.
  const [pendingImport, setPendingImport] = useState<Config | null>(null);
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
    importPreview: pendingImport === null ? null : planImport(config, pendingImport).preview,
    openImport: (text) => {
      const result = parseConfigFile(text);
      setPendingImport(result.ok ? result.config : null);
      return result.ok ? { ok: true } : result;
    },
    confirmImport: () => {
      if (pendingImport === null) {
        return null;
      }
      const { config: next, preview } = planImport(latestConfig.current, pendingImport);
      replace(next);
      setPendingImport(null);
      return preview.permissions.filter(({ kind }) => kind === "kept").length;
    },
    cancelImport: () => setPendingImport(null),
  };
};
