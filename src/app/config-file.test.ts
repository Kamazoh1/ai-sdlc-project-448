import { describe, expect, it } from "vitest";
import { CONFIG_VERSION, exportConfig, parseConfigFile } from "./config-file";
import { seedConfig } from "./seed";

const parseWith = (change: (file: Record<string, any>) => void) => {
  const file = JSON.parse(exportConfig(seedConfig));
  change(file);
  return parseConfigFile(JSON.stringify(file));
};

const errorsOf = (result: ReturnType<typeof parseConfigFile>) => (result.ok ? [] : result.errors);

describe("экспорт и импорт конфигурации", () => {
  it("пишет в файл целочисленную версию формата", () => {
    const file = JSON.parse(exportConfig(seedConfig));

    expect(file.version).toBe(CONFIG_VERSION);
    expect(Number.isInteger(file.version)).toBe(true);
  });

  it("возвращает ту же конфигурацию после экспорта и импорта", () => {
    const result = parseConfigFile(exportConfig(seedConfig));

    expect(result).toEqual({ ok: true, config: seedConfig });
  });

  it("принимает пустую конфигурацию", () => {
    const empty = { users: [], groups: [], services: [], permissions: [] };

    expect(parseConfigFile(exportConfig(empty))).toEqual({ ok: true, config: empty });
  });

  it("игнорирует неизвестные поля, чтобы файлы с будущими необязательными полями читались", () => {
    const result = parseWith((file) => {
      file.exportedBy = "later";
      file.users[0].nickname = "an";
    });

    expect(result).toEqual({ ok: true, config: seedConfig });
  });
});

describe("интервал разрешения в файле", () => {
  const temporary = {
    ...seedConfig,
    permissions: [
      ...seedConfig.permissions,
      {
        id: "t1",
        subject: { type: "user" as const, id: "vera" },
        serviceId: "ledger",
        startsAt: "2026-03-01T09:00",
        expiresAt: "2026-03-15T18:00",
      },
    ],
  };

  it("возвращает временное разрешение после экспорта и импорта и не меняет версию", () => {
    const text = exportConfig(temporary);

    expect(JSON.parse(text).version).toBe(1);
    expect(parseConfigFile(text)).toEqual({ ok: true, config: temporary });
  });

  it("считает null отсутствием границы", () => {
    const result = parseWith((file) => {
      file.permissions[0].startsAt = null;
      file.permissions[0].expiresAt = "2026-03-15T18:00";
    });

    expect(result.ok).toBe(true);
    const permission = result.ok ? result.config.permissions[0] : undefined;
    expect(permission).toEqual({ ...seedConfig.permissions[0], expiresAt: "2026-03-15T18:00" });
    expect(permission).not.toHaveProperty("startsAt");
  });

  it("не пишет границы у постоянных разрешений", () => {
    const file = JSON.parse(exportConfig(seedConfig));

    for (const permission of file.permissions) {
      expect(permission).not.toHaveProperty("startsAt");
      expect(permission).not.toHaveProperty("expiresAt");
    }
  });
});

