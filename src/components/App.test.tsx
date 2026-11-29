import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

describe("ответ экрана при досрочном отзыве", () => {
  const setField = (testId: string, value: string) =>
    fireEvent.change(screen.getByTestId(testId), { target: { value } });
  const grant = async (subject: string, service: string, startsAt: string, expiresAt: string) => {
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), subject);
    await events.selectOptions(screen.getByTestId("permission-service-select"), service);
    setField("permission-starts-at", startsAt);
    setField("permission-expires-at", expiresAt);
    await events.click(screen.getByTestId("permission-add"));
  };
  const revoke = async (id: string, revokedAt: string) => {
    setField("permission-revoked-at", revokedAt);
    await userEvent.setup().click(screen.getByTestId(`permission-revoke-${id}`));
  };
  const sourceItems = () =>
    Array.from(screen.getByTestId("access-sources").querySelectorAll("li")).map(
      (item) => item.textContent,
    );

  it("даёт доступ до момента отзыва и не даёт после него", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    await revoke("p6", "2026-03-05T12:00");
    await pick("Вера Лисицына", "Учёт");
    setField("evaluation-time", "2026-03-04T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(sourceItems()).toEqual(["Прямое разрешение"]);

    setField("evaluation-time", "2026-03-10T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("сразу не даёт доступ после отзыва по текущему моменту расчёта", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    await pick("Вера Лисицына", "Учёт");
    setField("evaluation-time", "2026-03-10T12:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    await revoke("p6", "");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("после отзыва прямого разрешения оставляет доступ через группу", async () => {
    renderApp();
    await grant("Анна Белова", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    await userEvent.setup().click(screen.getByTestId("permission-remove-p1"));
    await revoke("p6", "2026-03-05T12:00");
    await pick("Анна Белова", "Учёт");
    setField("evaluation-time", "2026-03-10T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(sourceItems()).toEqual(["Группа «Бухгалтерия»"]);
  });

  it("после отзыва одного из двух прямых временных оставляет доступ по второму в его срок", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-20T18:00");
    await revoke("p6", "2026-03-05T12:00");
    await pick("Вера Лисицына", "Учёт");
    setField("evaluation-time", "2026-03-10T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(sourceItems()).toEqual(["Прямое разрешение"]);

    setField("evaluation-time", "2026-03-20T18:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  });

  it("отзыв разрешения группы снимает доступ её участника после момента отзыва", async () => {
    renderApp();
    await grant("Группа «Поддержка»", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    await revoke("p6", "2026-03-05T12:00");
    await pick("Борис Каримов", "Учёт");
    setField("evaluation-time", "2026-03-04T12:00");

    expect(sourceItems()).toEqual(["Группа «Поддержка»"]);

    setField("evaluation-time", "2026-03-06T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("удаление разрешения рядом с отозванным сохраняет остальные источники", async () => {
    renderApp();
    await grant("Анна Белова", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    await revoke("p6", "2026-03-05T12:00");
    await userEvent.setup().click(screen.getByTestId("permission-remove-p1"));
    await pick("Анна Белова", "Учёт");
    setField("evaluation-time", "2026-03-04T12:00");

    expect(screen.queryByTestId("permission-item-p1")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(sourceItems()).toEqual(["Прямое разрешение", "Группа «Бухгалтерия»"]);
  });
});

describe("объяснение доступа", () => {
  const explanationTitle = () => screen.queryByRole("heading", { name: "Объяснение" });

  it("показывает контейнер объяснения под ответом и источниками, а заголовок вне его", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");

    const container = screen.getByTestId("access-explanation");
    for (const testId of ["access-result", "access-sources"]) {
      expect(
        screen.getByTestId(testId).compareDocumentPosition(container) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    expect(explanationTitle()).toBeInTheDocument();
    expect(container).not.toContainElement(explanationTitle());
  });

  it("не показывает объяснение, пока не выбран сотрудник или сервис", async () => {
    renderApp();
    const events = userEvent.setup();
    const expectNoExplanation = () => {
      expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
      expect(explanationTitle()).not.toBeInTheDocument();
    };
    expectNoExplanation();

    await events.selectOptions(screen.getByTestId("user-select"), "Анна Белова");
    expectNoExplanation();

    await events.selectOptions(screen.getByTestId("user-select"), "Не выбран");
    await events.selectOptions(screen.getByTestId("service-select"), "Учёт");
    expectNoExplanation();
  });

  it("убирает объяснение, когда фильтр по группе сбросил сотрудника", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");
    expect(screen.getByTestId("access-explanation")).toBeInTheDocument();
    await userEvent.setup().selectOptions(screen.getByTestId("group-filter"), "Разработка");

    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
    expect(explanationTitle()).not.toBeInTheDocument();
  });

  const explanationItems = () =>
    within(screen.getByTestId("access-explanation"))
      .queryAllByTestId(/^explanation-item-/)
      .map((item) => [item.dataset.testid, item.textContent]);

  it("показывает по строке на прямое и групповое разрешение пары", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");

    expect(explanationItems()).toEqual([
      ["explanation-item-p1", "Прямое разрешение — действует"],
      ["explanation-item-p2", "Группа «Бухгалтерия» — действует"],
    ]);
  });

  it("показывает разрешения всех групп сотрудника", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        users: seedConfig.users.map((user) =>
          user.id === "anna" ? { ...user, groupIds: ["accounting", "support"] } : user,
        ),
        permissions: [
          ...seedConfig.permissions,
          { id: "t1", subject: { type: "group", id: "support" }, serviceId: "ledger", ...march },
        ],
      }),
    );
    renderApp();
    await pick("Анна Белова", "Учёт");
    setEvaluationTime("2026-04-01T12:00");

    expect(explanationItems()).toEqual([
      ["explanation-item-p1", "Прямое разрешение — действует"],
      ["explanation-item-p2", "Группа «Бухгалтерия» — действует"],
      ["explanation-item-t1", "Группа «Поддержка» — истекло"],
    ]);
  });

  const grantForMarch = async (subject: string, service: string) => {
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), subject);
    await events.selectOptions(screen.getByTestId("permission-service-select"), service);
    fireEvent.change(screen.getByTestId("permission-starts-at"), {
      target: { value: march.startsAt },
    });
    fireEvent.change(screen.getByTestId("permission-expires-at"), {
      target: { value: march.expiresAt },
    });
    await events.click(screen.getByTestId("permission-add"));
  };
  const revokeP6 = async () => {
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-03-05T12:00" },
    });
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
  };

  it("меняет состояние строки вместе с моментом расчёта без перезагрузки", async () => {
    renderApp();
    await grantForMarch("Вера Лисицына", "Учёт");
    await pick("Вера Лисицына", "Учёт");
    const container = screen.getByTestId("access-explanation");

    for (const [moment, status, text] of [
      ["2026-02-28T12:00", "pending", "Прямое разрешение — ещё не началось"],
      ["2026-03-10T12:00", "active", "Прямое разрешение — действует"],
      ["2026-03-15T18:00", "expired", "Прямое разрешение — истекло"],
    ]) {
      setEvaluationTime(moment);

      expect(screen.getByTestId("access-explanation")).toBe(container);
      expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", status);
      expect(screen.getByTestId("explanation-item-p6").textContent).toBe(text);
    }
  });

  it("оставляет отозванное прямое разрешение в объяснении", async () => {
    renderApp();
    await grantForMarch("Вера Лисицына", "Учёт");
    await revokeP6();
    await pick("Вера Лисицына", "Учёт");

    for (const [moment, status, text, answer] of [
      ["2026-03-04T12:00", "active", "Прямое разрешение — действует", "Доступ есть"],
      ["2026-03-05T12:00", "revoked", "Прямое разрешение — отозвано", "Доступа нет"],
      ["2026-03-15T18:00", "expired", "Прямое разрешение — истекло", "Доступа нет"],
    ]) {
      setEvaluationTime(moment);

      expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", status);
      expect(screen.getByTestId("explanation-item-p6").textContent).toBe(text);
      expect(screen.getByTestId("access-result")).toHaveTextContent(answer);
    }
  });

  it("оставляет отозванное разрешение группы в объяснении", async () => {
    renderApp();
    await grantForMarch("Группа «Поддержка»", "Учёт");
    await revokeP6();
    await pick("Борис Каримов", "Учёт");
    setEvaluationTime("2026-03-10T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    const item = screen.getByTestId("explanation-item-p6");
    expect(item).toHaveAttribute("data-status", "revoked");
    expect(item.textContent).toBe("Группа «Поддержка» — отозвано");
  });

  it("показывает отозванное прямое рядом с действующим разрешением группы", async () => {
    renderApp();
    await grantForMarch("Анна Белова", "Учёт");
    await userEvent.setup().click(screen.getByTestId("permission-remove-p1"));
    await revokeP6();
    await pick("Анна Белова", "Учёт");
    setEvaluationTime("2026-03-10T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    const sources = screen.getByTestId("access-sources").querySelectorAll("li");
    expect(Array.from(sources, (item) => item.textContent)).toEqual(["Группа «Бухгалтерия»"]);
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "revoked");
    expect(screen.getByTestId("explanation-item-p2")).toHaveAttribute("data-status", "active");
  });

  it("показывает столько действующих строк, сколько источников доступа", async () => {
    renderApp();
    await grantForMarch("Борис Каримов", "Репозиторий");
    await pick("Борис Каримов", "Репозиторий");
    const expectActive = (count: number, answer: string) => {
      const active = screen
        .queryAllByTestId(/^explanation-item-/)
        .filter((item) => item.dataset.status === "active");
      expect(active).toHaveLength(count);
      const sources = screen.queryByTestId("access-sources");
      expect(sources?.querySelectorAll("li").length ?? 0).toBe(count);
      expect(screen.getByTestId("access-result")).toHaveTextContent(answer);
    };

    setEvaluationTime("2026-03-10T12:00");
    expectActive(2, "Доступ есть");

    setEvaluationTime("2026-03-20T12:00");
    expectActive(1, "Доступ есть");

    await userEvent.setup().click(screen.getByTestId("permission-remove-p3"));
    expectActive(0, "Доступа нет");
  });

  it("сообщает, что разрешений для пары нет", async () => {
    renderApp();
    await pick("Вера Лисицына", "Учёт");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.getByTestId("access-explanation").textContent).toBe(
      "Разрешений для этой пары нет",
    );
    expect(explanationItems()).toEqual([]);
  });

  it("без момента расчёта просит указать его и не показывает строк", async () => {
    renderApp();
    setEvaluationTime("");

    for (const [user, service] of [
      ["Борис Каримов", "Репозиторий"],
      ["Вера Лисицына", "Учёт"],
    ]) {
      await pick(user, service);

      expect(screen.getByTestId("access-explanation").textContent).toBe("Укажите момент расчёта");
      expect(explanationItems()).toEqual([]);
    }
  });
});

