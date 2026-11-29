import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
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

const pickAccess = async (user: string, service: string) => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), user);
  await events.selectOptions(screen.getByTestId("service-select"), service);
};

const upload = async (text: string) => {
  const file = new File([text], "config.json", { type: "application/json" });
  await userEvent.setup().upload(screen.getByTestId("import-input"), file);
};

/** Загружает корректный файл и подтверждает импорт в предпросмотре. */
const applyImport = async (text: string) => {
  await upload(text);
  await userEvent.setup().click(await screen.findByTestId("import-confirm"));
};

describe("редактирование разрешений", () => {
  it("показывает все разрешения конфигурации", () => {
    renderApp();

    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
    expect(screen.getByTestId("permission-item-p3")).toHaveTextContent("Борис Каримов");
    expect(screen.getByTestId("permission-item-p3")).toHaveTextContent("Репозиторий");
  });

  it("добавляет разрешение, и расчёт сразу его учитывает", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "Вера Лисицына");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    await events.click(screen.getByTestId("permission-add"));
    await pickAccess("Вера Лисицына", "Учёт");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });

  it("сообщает о повторной выдаче и не создаёт дубль", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "Анна Белова");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    await events.click(screen.getByTestId("permission-add"));

    expect(screen.getByTestId("permission-message")).toHaveTextContent("уже выдано");
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
  });

  it("отзыв одного разрешения сохраняет независимый источник доступа", async () => {
    renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p1"));
    await pickAccess("Анна Белова", "Учёт");

    expect(screen.queryByTestId("permission-item-p1")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
    expect(screen.getByTestId("access-sources")).not.toHaveTextContent("Прямое разрешение");
  });

  it("изменения переживают перезагрузку страницы", async () => {
    const first = renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p3"));
    first.unmount();
    renderApp();

    expect(screen.queryByTestId("permission-item-p3")).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(4);
  });
});

describe("импорт конфигурации", () => {
  const imported = {
    ...seedConfig,
    permissions: [seedConfig.permissions[4]],
  };

  it("заменяет конфигурацию целиком и сохраняет её в браузере", async () => {
    renderApp();
    await applyImport(exportConfig(imported));
    await screen.findByTestId("import-status");

    const items = screen.getAllByTestId(/^permission-item-/);
    expect(items).toHaveLength(1);
    expect(within(items[0]).getByText(/Поддержка/)).toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exportConfig(imported));
  });

  it("отвергает некорректный файл, показывает причину и не меняет конфигурацию", async () => {
    renderApp();
    const broken = JSON.parse(exportConfig(seedConfig));
    broken.permissions[0].serviceId = "vault";
    await upload(JSON.stringify(broken));

    expect(await screen.findByTestId("import-error")).toHaveTextContent(
      "permissions[0]: нет сервиса «vault»",
    );
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("после ошибки следующий корректный файл принимается и сообщение об ошибке уходит", async () => {
    renderApp();
    await upload("{oops");
    await screen.findByTestId("import-error");
    await upload(exportConfig(imported));

    expect(await screen.findByTestId("import-preview")).toBeInTheDocument();
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByTestId("import-confirm"));
    await screen.findByTestId("import-status");
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  });
});

describe("экспорт конфигурации", () => {
  it("отдаёт текущую конфигурацию для скачивания в формате файла импорта", async () => {
    renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p5"));

    const href = screen.getByTestId("export-link").getAttribute("href") ?? "";
    const expected = {
      ...seedConfig,
      permissions: seedConfig.permissions.slice(0, 4),
    };
    expect(decodeURIComponent(href)).toBe(
      `data:application/json;charset=utf-8,${exportConfig(expected)}`,
    );
    expect(screen.getByTestId("export-link")).toHaveAttribute(
      "download",
      "access-policy-config.json",
    );
  });
});