describe("проверка файла импорта", () => {
  it("отвергает границу-число", () => {
    expect(errorsOf(parseWith((file) => (file.permissions[0].startsAt = 5)))).toEqual([
      "permissions[0]: поле startsAt должно иметь вид ГГГГ-ММ-ДДTЧЧ:ММ",
    ]);
  });

  it.each(["2026-03-15", "2026-03-15T18:00:00", "2026-03-15T18:00Z", ""])(
    "отвергает границу неверного вида %j",
    (value) => {
      expect(errorsOf(parseWith((file) => (file.permissions[0].expiresAt = value)))).toEqual([
        "permissions[0]: поле expiresAt должно иметь вид ГГГГ-ММ-ДДTЧЧ:ММ",
      ]);
    },
  );

  it.each(["2026-02-30T09:00", "2026-03-01T24:00"])(
    "отвергает несуществующую дату или время %j",
    (value) => {
      expect(errorsOf(parseWith((file) => (file.permissions[0].startsAt = value)))).toEqual([
        "permissions[0]: поле startsAt должно иметь вид ГГГГ-ММ-ДДTЧЧ:ММ",
      ]);
    },
  );

  it("отвергает начало позже окончания", () => {
    const result = parseWith((file) => {
      file.permissions[1].startsAt = "2026-03-15T18:00";
      file.permissions[1].expiresAt = "2026-03-01T09:00";
    });

    expect(errorsOf(result)).toEqual([
      "permissions[1]: начало интервала должно быть раньше окончания",
    ]);
  });

  it("отвергает начало, совпадающее с окончанием", () => {
    const result = parseWith((file) => {
      file.permissions[0].startsAt = "2026-03-01T09:00";
      file.permissions[0].expiresAt = "2026-03-01T09:00";
    });

    expect(errorsOf(result)).toEqual([
      "permissions[0]: начало интервала должно быть раньше окончания",
    ]);
  });

  it("отвергает текст, который не разбирается как JSON", () => {
    expect(errorsOf(parseConfigFile("{oops"))).toEqual(["Файл не разбирается как JSON"]);
  });

  it("отвергает корень, который не объект", () => {
    expect(errorsOf(parseConfigFile("[]"))).toEqual(["Файл должен содержать объект конфигурации"]);
    expect(errorsOf(parseConfigFile("null"))).toEqual([
      "Файл должен содержать объект конфигурации",
    ]);
  });

  it("отвергает файл без версии", () => {
    expect(errorsOf(parseWith((file) => delete file.version))).toEqual([
      "Нет поля version с целым числом",
    ]);
  });

  it("отвергает нецелую версию", () => {
    expect(errorsOf(parseWith((file) => (file.version = "1")))).toEqual([
      "Нет поля version с целым числом",
    ]);
  });

  it("отвергает версию новее поддерживаемой", () => {
    expect(errorsOf(parseWith((file) => (file.version = CONFIG_VERSION + 1)))).toEqual([
      `Версия формата ${CONFIG_VERSION + 1} новее поддерживаемой ${CONFIG_VERSION}`,
    ]);
  });

  it("отвергает отсутствующий список", () => {
    expect(errorsOf(parseWith((file) => delete file.groups))).toEqual([
      "Поле groups должно быть списком",
    ]);
  });

  it("отвергает запись неправильной формы с указанием места", () => {
    expect(errorsOf(parseWith((file) => (file.users[1].name = 5)))).toEqual([
      "users[1]: поле name должно быть непустой строкой",
    ]);
  });

  it("отвергает повтор идентификатора", () => {
    const result = parseWith((file) => (file.services[1].id = "ledger"));

    expect(errorsOf(result)).toContain("services[1]: идентификатор «ledger» уже занят");
  });

  it("отвергает разрешение на несуществующего пользователя", () => {
    const result = parseWith((file) => (file.permissions[0].subject.id = "nobody"));

    expect(errorsOf(result)).toEqual(["permissions[0]: нет пользователя «nobody»"]);
  });

  it("отвергает разрешение на несуществующую группу", () => {
    const result = parseWith((file) => (file.permissions[1].subject.id = "ghosts"));

    expect(errorsOf(result)).toEqual(["permissions[1]: нет группы «ghosts»"]);
  });

  it("отвергает разрешение на несуществующий сервис", () => {
    const result = parseWith((file) => (file.permissions[2].serviceId = "vault"));

    expect(errorsOf(result)).toEqual(["permissions[2]: нет сервиса «vault»"]);
  });

  it("отвергает пользователя в несуществующей группе", () => {
    const result = parseWith((file) => file.users[0].groupIds.push("ghosts"));

    expect(errorsOf(result)).toEqual(["users[0]: нет группы «ghosts»"]);
  });

  it("отвергает неизвестный тип субъекта", () => {
    const result = parseWith((file) => (file.permissions[0].subject.type = "team"));

    expect(errorsOf(result)).toEqual(["permissions[0]: тип субъекта должен быть user или group"]);
  });

  it("собирает все ошибки файла, а не только первую", () => {
    const result = parseWith((file) => {
      file.permissions[0].serviceId = "vault";
      file.permissions[1].subject.id = "ghosts";
    });

    expect(errorsOf(result)).toHaveLength(2);
  });
});

