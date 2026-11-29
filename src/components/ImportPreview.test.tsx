import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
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

const upload = async (text: string) => {
  const file = new File([text], "config.json", { type: "application/json" });
  await userEvent.setup().upload(screen.getByTestId("import-input"), file);
};

/** Загружает корректный файл и отдаёт открытый предпросмотр. */
const openPreview = async (text: string) => {
  await upload(text);
  return screen.findByTestId("import-preview");
};

const setField = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), { target: { value } });

const pickAccess = async (user: string, service: string) => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), user);
  await events.selectOptions(screen.getByTestId("service-select"), service);
};

const click = (testId: string) => userEvent.setup().click(screen.getByTestId(testId));

/** Учебная конфигурация без единственного разрешения Бориса на «Репозиторий». */
const withoutP3 = {
  ...seedConfig,
  permissions: seedConfig.permissions.filter(({ id }) => id !== "p3"),
};

const downloadExport = () => {
  const href = screen.getByTestId("export-link").getAttribute("href") ?? "";
  return decodeURIComponent(href.slice(href.indexOf(",") + 1));
};

/** Всё, что не должны менять открытие и отмена предпросмотра. */
const observe = () => ({
  answer: screen.getByTestId("access-result").textContent,
  exported: downloadExport(),
  storage: Object.entries({ ...localStorage }),
});

/** Заполняет хранилище: выдача `p6` сохраняет конфигурацию, чужой ключ должен уцелеть. */
const fillStorage = async () => {
  localStorage.setItem("other-app", "чужое значение");
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("permission-subject-select"), "Вера Лисицына");
  await events.selectOptions(screen.getByTestId("permission-service-select"), "Почта");
  await events.click(screen.getByTestId("permission-add"));
};

/** Идентификаторы всех строк о разрешениях в порядке, не зависящем от порядка на экране. */
const permissionRows = () =>
  within(screen.getByTestId("import-preview"))
    .queryAllByTestId(/^import-preview-(added|removed|changed|kept)-/)
    .map((row) => row.dataset.testid)
    .toSorted();

/** Выдаёт Вере `p6` на «Учёт» с 1 по 15 марта, выбирает эту пару и момент внутри срока. */
const grantP6 = async () => {
  const events = userEvent.setup();
  setField("permission-starts-at", "2026-03-01T09:00");
  setField("permission-expires-at", "2026-03-15T18:00");
  await events.selectOptions(screen.getByTestId("permission-subject-select"), "Вера Лисицына");
  await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
  await events.click(screen.getByTestId("permission-add"));
  await pickAccess("Вера Лисицына", "Учёт");
  setField("evaluation-time", "2026-03-10T12:00");
};

const revokeP6 = async () => {
  setField("permission-revoked-at", "2026-03-08T12:00");
  await click("permission-revoke-p6");
};

const savedPermission = (id: string) =>
  JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}").permissions.find(
    (permission: { id: string }) => permission.id === id,
  );

describe("открытие предпросмотра", () => {
  it("после выбора корректного файла показывает предпросмотр с кнопками, а не статус", async () => {
    renderApp();
    const preview = await openPreview(exportConfig(seedConfig));

    expect(within(preview).getByTestId("import-confirm")).toBeInTheDocument();
    expect(within(preview).getByTestId("import-cancel")).toBeInTheDocument();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  });

  it.each([
    { storage: "пустом", prepare: async () => {}, keys: 0 },
    { storage: "заполненном", prepare: fillStorage, keys: 2 },
  ])(
    "не меняет ответ, экспорт и localStorage при $storage хранилище, в том числе после перезагрузки",
    async ({ prepare, keys }) => {
      const page = renderApp();
      await prepare();
      setField("evaluation-time", "2026-03-10T12:00");
      await pickAccess("Борис Каримов", "Репозиторий");
      const before = observe();
      expect(before.answer).toBe("Доступ есть");
      expect(before.storage).toHaveLength(keys);

      await openPreview(exportConfig(withoutP3));
      expect(observe()).toEqual(before);

      page.unmount();
      renderApp();
      setField("evaluation-time", "2026-03-10T12:00");
      await pickAccess("Борис Каримов", "Репозиторий");
      expect(observe()).toEqual(before);
      expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    },
  );
});

