# Ревью изменения temporary-access

Дифф: `git diff main` на ветке `temporary-permissions` (изменения не закоммичены) плюс неотслеживаемые `docs/adr/0001-temporary-permission-interval.md`, `openspec/changes/temporary-access/`, `src/domain/local-time.ts`, `src/domain/local-time.test.ts`. Артефакты: `openspec/changes/temporary-access/` (proposal, design, tasks, четыре дельты `specs/*/spec.md`) и ADR 0001. Сверка с `docs/security-requirements.md` и `docs/architecture.md` в версии ветки.

## Что проверено

**А. Соответствие артефактам.** Задачи 1.1–6.5 из `tasks.md` отражены в диффе:
- модель: `LocalDateTime`, `Interval` и необязательные `startsAt`/`expiresAt` у `Permission` (`src/domain/model.ts:9–19`);
- модуль местного времени `isLocalDateTime`, `toLocalDateTime`, `isOrderedInterval`, `isWithinInterval` (`src/domain/local-time.ts:10–48`);
- отбор по интервалу встроен в фильтр `forService` (`src/domain/access.ts:21–24`), поэтому порядок и вид источников прежние;
- чтение границ в импорте: поле отсутствует или равно `null` — границы нет, ключ отсутствующей границы не создаётся, тексты ошибок совпадают с дельтой (`src/app/config-file.ts:95–110`, `:122–134`);
- новое правило дубликата и запись без ключей отсутствующих границ (`src/app/permissions.ts:19–48`), `removePermission` не изменён (`:52–55`);
- в `src/app/index.ts`: `GrantResult` с `"invalid-interval"` (`:22`), `GrantInterval` (`:24`), `defaultEvaluationTime` вычисляется один раз в `useState` (`:64`), `checkAccess` возвращает `null` для момента неверного вида (`:74–77`), `grantPermission` убирает пустые границы, проверяет вид и порядок и только потом вызывает `addPermission` (`:78–90`);
- поле `evaluation-time` после «Сервис» и порядок текстов «Выберите сотрудника и сервис» → «Укажите момент расчёта» → ответ (`src/components/App.tsx:29–40`, `:87–93`);
- поля «Начало срока» и «Окончание срока», текст для `invalid-interval`, оформление срока `, с … до …` (`src/components/PermissionsPanel.tsx:21–38`, `:109–122`).

`seed.ts`, `storage.ts`, `ConfigTransfer.tsx` и `rules/*.yml` не изменены. Строки с `data-testid` из диффа не удалены. Поведение сверх proposal/design/spec ограничивается одним: `grantPermission` возвращает `invalid-interval` и для границы неверного вида. Design (`design.md:111`) прямо это предусматривает, а форма такую строку не передаёт. Расхождения с ADR 0001 не найдены: интервал полуоткрытый, пояса нет, хранение строкой без `null`, одна граница ограничивает интервал с одной стороны. Ручная проверка 7.3 в браузере ревью не повторялась.