describe("момент отзыва в файле", () => {
  const revoked = {
    ...seedConfig,
    permissions: [
      ...seedConfig.permissions,
      {
        id: "t1",
        subject: { type: "user" as const, id: "vera" },
        serviceId: "ledger",
        startsAt: "2026-03-01T09:00",
        expiresAt: "2026-03-15T18:00",
        revokedAt: "2026-03-05T12:00",
      },
    ],
  };

  it("возвращает отозванное разрешение после экспорта и импорта и не меняет версию", () => {
    const text = exportConfig(revoked);
    const file = JSON.parse(text);

    expect(file.version).toBe(1);
    expect(file.permissions[5].revokedAt).toBe("2026-03-05T12:00");
    expect(parseConfigFile(text)).toEqual({ ok: true, config: revoked });
  });

  it("считает null отсутствием отзыва", () => {
    const result = parseWith((file) => {
      file.permissions[0].expiresAt = "2026-03-15T18:00";
      file.permissions[0].revokedAt = null;
    });

    expect(result.ok).toBe(true);
    const permission = result.ok ? result.config.permissions[0] : undefined;
    expect(permission).toEqual({ ...seedConfig.permissions[0], expiresAt: "2026-03-15T18:00" });
    expect(permission).not.toHaveProperty("revokedAt");
  });

  it("не пишет revokedAt у неотозванных разрешений", () => {
    const { permissions } = revoked;
    const notRevoked = {
      ...revoked,
      permissions: permissions.map(({ revokedAt: _revokedAt, ...rest }) => rest),
    };
    const file = JSON.parse(exportConfig(notRevoked));

    for (const permission of file.permissions) {
      expect(permission).not.toHaveProperty("revokedAt");
    }
  });

  it.each([
    ["число", 5],
    ["дата без времени", "2026-03-05"],
    ["пустая строка", ""],
    ["несуществующая дата", "2026-02-30T12:00"],
  ])("отвергает момент отзыва неверного вида: %s", (_, value) => {
    const result = parseWith((file) => {
      file.permissions[0].expiresAt = "2026-03-15T18:00";
      file.permissions[0].revokedAt = value;
    });

    expect(errorsOf(result)).toEqual([
      "permissions[0]: поле revokedAt должно иметь вид ГГГГ-ММ-ДДTЧЧ:ММ",
    ]);
  });

  it("отвергает момент отзыва у постоянного разрешения", () => {
    const result = parseWith((file) => {
      file.permissions[0].revokedAt = "2026-03-05T12:00";
    });

    expect(errorsOf(result)).toEqual([
      "permissions[0]: момент отзыва допустим только у разрешения со сроком",
    ]);
  });

  it("отвергает отзыв в момент окончания срока", () => {
    const result = parseWith((file) => {
      file.permissions[1].expiresAt = "2026-03-15T18:00";
      file.permissions[1].revokedAt = "2026-03-15T18:00";
    });

    expect(errorsOf(result)).toEqual([
      "permissions[1]: момент отзыва должен быть раньше окончания срока",
    ]);
  });

  it("принимает отзыв раньше начала срока", () => {
    const result = parseWith((file) => {
      file.permissions[0].startsAt = "2026-03-01T09:00";
      file.permissions[0].expiresAt = "2026-03-15T18:00";
      file.permissions[0].revokedAt = "2026-02-20T09:00";
    });

    expect(result.ok && result.config.permissions[0].revokedAt).toBe("2026-02-20T09:00");
  });
});