const grant = async (subject: string, service: string, startsAt = "", expiresAt = "") => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("permission-subject-select"), subject);
  await events.selectOptions(screen.getByTestId("permission-service-select"), service);
  fireEvent.change(screen.getByTestId("permission-starts-at"), { target: { value: startsAt } });
  fireEvent.change(screen.getByTestId("permission-expires-at"), { target: { value: expiresAt } });
  await events.click(screen.getByTestId("permission-add"));
};

const savedPermissions = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null").permissions;

describe("выдача временного разрешения", () => {
  it("показывает пустые поля начала и окончания срока типа datetime-local", () => {
    renderApp();

    for (const testId of ["permission-starts-at", "permission-expires-at"]) {
      const field = screen.getByTestId(testId) as HTMLInputElement;
      expect(field.type).toBe("datetime-local");
      expect(field.value).toBe("");
    }
  });

  it("выдаёт сотруднику разрешение на срок и сохраняет границы", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
    expect(screen.getByTestId("permission-item-p6")).toBeInTheDocument();
    expect(savedPermissions().at(-1)).toEqual({
      id: "p6",
      subject: { type: "user", id: "vera" },
      serviceId: "ledger",
      startsAt: "2026-03-01T09:00",
      expiresAt: "2026-03-15T18:00",
    });
  });

  it("выдаёт группе разрешение на срок", async () => {
    renderApp();
    await grant("Группа «Поддержка»", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
    expect(savedPermissions().at(-1).subject).toEqual({ type: "group", id: "support" });
  });

  it("без интервала выдаёт постоянное разрешение", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт");

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
    expect(savedPermissions().at(-1)).not.toHaveProperty("startsAt");
    expect(savedPermissions().at(-1)).not.toHaveProperty("expiresAt");
  });

  it("с одним окончанием выдаёт разрешение только с этой границей", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "", "2026-03-15T18:00");

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
    expect(savedPermissions().at(-1)).not.toHaveProperty("startsAt");
    expect(savedPermissions().at(-1).expiresAt).toBe("2026-03-15T18:00");
  });
});

describe("проверка интервала и дубликата при выдаче", () => {
  const items = () => screen.getAllByTestId(/^permission-item-/);

  it("отказывает, когда начало позже окончания", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-15T18:00", "2026-03-01T09:00");

    expect(screen.getByTestId("permission-message")).toHaveTextContent(
      "Начало срока должно быть раньше окончания",
    );
    expect(items()).toHaveLength(seedConfig.permissions.length);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("отказывает, когда начало совпадает с окончанием", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-01T09:00");

    expect(screen.getByTestId("permission-message")).toHaveTextContent(
      "Начало срока должно быть раньше окончания",
    );
    expect(items()).toHaveLength(seedConfig.permissions.length);
  });

  it("выдаёт временное разрешение рядом с постоянным без ответа о дубликате", async () => {
    renderApp();
    await grant("Борис Каримов", "Репозиторий", "2026-03-01T09:00", "2026-03-15T18:00");

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
    expect(items()).toHaveLength(seedConfig.permissions.length + 1);
  });

  it("сообщает о повторе того же временного разрешения", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    await userEvent.setup().click(screen.getByTestId("permission-add"));

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Это разрешение уже выдано");
    expect(items()).toHaveLength(seedConfig.permissions.length + 1);
  });

  it("выдаёт как новое разрешение тому же получателю с другим интервалом", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    fireEvent.change(screen.getByTestId("permission-expires-at"), {
      target: { value: "2026-03-20T18:00" },
    });
    await userEvent.setup().click(screen.getByTestId("permission-add"));

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
    expect(items()).toHaveLength(seedConfig.permissions.length + 2);
  });

  it("сообщает о повторе постоянного разрешения с пустыми полями интервала", async () => {
    renderApp();
    await grant("Анна Белова", "Учёт");

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Это разрешение уже выдано");
    expect(items()).toHaveLength(seedConfig.permissions.length);
  });

  it("оставляет прежние записи, пользователей, группы и сервисы равными прежним", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    expect(saved.permissions).toHaveLength(seedConfig.permissions.length + 1);
    expect(saved.permissions.slice(0, 5)).toEqual(seedConfig.permissions);
    expect(saved.users).toEqual(seedConfig.users);
    expect(saved.groups).toEqual(seedConfig.groups);
    expect(saved.services).toEqual(seedConfig.services);
  });

  it("не сбрасывает поля формы после выдачи", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");

    const selected = (testId: string) => {
      const select = screen.getByTestId(testId) as HTMLSelectElement;
      return select.options[select.selectedIndex]?.textContent;
    };
    expect(selected("permission-subject-select")).toBe("Вера Лисицына");
    expect(selected("permission-service-select")).toBe("Учёт");
    expect(screen.getByTestId("permission-starts-at")).toHaveValue("2026-03-01T09:00");
    expect(screen.getByTestId("permission-expires-at")).toHaveValue("2026-03-15T18:00");
  });
});