**Б. Ограничения СБ.**
1. Конфигурация в браузере — истинно. `grep -rnE "fetch|XMLHttpRequest|sendBeacon|WebSocket" src` пуст, `rules/no-network.yml` чист (`make lint-arch`). Новые данные (границы, момент расчёта) пишутся только через `saveConfig` в `localStorage` (`src/app/index.ts:66–69`) и в файл экспорта.
2. Импорт целиком — истинно. Ошибки вида и порядка границ добавляются в общий список `errors` (`src/app/config-file.ts:105–107`, `:124–126`), поэтому `parseConfigFile` возвращает `ok: false`. `importJson` при `!result.ok` возвращает результат до `replace` (`src/app/index.ts:92–97`), так что ни состояние, ни `localStorage` не меняются. `loadConfig` с ошибочной датой возвращается к учебным данным (`src/app/storage.ts:14–15`, тест `src/app/storage.test.ts:56`). Проверено тестом экрана: ошибка показана, число записей прежнее, `localStorage` пуст (`src/components/Permissions.test.tsx:370`). Существующий тест следствия п. 2 со ссылкой на несуществующего пользователя остаётся зелёным.
3. Только выбранные разрешения — истинно. `addPermission` добавляет одну запись в конец, прежние записи, `users`, `groups` и `services` передаёт по ссылке (`src/app/permissions.ts:35–48`; тесты `src/app/permissions.test.ts:88`, `src/components/Permissions.test.tsx:267`). При дубликате и при `invalid-interval` конфигурация не меняется, `replace` не вызывается (`src/app/index.ts:80–87`; тест `Permissions.test.tsx:209` проверяет, что `localStorage` остался `null`). Удаление — прежний `filter` по `id` (`src/app/permissions.ts:52–55`).
4. Независимые источники — истинно. Каждое разрешение даёт свой источник, удаление одного не трогает остальные, а окончание срока снимает только временный источник (`src/domain/access.ts:21–24`). Сценарии: `src/domain/access.test.ts:181` (постоянный остаётся после окончания временного), `src/components/Permissions.test.tsx:330` (отзыв временного рядом с постоянным) и `:345` (удаление постоянного при действующем временном). Следствие для Анны Беловой (`p1` + `p2`) по-прежнему проверяется существующими тестами `src/app/permissions.test.ts:105` и `src/components/Permissions.test.tsx` («отзыв одного разрешения сохраняет независимый источник доступа»). Учебные разрешения постоянные, поэтому при любом `evaluation-time` по умолчанию ответ тот же.

**В. Архитектура.**
- Единый модуль расчёта. Отбор по интервалу живёт только в `src/domain/access.ts:21–24` через `src/domain/local-time.ts`. Компоненты интервалы не сравнивают: `PermissionsPanel` лишь форматирует текст срока (`PermissionsPanel.tsx:20–26`), `App` показывает результат `checkAccess`.
- Время. В `src/domain` нет `Date.now()` и `new Date()` без аргументов (grep пуст, `rules/domain-purity.yml` чист). `new Date(Date.UTC(...))` в `local-time.ts:20` строит дату из аргументов и часы не читает. Часы читает только `src/app/index.ts:64`. Момент передаётся в расчёт параметром `at` (`index.ts:76`).
- Импорты. `App.tsx` и `PermissionsPanel.tsx` импортируют значения и типы только из `../app` (`App.tsx:3–4`, `PermissionsPanel.tsx:3`). Тесты компонентов берут `seed`, `STORAGE_KEY` и `exportConfig` из `src/app`, как разрешено, и `src/domain` не импортируют.
- Типы. Общие `LocalDateTime` и `Interval` объявлены в `src/domain/model.ts` и реэкспортированы из `src/app/index.ts:11–20`. `GrantResult` и `GrantInterval` — типы слоя приложения в `src/app/index.ts:22–24`. Слой `src/app` импортирует `src/domain/local-time` (`config-file.ts:1`, `index.ts:4`): зависимость идёт сверху вниз.
- Полуоткрытый интервал. `isWithinInterval` проверяет `startsAt <= moment && moment < expiresAt` (`local-time.ts:44–48`), а `isOrderedInterval` проверяет строгое `<` (`:40–41`). Сравнение строк фиксированной ширины корректно, потому что обе стороны прошли `isLocalDateTime` (границы — при импорте и выдаче) или получены из `toLocalDateTime` (момент). Обрезка `at` до минуты не меняет ответ при минутных границах (`design.md:63–69`). Проверка даты отвергает 30 февраля, 29 февраля невисокосного года, час 24, минуту 60, месяц 13, секунды и пояс (`local-time.test.ts:10–24`).

**Г. Покрытие сценариев.** Все 53 сценария четырёх дельт есть в `openspec/traceability.md`. Скрипт проверил все 90 ссылок `файл:строка` в `traceability.md`, включая все новые строки и разделы: каждая указывает на строку `it(`/`it.each(`, а там, где в строке указано имя теста, оно совпадает с именем на этой строке. Содержание тестов сверено со сценариями вручную.