describe("подтверждение импорта", () => {
  it("применяет файл, закрывает предпросмотр и обновляет ответ", async () => {
    renderApp();
    await pickAccess("Борис Каримов", "Репозиторий");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    await openPreview(exportConfig(withoutP3));
    await click("import-confirm");

    expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
  });

  it("после применённого импорта новый файл снова открывает предпросмотр и убирает статус", async () => {
    renderApp();
    await openPreview(exportConfig(withoutP3));
    await click("import-confirm");
    expect(screen.getByTestId("import-status")).toBeInTheDocument();
    await openPreview(exportConfig(seedConfig));

    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  });
});

describe("отмена импорта", () => {
  it("закрывает предпросмотр без статуса и ничего не меняет", async () => {
    renderApp();
    await fillStorage();
    await pickAccess("Борис Каримов", "Репозиторий");
    const before = observe();
    expect(before.answer).toBe("Доступ есть");
    await openPreview(exportConfig(withoutP3));
    await click("import-cancel");

    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    expect(observe()).toEqual(before);
  });
});

describe("строки разрешений", () => {
  it("называет ровно появляющееся, исчезающее и изменённое, а результат равен файлу", async () => {
    renderApp();
    const file = JSON.parse(downloadExport());
    file.permissions[2].serviceId = "mail";
    await fillStorage();
    await click("permission-remove-p5");
    await openPreview(JSON.stringify(file));

    expect(permissionRows()).toEqual([
      "import-preview-added-p5",
      "import-preview-changed-p3",
      "import-preview-removed-p6",
    ]);
    await click("import-confirm");
    expect(JSON.parse(downloadExport())).toEqual(file);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "")).toEqual(file);
  });
});

describe("отзывы в строках предпросмотра", () => {
  it("показывает сохраняемый отзыв, и после подтверждения он остаётся в силе", async () => {
    renderApp();
    await grantP6();
    const savedFile = downloadExport();
    await revokeP6();
    await openPreview(savedFile);

    expect(permissionRows()).toEqual(["import-preview-kept-p6"]);
    expect(screen.getByTestId("import-preview-kept-p6")).toHaveTextContent("2026-03-08 12:00");
    expect(screen.queryByTestId("import-preview-empty")).not.toBeInTheDocument();

    await click("import-confirm");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.getByTestId("import-kept-revocations")).toHaveTextContent(
      /^Сохранено отзывов: 1$/,
    );
  });

  it("показывает и сохраняемый момент отзыва, и момент из файла", async () => {
    renderApp();
    await grantP6();
    const file = JSON.parse(downloadExport());
    file.permissions[5].revokedAt = "2026-03-12T12:00";
    await revokeP6();
    await openPreview(JSON.stringify(file));

    expect(permissionRows()).toEqual(["import-preview-kept-p6"]);
    const row = screen.getByTestId("import-preview-kept-p6");
    expect(row).toHaveTextContent("2026-03-08 12:00");
    expect(row).toHaveTextContent("2026-03-12 12:00");
  });

  it("предупреждает, что отзыв исчезающей записи не сохранится", async () => {
    renderApp();
    await grantP6();
    await revokeP6();
    await openPreview(exportConfig(withoutP3));

    expect(permissionRows()).toEqual(["import-preview-removed-p3", "import-preview-removed-p6"]);
    expect(screen.getByTestId("import-preview-removed-p6")).toHaveTextContent(
      "текущий отзыв не сохранится",
    );
    expect(screen.getByTestId("import-preview-removed-p3")).not.toHaveTextContent(
      "текущий отзыв не сохранится",
    );
  });

  it("предупреждает о потере отзыва при других условиях и применяет запись из файла", async () => {
    renderApp();
    await grantP6();
    const file = JSON.parse(downloadExport());
    file.permissions[5].serviceId = "mail";
    await revokeP6();
    await openPreview(JSON.stringify(file));

    expect(permissionRows()).toEqual(["import-preview-changed-p6"]);
    expect(screen.getByTestId("import-preview-changed-p6")).toHaveTextContent(
      "текущий отзыв не сохранится",
    );
    await click("import-confirm");
    expect(savedPermission("p6")).toEqual(file.permissions[5]);
  });
});