describe("срок в списке разрешений", () => {
  it("показывает начало и окончание временного разрешения", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");

    expect(
      within(screen.getByTestId("permission-item-p6")).getByText(
        "Вера Лисицына: Учёт, с 2026-03-01 09:00 до 2026-03-15 18:00",
      ),
    ).toBeInTheDocument();
  });

  it("показывает единственную границу", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "", "2026-03-15T18:00");

    expect(
      within(screen.getByTestId("permission-item-p6")).getByText(
        "Вера Лисицына: Учёт, до 2026-03-15 18:00",
      ),
    ).toBeInTheDocument();
  });

  it("не показывает срок у постоянного разрешения", () => {
    renderApp();

    expect(
      within(screen.getByTestId("permission-item-p3")).getByText("Борис Каримов: Репозиторий"),
    ).toBeInTheDocument();
  });
});

describe("отзыв временного разрешения", () => {
  const setEvaluationTime = (value: string) =>
    fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });

  it("удаляет временное разрешение и сохраняет постоянный источник", async () => {
    renderApp();
    await grant("Борис Каримов", "Репозиторий", "2026-03-01T09:00", "2026-03-15T18:00");
    await userEvent.setup().click(screen.getByTestId("permission-remove-p6"));
    await pickAccess("Борис Каримов", "Репозиторий");
    setEvaluationTime("2026-03-10T12:00");

    expect(screen.queryByTestId("permission-item-p6")).not.toBeInTheDocument();
    expect(screen.getByTestId("permission-item-p3")).toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    const sources = screen.getByTestId("access-sources").querySelectorAll("li");
    expect(sources).toHaveLength(1);
    expect(sources[0]).toHaveTextContent("Прямое разрешение");
  });

  it("после удаления постоянного оставляет доступ по временному только внутри срока", async () => {
    renderApp();
    await grant("Борис Каримов", "Репозиторий", "2026-03-01T09:00", "2026-03-15T18:00");
    await userEvent.setup().click(screen.getByTestId("permission-remove-p3"));
    await pickAccess("Борис Каримов", "Репозиторий");
    setEvaluationTime("2026-03-10T12:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    setEvaluationTime("2026-03-20T12:00");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  });

  it("выдаёт постоянное разрешение прежним способом, не трогая поля срока", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "Вера Лисицына");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    await events.click(screen.getByTestId("permission-add"));
    await pickAccess("Вера Лисицына", "Учёт");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });
});

describe("импорт файлов с интервалами и без них", () => {
  it("отвергает файл с несуществующей датой и не меняет конфигурацию", async () => {
    renderApp();
    const broken = JSON.parse(exportConfig(seedConfig));
    broken.permissions[0].startsAt = "2026-02-30T09:00";
    await upload(JSON.stringify(broken));

    expect(await screen.findByTestId("import-error")).toHaveTextContent(
      "permissions[0]: поле startsAt должно иметь вид ГГГГ-ММ-ДДTЧЧ:ММ",
    );
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("принимает файл прежнего формата и считает доступ на любой момент как раньше", async () => {
    renderApp();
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

    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    await pickAccess("Анна Белова", "Учёт");
    for (const moment of ["2000-01-01T00:00", "2099-12-31T23:59"]) {
      fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value: moment } });

      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
      expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
      expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
    }
  });
});