| Сценарий | Тест |
| --- | --- |
| access-calculation: Один и тот же ответ в разные моменты | `src/domain/access.test.ts:72` |
| access-calculation: Момент внутри интервала | `src/domain/access.test.ts:105` |
| access-calculation: Момент до начала интервала | `src/domain/access.test.ts:112` |
| access-calculation: Момент ровно в начале интервала | `src/domain/access.test.ts:119` |
| access-calculation: Момент ровно в конце интервала | `src/domain/access.test.ts:126` |
| access-calculation: Момент после окончания интервала | `src/domain/access.test.ts:133` |
| access-calculation: Задано только начало | `src/domain/access.test.ts:140` |
| access-calculation: Задано только окончание | `src/domain/access.test.ts:152` |
| access-calculation: Участник группы внутри и вне интервала | `src/domain/access.test.ts:164` |
| access-calculation: Постоянное и временное прямые разрешения | `src/domain/access.test.ts:181` |
| access-check-screen: Проверка доступа без фильтра | `src/components/App.test.tsx:31` (существующий) |
| access-check-screen: Поле при открытии экрана | `src/components/App.test.tsx:159` |
| access-check-screen: Значение по умолчанию | `src/components/App.test.tsx:167` |
| access-check-screen: Значение не следует за часами | `src/components/App.test.tsx:175` |
| access-check-screen: Момент внутри интервала | `src/components/App.test.tsx:207` |
| access-check-screen: Момент до начала интервала | `src/components/App.test.tsx:216` |
| access-check-screen: Момент после окончания интервала | `src/components/App.test.tsx:225` |
| access-check-screen: Изменение момента без перезагрузки | `src/components/App.test.tsx:234` |
| access-check-screen: Временное разрешение группы | `src/components/App.test.tsx:246` |
| access-check-screen: Постоянный и временный источник | `src/components/App.test.tsx:263` |
| access-check-screen: Постоянное разрешение на любой момент | `src/components/App.test.tsx:281` |
| access-check-screen: Поле очищено | `src/components/App.test.tsx:294` |
| access-check-screen: Поле очищено до выбора сотрудника | `src/components/App.test.tsx:303` |
| config-import: Неизвестный тип субъекта | `src/app/config-file.test.ts:205` (существующий) |
| config-import: Экспорт и обратный импорт временного разрешения | `src/app/config-file.test.ts:58` |
| config-import: Граница null | `src/app/config-file.test.ts:65` |
| config-import: Экспорт постоянного разрешения | `src/app/config-file.test.ts:77` |
| config-import: Число вместо даты | `src/app/config-file.test.ts:88` |
| config-import: Неверный вид строки | `src/app/config-file.test.ts:94` (`it.each`, четыре значения) |
| config-import: Несуществующая дата или время | `src/app/config-file.test.ts:103` (`it.each`, два значения) |
| config-import: Начало позже окончания | `src/app/config-file.test.ts:112` |
| config-import: Начало совпадает с окончанием | `src/app/config-file.test.ts:123` |
| config-import: Загрузка файла с ошибочной датой | `src/components/Permissions.test.tsx:370` |
| config-import: Импорт файла прежнего формата | `src/components/Permissions.test.tsx:383` |
| permission-management: Форма при открытии экрана | `src/components/Permissions.test.tsx:154` |
| permission-management: Выдача сотруднику на срок | `src/components/Permissions.test.tsx:164` |
| permission-management: Выдача группе на срок | `src/components/Permissions.test.tsx:179` |
| permission-management: Выдача без интервала | `src/components/Permissions.test.tsx:187` |
| permission-management: Заполнено только окончание | `src/components/Permissions.test.tsx:196` |
| permission-management: Начало позже окончания | `src/components/Permissions.test.tsx:209` |
| permission-management: Начало совпадает с окончанием | `src/components/Permissions.test.tsx:220` |
| permission-management: Временное рядом с постоянным | `src/components/Permissions.test.tsx:230` |
| permission-management: Повтор того же временного разрешения | `src/components/Permissions.test.tsx:238` |
| permission-management: Тот же получатель с другим интервалом | `src/components/Permissions.test.tsx:247` |
| permission-management: Повтор постоянного разрешения | `src/components/Permissions.test.tsx:259` |
| permission-management: Прежние записи не меняются | `src/components/Permissions.test.tsx:267` |
| permission-management: Значения после выдачи | `src/components/Permissions.test.tsx:279` |
| permission-management: Временное разрешение в списке | `src/components/Permissions.test.tsx:295` |
| permission-management: Разрешение с одной границей в списке | `src/components/Permissions.test.tsx:306` |
| permission-management: Постоянное разрешение в списке | `src/components/Permissions.test.tsx:317` |
| permission-management: Отзыв временного рядом с постоянным | `src/components/Permissions.test.tsx:330` |
| permission-management: Удаление постоянного при действующем временном | `src/components/Permissions.test.tsx:345` |
| permission-management: Выдача постоянного разрешения прежним способом | `src/components/Permissions.test.tsx:357` |