describe("содержимое строк разрешений", () => {
  const renamedMail = seedConfig.services.map((service) =>
    service.id === "mail" ? { ...service, name: "Новая почта" } : service,
  );

  it("показывает содержимое до и после с названиями из своей конфигурации", async () => {
    renderApp();
    await openPreview(
      exportConfig({
        ...seedConfig,
        // «Репозиторий» тоже переименован: название «до» не должно браться из файла.
        services: renamedMail.map((service) =>
          service.id === "repository" ? { ...service, name: "Код" } : service,
        ),
        permissions: seedConfig.permissions.map((permission) =>
          permission.id === "p3" ? { ...permission, serviceId: "mail" } : permission,
        ),
      }),
    );

    const row = screen.getByTestId("import-preview-changed-p3");
    expect(row).toHaveTextContent("p3");
    expect(row).toHaveTextContent("Борис Каримов: Репозиторий → Борис Каримов: Новая почта");
  });

  it("не считает переименование сервиса изменением разрешения", async () => {
    renderApp();
    await openPreview(
      exportConfig({
        ...seedConfig,
        services: seedConfig.services.map((service) =>
          service.id === "repository" ? { ...service, name: "Код" } : service,
        ),
      }),
    );

    expect(permissionRows()).toEqual([]);
  });

  it("называет исчезающее по текущей конфигурации, а новое по результату", async () => {
    renderApp();
    await openPreview(
      exportConfig({
        ...seedConfig,
        services: renamedMail,
        permissions: [
          ...seedConfig.permissions.slice(0, 4),
          {
            ...seedConfig.permissions[4],
            id: "p7",
            startsAt: "2026-03-01T09:00",
            expiresAt: "2026-03-15T18:00",
          },
        ],
      }),
    );

    const removed = screen.getByTestId("import-preview-removed-p5");
    expect(removed).toHaveTextContent("Группа «Поддержка»: Почта");
    expect(removed).not.toHaveTextContent("Новая почта");
    expect(removed).not.toHaveTextContent("текущий отзыв не сохранится");
    expect(screen.getByTestId("import-preview-added-p7")).toHaveTextContent(
      "Группа «Поддержка»: Новая почта, с 2026-03-01 09:00 до 2026-03-15 18:00",
    );
  });
});

describe("различия пользователей, групп и сервисов", () => {
  const directoryRows = () =>
    within(screen.getByTestId("import-preview-directory"))
      .getAllByRole("listitem")
      .map((row) => row.textContent);

  it("показывает переход сотрудника в другую группу, не называя разрешений", async () => {
    renderApp();
    const [anna, ...others] = seedConfig.users;
    await openPreview(
      exportConfig({ ...seedConfig, users: [{ ...anna, groupIds: ["support"] }, ...others] }),
    );

    const rows = directoryRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain("сотрудник");
    expect(rows[0]).toContain("Анна Белова");
    expect(rows[0]).toContain("anna");
    expect(rows[0]).toContain("Бухгалтерия → Поддержка");
    expect(permissionRows()).toEqual([]);
    expect(screen.queryByTestId("import-preview-empty")).not.toBeInTheDocument();
  });

  it("показывает исчезновение, появление и переименование с типом и id", async () => {
    renderApp();
    await openPreview(
      exportConfig({
        ...seedConfig,
        users: seedConfig.users.filter(({ id }) => id !== "vera"),
        groups: [...seedConfig.groups, { id: "audit", name: "Аудит" }],
        services: seedConfig.services.map((service) =>
          service.id === "mail" ? { ...service, name: "Новая почта" } : service,
        ),
      }),
    );

    expect(directoryRows()).toEqual([
      expect.stringMatching(/^Исчезнет сотрудник vera.*Вера Лисицына/),
      expect.stringMatching(/^Появится группа audit.*Аудит/),
      expect.stringMatching(/^Изменится сервис mail.*Почта → Новая почта/),
    ]);
  });

  it("берёт названия групп до из текущей конфигурации, а после из файла", async () => {
    renderApp();
    const [anna, ...others] = seedConfig.users;
    await openPreview(
      exportConfig({
        ...seedConfig,
        users: [{ ...anna, groupIds: ["accounting", "support"] }, ...others],
        groups: seedConfig.groups.map((group) =>
          group.id === "accounting" ? { ...group, name: "Финансы" } : group,
        ),
      }),
    );

    expect(directoryRows()[0]).toContain("Бухгалтерия → Финансы, Поддержка");
  });

  it("не показывает участников группы, если переименована только она", async () => {
    renderApp();
    await openPreview(
      exportConfig({
        ...seedConfig,
        groups: seedConfig.groups.map((group) =>
          group.id === "accounting" ? { ...group, name: "Финансы" } : group,
        ),
      }),
    );

    expect(directoryRows()).toEqual([
      expect.stringMatching(/^Изменится группа accounting.*Бухгалтерия → Финансы/),
    ]);
  });

  it("не показывает блок, если отличаются только разрешения", async () => {
    renderApp();
    await openPreview(exportConfig(withoutP3));

    expect(permissionRows()).toEqual(["import-preview-removed-p3"]);
    expect(screen.queryByTestId("import-preview-directory")).not.toBeInTheDocument();
  });
});