describe("кнопка и поле досрочного отзыва", () => {
  it("показывает кнопку отзыва у временного разрешения", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");

    expect(
      within(screen.getByTestId("permission-item-p6")).getByTestId("permission-revoke-p6"),
    ).toBeInTheDocument();
  });

  it("показывает кнопку отзыва у разрешения с одной границей", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "", "2026-03-15T18:00");

    expect(
      within(screen.getByTestId("permission-item-p6")).getByTestId("permission-revoke-p6"),
    ).toBeInTheDocument();
  });

  it("не показывает кнопок отзыва у постоянных разрешений", () => {
    renderApp();

    expect(screen.queryAllByTestId(/^permission-revoke-/)).toHaveLength(0);
    for (const id of ["p1", "p2", "p3", "p4", "p5"]) {
      expect(
        within(screen.getByTestId(`permission-item-${id}`)).getByTestId(`permission-remove-${id}`),
      ).toBeInTheDocument();
    }
  });

  it("показывает одно пустое поле момента отзыва типа datetime-local", () => {
    renderApp();

    const fields = screen.getAllByTestId("permission-revoked-at") as HTMLInputElement[];
    expect(fields).toHaveLength(1);
    expect(fields[0].type).toBe("datetime-local");
    expect(fields[0].value).toBe("");
  });
});

describe("досрочный отзыв разрешения", () => {
  const setRevokedAt = (value: string) =>
    fireEvent.change(screen.getByTestId("permission-revoked-at"), { target: { value } });
  const setEvaluationTime = (value: string) =>
    fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });
  const grantVera = () => grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
  const revoke = (id: string) =>
    userEvent.setup().click(screen.getByTestId(`permission-revoke-${id}`));
  const savedP6 = () => savedPermissions().find(({ id }: { id: string }) => id === "p6");

  it("отзывает с момента из поля, оставляет запись и убирает кнопку отзыва", async () => {
    renderApp();
    await grantVera();
    setRevokedAt("2026-03-05T12:00");
    await revoke("p6");

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение отозвано");
    expect(screen.getByTestId("permission-item-p6")).toBeInTheDocument();
    expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
    expect(savedP6().revokedAt).toBe("2026-03-05T12:00");
  });

  it("не сбрасывает поле момента отзыва после отзыва", async () => {
    renderApp();
    await grantVera();
    setRevokedAt("2026-03-05T12:00");
    await revoke("p6");

    expect(screen.getByTestId("permission-revoked-at")).toHaveValue("2026-03-05T12:00");
  });

  it("при пустом поле отзывает с момента расчёта", async () => {
    renderApp();
    await grantVera();
    setEvaluationTime("2026-03-07T10:00");
    await revoke("p6");

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение отозвано");
    expect(savedP6().revokedAt).toBe("2026-03-07T10:00");
  });

  it("просит указать момент, когда пусты оба поля, и ничего не меняет", async () => {
    renderApp();
    await grantVera();
    setEvaluationTime("");
    await revoke("p6");

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Укажите момент отзыва");
    expect(screen.getByTestId("permission-revoke-p6")).toBeInTheDocument();
    expect(savedP6()).not.toHaveProperty("revokedAt");
  });

  it("отказывает в отзыве в момент окончания срока", async () => {
    renderApp();
    await grantVera();
    setRevokedAt("2026-03-15T18:00");
    await revoke("p6");

    expect(screen.getByTestId("permission-message")).toHaveTextContent(
      "Момент отзыва должен быть раньше окончания срока",
    );
    expect(screen.getByTestId("permission-revoke-p6")).toBeInTheDocument();
    expect(savedP6()).not.toHaveProperty("revokedAt");
  });

  it("отказывает в отзыве по моменту расчёта после окончания срока", async () => {
    renderApp();
    await grantVera();
    setEvaluationTime("2026-03-20T12:00");
    await revoke("p6");

    expect(screen.getByTestId("permission-message")).toHaveTextContent(
      "Момент отзыва должен быть раньше окончания срока",
    );
    expect(savedP6()).not.toHaveProperty("revokedAt");
  });

  it("принимает отзыв раньше начала срока", async () => {
    renderApp();
    await grantVera();
    setRevokedAt("2026-02-20T09:00");
    await revoke("p6");

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение отозвано");
    expect(savedP6().revokedAt).toBe("2026-02-20T09:00");
  });

  it("при отзыве оставляет прежние записи, пользователей, группы и сервисы равными прежним", async () => {
    renderApp();
    await grantVera();
    setRevokedAt("2026-03-05T12:00");
    await revoke("p6");

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    expect(saved.permissions).toHaveLength(6);
    expect(saved.permissions.slice(0, 5)).toEqual(seedConfig.permissions);
    expect(saved.permissions[5]).toEqual({
      id: "p6",
      subject: { type: "user", id: "vera" },
      serviceId: "ledger",
      startsAt: "2026-03-01T09:00",
      expiresAt: "2026-03-15T18:00",
      revokedAt: "2026-03-05T12:00",
    });
    expect(saved.users).toEqual(seedConfig.users);
    expect(saved.groups).toEqual(seedConfig.groups);
    expect(saved.services).toEqual(seedConfig.services);
  });
});