describe("выбор и объяснение после импорта", () => {
  const applyImport = async (text: string) => {
    const file = new File([text], "config.json", { type: "application/json" });
    await userEvent.setup().upload(screen.getByTestId("import-input"), file);
    await userEvent.setup().click(await screen.findByTestId("import-confirm"));
    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
  };
  const expectNothingSelected = () => {
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    expect(screen.queryByTestId("access-explanation")).not.toBeInTheDocument();
  };

  it("не считает выбранным сотрудника, которого нет в файле, и восстанавливает выбор с ним", async () => {
    renderApp();
    await pick("Борис Каримов", "Репозиторий");
    await applyImport(
      exportConfig({
        ...seedConfig,
        users: seedConfig.users.filter(({ id }) => id !== "boris"),
        permissions: seedConfig.permissions.filter(({ subject }) => subject.id !== "boris"),
      }),
    );

    await waitFor(() => expect(selectedLabel("user-select")).toBe("Не выбран"));
    expectNothingSelected();

    await applyImport(exportConfig(seedConfig));

    await waitFor(() => expect(selectedLabel("user-select")).toBe("Борис Каримов"));
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });

  it("не считает выбранным сервис, которого нет в файле, и восстанавливает выбор с ним", async () => {
    renderApp();
    await pick("Борис Каримов", "Репозиторий");
    await applyImport(
      exportConfig({
        ...seedConfig,
        services: seedConfig.services.filter(({ id }) => id !== "repository"),
        permissions: seedConfig.permissions.filter(({ serviceId }) => serviceId !== "repository"),
      }),
    );

    await waitFor(() => expect(selectedLabel("service-select")).toBe("Не выбран"));
    expectNothingSelected();

    await applyImport(exportConfig(seedConfig));

    await waitFor(() => expect(selectedLabel("service-select")).toBe("Репозиторий"));
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });

  it("не считает выбранным сотрудника, который после импорта не входит в группу фильтра", async () => {
    renderApp();
    await userEvent.setup().selectOptions(screen.getByTestId("group-filter"), "Поддержка");
    await pick("Борис Каримов", "Репозиторий");
    await applyImport(
      exportConfig({
        ...seedConfig,
        users: seedConfig.users.map((user) =>
          user.id === "boris" ? { ...user, groupIds: ["development"] } : user,
        ),
      }),
    );

    await waitFor(() => expect(selectedLabel("user-select")).toBe("Не выбран"));
    expectNothingSelected();
  });

  it("показывает все разрешения из файла прежнего формата действующими на любой момент", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      exportConfig({
        ...seedConfig,
        permissions: seedConfig.permissions.map((permission) => ({
          ...permission,
          expiresAt: "2000-01-01T00:00",
        })),
      }),
    );
    renderApp();
    await pick("Анна Белова", "Учёт");
    expect(screen.getByTestId("explanation-item-p1")).toHaveAttribute("data-status", "expired");
    const legacy = {
      version: 1,
      users: seedConfig.users,
      groups: seedConfig.groups,
      services: seedConfig.services,
      permissions: seedConfig.permissions.map(({ id, subject, serviceId }) => ({
        id,
        subject,
        serviceId,
      })),
    };
    await applyImport(JSON.stringify(legacy));

    for (const { user, service, ids } of [
      { user: "Анна Белова", service: "Учёт", ids: ["p1", "p2"] },
      { user: "Борис Каримов", service: "Репозиторий", ids: ["p3"] },
      { user: "Вера Лисицына", service: "Репозиторий", ids: ["p4"] },
      { user: "Борис Каримов", service: "Почта", ids: ["p5"] },
    ]) {
      await pick(user, service);
      for (const moment of ["2000-01-01T00:00", "2099-12-31T23:59"]) {
        setEvaluationTime(moment);

        const items = screen.getAllByTestId(/^explanation-item-/);
        expect(items.map((item) => item.dataset.testid)).toEqual(
          ids.map((id) => `explanation-item-${id}`),
        );
        for (const item of items) {
          expect(item).toHaveAttribute("data-status", "active");
          expect(item).toHaveTextContent("действует");
        }
      }
    }
  });

  const pickBorisInSupport = async () => {
    await userEvent.setup().selectOptions(screen.getByTestId("group-filter"), "Поддержка");
    await pick("Борис Каримов", "Репозиторий");
  };
  const withoutGroups = exportConfig({
    ...seedConfig,
    users: seedConfig.users.map((user) => ({ ...user, groupIds: [] })),
    groups: [],
    permissions: seedConfig.permissions.filter(({ subject }) => subject.type === "user"),
  });

  it("без группы фильтра показывает всех сотрудников и сохраняет ответ с объяснением", async () => {
    renderApp();
    await pickBorisInSupport();
    await applyImport(withoutGroups);

    await waitFor(() => expect(selectedLabel("group-filter")).toBe("Все группы"));
    expect(optionLabels("user-select")).toEqual([
      "Не выбран",
      "Анна Белова",
      "Борис Каримов",
      "Вера Лисицына",
    ]);
    expect(selectedLabel("user-select")).toBe("Борис Каримов");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("explanation-item-p3")).toHaveAttribute("data-status", "active");
  });

  it("восстанавливает фильтр, когда его группа вернулась в конфигурацию", async () => {
    renderApp();
    await pickBorisInSupport();
    await applyImport(withoutGroups);
    await waitFor(() => expect(selectedLabel("group-filter")).toBe("Все группы"));
    await applyImport(exportConfig(seedConfig));

    await waitFor(() => expect(selectedLabel("group-filter")).toBe("Поддержка"));
    expect(optionLabels("user-select")).toEqual(["Не выбран", "Борис Каримов"]);
  });
});
