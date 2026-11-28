import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Permission } from "../app";
import { exportConfig } from "../app/config-file";
import { seedConfig } from "../app/seed";
import { STORAGE_KEY } from "../app/storage";
import { App } from "./App";

const renderApp = () =>
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );

const pick = async (user: string, service: string) => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), user);
  await events.selectOptions(screen.getByTestId("service-select"), service);
};

describe("экран расчёта доступа", () => {
  it("предлагает выбрать сотрудника и сервис до расчёта", () => {
    renderApp();

    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
  });

  it("показывает доступ по прямому разрешению", async () => {
    renderApp();
    await pick("Борис Каримов", "Репозиторий");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
  });

  it("показывает доступ по разрешению группы", async () => {
    renderApp();
    await pick("Вера Лисицына", "Репозиторий");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Разработка»");
  });

  it("показывает прямой и групповой источники вместе", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");

    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
  });

  it("сообщает об отсутствии доступа", async () => {
    renderApp();
    await pick("Вера Лисицына", "Учёт");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });
});

const optionLabels = (testId: string) =>
  Array.from((screen.getByTestId(testId) as HTMLSelectElement).options).map(
    (option) => option.textContent,
  );

const selectedLabel = (testId: string) => {
  const select = screen.getByTestId(testId) as HTMLSelectElement;
  return select.options[select.selectedIndex]?.textContent;
};

describe("фильтр сотрудников по группе", () => {
  it("по умолчанию выбирает «Все группы» с пустым значением и перечисляет группы", () => {
    renderApp();

    const filter = screen.getByTestId("group-filter") as HTMLSelectElement;
    expect(filter.value).toBe("");
    expect(selectedLabel("group-filter")).toBe("Все группы");
    expect(optionLabels("group-filter")).toEqual([
      "Все группы",
      "Бухгалтерия",
      "Разработка",
      "Поддержка",
    ]);
  });

  it("оставляет в списке сотрудников только участников выбранной группы", async () => {
    renderApp();
    await userEvent.setup().selectOptions(screen.getByTestId("group-filter"), "Поддержка");

    expect(optionLabels("user-select")).toEqual(["Не выбран", "Борис Каримов"]);
  });

  it("без фильтра показывает всех сотрудников", () => {
    renderApp();

    expect(optionLabels("user-select")).toEqual([
      "Не выбран",
      "Анна Белова",
      "Борис Каримов",
      "Вера Лисицына",
    ]);
  });

  it("возвращает всех сотрудников при выборе «Все группы»", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("group-filter"), "Поддержка");
    await events.selectOptions(screen.getByTestId("group-filter"), "Все группы");

    expect(optionLabels("user-select")).toEqual([
      "Не выбран",
      "Анна Белова",
      "Борис Каримов",
      "Вера Лисицына",
    ]);
  });

  it("сбрасывает сотрудника, который не входит в выбранную группу", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");
    await userEvent.setup().selectOptions(screen.getByTestId("group-filter"), "Разработка");

    expect(selectedLabel("user-select")).toBe("Не выбран");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("оставляет выбранным участника группы и прежний ответ расчёта", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");
    await userEvent.setup().selectOptions(screen.getByTestId("group-filter"), "Бухгалтерия");

    expect(selectedLabel("user-select")).toBe("Анна Белова");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
  });

  it("не возвращает сброшенного сотрудника при выборе «Все группы»", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("group-filter"), "Разработка");
    await events.selectOptions(screen.getByTestId("group-filter"), "Все группы");

    expect(selectedLabel("user-select")).toBe("Не выбран");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
  });
});