describe("отозванное разрешение в списке и при повторной выдаче", () => {
  const revokeP6 = async () => {
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-03-05T12:00" },
    });
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
  };

  it("показывает момент отзыва в строке списка", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    await revokeP6();

    expect(
      within(screen.getByTestId("permission-item-p6")).getByText(
        "Вера Лисицына: Учёт, с 2026-03-01 09:00 до 2026-03-15 18:00, отозвано 2026-03-05 12:00",
      ),
    ).toBeInTheDocument();
  });

  it("после отзыва выдаёт то же разрешение заново как новую запись", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    await revokeP6();
    await userEvent.setup().click(screen.getByTestId("permission-add"));

    expect(screen.getByTestId("permission-message")).toHaveTextContent("Разрешение выдано");
    expect(screen.getByTestId("permission-item-p7")).toBeInTheDocument();
    const [p6, p7] = savedPermissions().slice(5);
    expect(p7).not.toHaveProperty("revokedAt");
    expect(p6.revokedAt).toBe("2026-03-05T12:00");
  });
});

describe("импорт файлов с отзывом и без него", () => {
  it("отвергает файл с отзывом у постоянного разрешения и не меняет конфигурацию", async () => {
    renderApp();
    const broken = JSON.parse(exportConfig(seedConfig));
    broken.permissions[0].revokedAt = "2026-03-05T12:00";
    await upload(JSON.stringify(broken));

    expect(await screen.findByTestId("import-error")).toHaveTextContent(
      "permissions[0]: момент отзыва допустим только у разрешения со сроком",
    );
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("после импорта прежнего файла не показывает кнопок отзыва", async () => {
    renderApp();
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

    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(screen.queryAllByTestId(/^permission-revoke-/)).toHaveLength(0);
    for (const id of ["p1", "p2", "p3", "p4", "p5"]) {
      expect(
        within(screen.getByTestId(`permission-item-${id}`)).getByTestId(`permission-remove-${id}`),
      ).toBeInTheDocument();
    }
  });

  const setField = (testId: string, value: string) =>
    fireEvent.change(screen.getByTestId(testId), { target: { value } });
  const downloadExport = () => {
    const href = screen.getByTestId("export-link").getAttribute("href") ?? "";
    return decodeURIComponent(href.slice(href.indexOf(",") + 1));
  };
  const revokeP6 = async () => {
    setField("permission-revoked-at", "2026-03-08T12:00");
    await userEvent.setup().click(screen.getByTestId("permission-revoke-p6"));
  };
  /** Выдаёт Вере доступ, выбирает пару и момент внутри срока и отдаёт скачанный файл. */
  const grantAndDownload = async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    await pickAccess("Вера Лисицына", "Учёт");
    setField("evaluation-time", "2026-03-10T12:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    return downloadExport();
  };

  it("не возвращает отозванный доступ при импорте файла, сохранённого до отзыва", async () => {
    const savedFile = await grantAndDownload();
    await revokeP6();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");

    await applyImport(savedFile);
    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");

    expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-10T12:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
    expect(savedPermissions().at(-1).revokedAt).toBe("2026-03-08T12:00");
    setField("evaluation-time", "2026-03-07T12:00");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });

  it("оставляет доступ при импорте того же файла без отзыва", async () => {
    const savedFile = await grantAndDownload();

    await applyImport(savedFile);
    await screen.findByTestId("import-status");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.queryByTestId("import-kept-revocations")).not.toBeInTheDocument();
  });

  it("не учитывает отзыв записи, удалённой до импорта", async () => {
    const savedFile = await grantAndDownload();
    await revokeP6();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p6"));
    await upload(savedFile);

    expect(await screen.findByTestId("import-preview-added-p6")).toBeInTheDocument();
    expect(screen.queryByTestId("import-preview-kept-p6")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");

    await userEvent.setup().click(screen.getByTestId("import-confirm"));
    await screen.findByTestId("import-status");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.queryByTestId("import-kept-revocations")).not.toBeInTheDocument();
  });

  it("сохраняет отзыв, сделанный, пока файл импорта ещё читается", async () => {
    renderApp();
    await grant("Вера Лисицына", "Учёт", "2026-03-01T09:00", "2026-03-15T18:00");
    const savedFile = localStorage.getItem(STORAGE_KEY) ?? "";
    let finishReading: (text: string) => void = () => {};
    const file = new File([savedFile], "config.json", { type: "application/json" });
    file.text = () => new Promise((resolve) => (finishReading = resolve));
    await userEvent.setup().upload(screen.getByTestId("import-input"), file);

    await revokeP6();
    finishReading(savedFile);
    expect(await screen.findByTestId("import-preview-kept-p6")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByTestId("import-confirm"));
    await screen.findByTestId("import-status");

    expect(savedPermissions().at(-1).revokedAt).toBe("2026-03-08T12:00");
    expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
  });

  it("показывает число сохранённых отзывов", async () => {
    const savedFile = await grantAndDownload();
    await revokeP6();
    await applyImport(savedFile);

    expect(await screen.findByTestId("import-status")).toHaveTextContent(/^Конфигурация заменена$/);
    expect(screen.getByTestId("import-kept-revocations")).toHaveTextContent(
      /^Сохранено отзывов: 1$/,
    );
  });

  it("убирает число сохранённых отзывов, когда сохранять нечего", async () => {
    const savedFile = await grantAndDownload();
    await revokeP6();
    await applyImport(savedFile);
    await screen.findByTestId("import-kept-revocations");

    await applyImport(downloadExport());
    await waitFor(() =>
      expect(screen.queryByTestId("import-kept-revocations")).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
  });

  it("убирает число сохранённых отзывов после отвергнутого файла", async () => {
    const savedFile = await grantAndDownload();
    await revokeP6();
    await applyImport(savedFile);
    await screen.findByTestId("import-kept-revocations");
    const saved = localStorage.getItem(STORAGE_KEY);

    await upload("{oops");
    expect(await screen.findByTestId("import-error")).toBeInTheDocument();
    expect(screen.queryByTestId("import-kept-revocations")).not.toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  });
});