describe("предпросмотр без различий", () => {
  it("сообщает, что файл совпадает с текущей конфигурацией", async () => {
    renderApp();
    const preview = await openPreview(downloadExport());

    expect(within(preview).getByTestId("import-preview-empty")).toBeInTheDocument();
    expect(permissionRows()).toEqual([]);
    expect(screen.queryByTestId("import-preview-directory")).not.toBeInTheDocument();
  });
  it("не считает порядок различием, а после подтверждения берёт его из файла", async () => {
    renderApp();
    const [anna, boris, vera] = seedConfig.users;
    const users = [{ ...anna, groupIds: ["accounting", "support"] }, boris, vera];
    await openPreview(exportConfig({ ...seedConfig, users }));
    await click("import-confirm");

    const reordered = {
      version: 1,
      permissions: seedConfig.permissions.toReversed().map(({ id, subject, serviceId }) => ({
        serviceId,
        subject: { id: subject.id, type: subject.type },
        id,
      })),
      services: seedConfig.services.toReversed(),
      groups: seedConfig.groups.toReversed(),
      users: [vera, boris, { ...anna, groupIds: ["support", "accounting"] }],
    };
    await openPreview(JSON.stringify(reordered));

    expect(screen.getByTestId("import-preview-empty")).toBeInTheDocument();
    expect(permissionRows()).toEqual([]);
    await click("import-confirm");
    expect(screen.getByTestId("import-status")).toBeInTheDocument();
    const applied = JSON.parse(downloadExport());
    expect(applied.permissions.map(({ id }: { id: string }) => id)).toEqual([
      "p5",
      "p4",
      "p3",
      "p2",
      "p1",
    ]);
    for (const permission of applied.permissions) {
      expect(Object.keys(permission)).toEqual(["id", "subject", "serviceId"]);
    }
    expect(applied.users).toEqual(reordered.users);
    expect(applied.groups).toEqual(reordered.groups);
    expect(applied.services).toEqual(reordered.services);
  });
});

describe("изменения при открытом предпросмотре", () => {
  it("после отзыва показывает его сохраняемым, и подтверждение его сохраняет", async () => {
    renderApp();
    await grantP6();
    await openPreview(downloadExport());
    expect(screen.getByTestId("import-preview-empty")).toBeInTheDocument();

    await revokeP6();
    expect(screen.queryByTestId("import-preview-empty")).not.toBeInTheDocument();
    expect(permissionRows()).toEqual(["import-preview-kept-p6"]);

    await click("import-confirm");
    expect(savedPermission("p6").revokedAt).toBe("2026-03-08T12:00");
  });

  it("после выдачи и удаления показывает новые различия, и подтверждение применяет файл", async () => {
    renderApp();
    const file = downloadExport();
    await openPreview(file);
    await grantP6();
    await click("permission-remove-p5");

    expect(permissionRows()).toEqual(["import-preview-added-p5", "import-preview-removed-p6"]);
    await click("import-confirm");
    expect(downloadExport()).toBe(file);
  });

  it("отмена сохраняет сделанный при открытом предпросмотре отзыв", async () => {
    renderApp();
    await grantP6();
    await openPreview(downloadExport());
    await revokeP6();
    await click("import-cancel");

    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(savedPermission("p6").revokedAt).toBe("2026-03-08T12:00");
  });
});