describe("момент расчёта", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("показывает поле datetime-local со значением вида ГГГГ-ММ-ДДTЧЧ:ММ", () => {
    renderApp();

    const field = screen.getByTestId("evaluation-time") as HTMLInputElement;
    expect(field.type).toBe("datetime-local");
    expect(field.value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it("по умолчанию ставит текущее местное время браузера без секунд", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 10, 12, 34, 56, 789));
    renderApp();

    expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-10T12:34");
  });

  it("не сдвигает значение по умолчанию вслед за часами", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 10, 12, 34, 56));
    renderApp();
    vi.setSystemTime(new Date(2026, 2, 10, 12, 39, 56));
    await pick("Борис Каримов", "Репозиторий");

    expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-10T12:34");
  });
});

const march = { startsAt: "2026-03-01T09:00", expiresAt: "2026-03-15T18:00" };

const renderWith = (...extra: Permission[]) => {
  localStorage.setItem(
    STORAGE_KEY,
    exportConfig({ ...seedConfig, permissions: [...seedConfig.permissions, ...extra] }),
  );
  return renderApp();
};

const setEvaluationTime = (value: string) =>
  fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });

describe("ответ на момент из поля", () => {
  const veraLedger: Permission = {
    id: "t1",
    subject: { type: "user", id: "vera" },
    serviceId: "ledger",
    ...march,
  };

  it("даёт доступ внутри интервала временного разрешения", async () => {
    renderWith(veraLedger);
    await pick("Вера Лисицына", "Учёт");
    setEvaluationTime("2026-03-10T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
  });

  it("не даёт доступ до начала интервала", async () => {
    renderWith(veraLedger);
    await pick("Вера Лисицына", "Учёт");
    setEvaluationTime("2026-02-28T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("не даёт доступ в момент окончания интервала", async () => {
    renderWith(veraLedger);
    await pick("Вера Лисицына", "Учёт");
    setEvaluationTime("2026-03-15T18:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("пересчитывает ответ при смене момента без перезагрузки", async () => {
    renderWith(veraLedger);
    await pick("Вера Лисицына", "Учёт");
    setEvaluationTime("2026-03-10T12:00");
    const result = screen.getByTestId("access-result");
    expect(result).toHaveTextContent("Доступ есть");
    setEvaluationTime("2026-04-01T12:00");

    expect(screen.getByTestId("access-result")).toBe(result);
    expect(result).toHaveTextContent("Доступа нет");
  });

  it("даёт доступ участнику группы только внутри интервала временного разрешения группы", async () => {
    renderWith({
      id: "t1",
      subject: { type: "group", id: "support" },
      serviceId: "ledger",
      ...march,
    });
    await pick("Борис Каримов", "Учёт");
    setEvaluationTime("2026-03-10T12:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Поддержка»");
    setEvaluationTime("2026-03-20T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("оставляет постоянный источник после окончания временного", async () => {
    renderWith({
      id: "t1",
      subject: { type: "user", id: "boris" },
      serviceId: "repository",
      ...march,
    });
    await pick("Борис Каримов", "Репозиторий");
    setEvaluationTime("2026-03-10T12:00");
    expect(screen.getByTestId("access-sources").querySelectorAll("li")).toHaveLength(2);
    setEvaluationTime("2026-03-20T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    const items = screen.getByTestId("access-sources").querySelectorAll("li");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("Прямое разрешение");
  });

  it("даёт доступ по постоянному разрешению на любой момент", async () => {
    renderApp();
    await pick("Борис Каримов", "Репозиторий");
    for (const moment of ["2000-01-01T00:00", "2099-12-31T23:59"]) {
      setEvaluationTime(moment);

      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    }
  });
});

describe("пустой момент расчёта", () => {
  it("просит указать момент, когда сотрудник и сервис выбраны", async () => {
    renderApp();
    await pick("Борис Каримов", "Репозиторий");
    setEvaluationTime("");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Укажите момент расчёта");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("по-прежнему просит выбрать сотрудника и сервис, пока они не выбраны", () => {
    renderApp();
    setEvaluationTime("");

    expect(screen.getByTestId("evaluation-time")).toHaveValue("");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
  });
});