## Находки

| № | Серьёзность | Где | Что нарушено | Пункт требования | Решение |
| --- | --- | --- | --- | --- | --- |
| 1 | low | `src/domain/local-time.ts:20` | `Date.UTC` переводит годы 0–99 в 1900–1999, поэтому `isLocalDateTime` отвергает строки правильного вида с годами `0000`–`0099` (`"0050-01-01T00:00"` → `false`, `"0100-01-01T00:00"` → `true`). Импорт с такой границей выдаёт ошибку «должно иметь вид ГГГГ-ММ-ДДTЧЧ:ММ», хотя вид верный, а `evaluation-time = 0050-01-01T00:00` даёт «Укажите момент расчёта» при заполненном поле. На учебных данных не проявляется. | `config-import` «Проверка вида границ интервала» (существующая календарная дата), `access-check-screen` «Пустой момент расчёта»; ADR 0001, решение 3 | Собирать дату через `new Date(0)` с `setUTCFullYear(year, month - 1, day)` и `setUTCHours(hours, minutes)` или явно задать допустимый диапазон лет в дельте и ADR. Добавить случай в `local-time.test.ts`. |
| 2 | low | `src/app/index.ts:50–53`, `src/components/PermissionsPanel.tsx:58` | Пустая строка из поля `datetime-local` считается отсутствием границы. Браузер отдаёт `""` и для поля, заполненного не до конца (например, дата без времени). Тогда при незавершённом «Начале срока» выдаётся разрешение только с окончанием, которое действует на любой прошлый момент, то есть шире задуманного, и форма сообщает «Разрешение выдано». По спецификации это не нарушение (пустое поле — нет границы), но это риск ошибки ввода. В jsdom не воспроизводится. | `permission-management` «Пустые поля интервала дают постоянное разрешение», «Интервал с одной границей»; дух п. 3 СБ | Передавать из формы признак `validity.badInput` и при незавершённом поле не выдавать разрешение, а показывать отдельное сообщение. Это новое поведение: сначала дополнить дельту `permission-management` сценарием. |
| 3 | low | `openspec/changes/temporary-access/design.md:56` | Design описывает сигнатуру `isOrderedInterval(startsAt, expiresAt)` с двумя аргументами, а реализация и тесты принимают объект `Interval` (`src/domain/local-time.ts:40`). Расхождение документа с кодом, поведение одинаковое. | design.md, «Один модуль местного времени в домене» | Поправить строку design.md на `isOrderedInterval({ startsAt, expiresAt })` до архивации изменения. |

Итог: high — 0, medium — 0, low — 3; нарушений ограничений СБ и архитектурных правил не найдено.