describe("выбор нового файла", () => {
  /** Выбирает файл, чтение которого завершает или обрывает сам тест. */
  const uploadPending = async () => {
    const file = new File([""], "config.json", { type: "application/json" });
    let resolve: (text: string) => void = () => {};
    let reject: (reason: Error) => void = () => {};
    const reading = new Promise<string>((onResolve, onReject) => {
      resolve = onResolve;
      reject = onReject;
    });
    file.text = () => reading;
    await userEvent.setup().upload(screen.getByTestId("import-input"), file);
    return { resolve, reject };
  };
  const withoutP1 = {
    ...seedConfig,
    permissions: seedConfig.permissions.filter(({ id }) => id !== "p1"),
  };

  it("сразу убирает прежний предпросмотр, а после чтения показывает новый", async () => {
    renderApp();
    await openPreview(exportConfig(withoutP3));
    const reading = await uploadPending();
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();

    reading.resolve(exportConfig(withoutP1));
    await screen.findByTestId("import-preview");
    expect(permissionRows()).toEqual(["import-preview-removed-p1"]);
  });
  it("сразу убирает прежние ошибку, статус и число сохранённых отзывов", async () => {
    renderApp();
    await grantP6();
    const savedFile = downloadExport();
    await revokeP6();
    await openPreview(savedFile);
    await click("import-confirm");
    expect(screen.getByTestId("import-kept-revocations")).toBeInTheDocument();
    await uploadPending();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-kept-revocations")).not.toBeInTheDocument();

    await upload("{oops");
    await screen.findByTestId("import-error");
    await uploadPending();
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  });
  it("показывает и применяет только последний файл, даже если прежний дочитан позже", async () => {
    renderApp();
    const first = await uploadPending();
    const second = await uploadPending();
    second.resolve(exportConfig(withoutP1));
    await screen.findByTestId("import-preview");
    await act(async () => first.resolve(exportConfig(withoutP3)));

    expect(permissionRows()).toEqual(["import-preview-removed-p1"]);
    await click("import-confirm");
    expect(downloadExport()).toBe(exportConfig(withoutP1));
  });
  it("показывает ошибку, если файл не прочитался, и ничего не меняет", async () => {
    renderApp();
    await fillStorage();
    const before = observe();
    await openPreview(exportConfig(withoutP3));
    const reading = await uploadPending();
    await act(async () => reading.reject(new Error("NotReadableError")));

    expect(screen.getByTestId("import-error")).toHaveTextContent("Не удалось прочитать файл");
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(observe()).toEqual(before);
  });
  it("не показывает ошибку чтения прежнего файла поверх нового предпросмотра", async () => {
    renderApp();
    const first = await uploadPending();
    await openPreview(exportConfig(withoutP1));
    await act(async () => first.reject(new Error("NotReadableError")));

    expect(permissionRows()).toEqual(["import-preview-removed-p1"]);
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  });

  it("не меняет предпросмотр, если окно выбора закрыто без файла", async () => {
    renderApp();
    await openPreview(exportConfig(withoutP1));
    await act(async () => {
      fireEvent.change(screen.getByTestId("import-input"), { target: { files: [] } });
    });

    expect(permissionRows()).toEqual(["import-preview-removed-p1"]);
  });

  it("ошибочный файл закрывает предпросмотр, а следующий корректный убирает ошибку", async () => {
    renderApp();
    await fillStorage();
    const before = observe();
    await openPreview(exportConfig(withoutP1));

    await upload("{oops");
    expect(await screen.findByTestId("import-error")).toBeInTheDocument();
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();

    await openPreview(exportConfig(withoutP1));
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
    expect(observe()).toEqual(before);
  });
});
