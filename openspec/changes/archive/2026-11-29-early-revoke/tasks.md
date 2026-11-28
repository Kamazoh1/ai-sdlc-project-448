# Tasks

Реализацию ведёт скилл `tdd`. Тесты пишутся только на четырёх согласованных швах:

1. `calculateAccess` в `src/domain/access.ts`;
2. чистая операция `revokePermission` в `src/app/permissions.ts`;
3. `parseConfigFile` и `exportConfig` в `src/app/config-file.ts`;
4. экраны через `data-testid` в `App.test.tsx` и `Permissions.test.tsx`.

Хук `useSimulator` отдельно не тестируется. В каждой задаче «тест» означает: тест сначала написан и падает, затем пишется код, после которого тест проходит. Каждая группа сама добавляет в `openspec/traceability.md` строки для своих сценариев: требование, сценарий, тест.

## 1. Расчёт доступа с отзывом

- [x] 1.1 Добавить в `src/domain/model.ts` необязательное `revokedAt?: LocalDateTime` у `Permission`. Проверка: `npm run typecheck` проходит, `make test` зелёный
- [x] 1.2 Тестами в `src/domain/access.test.ts` покрыть сценарии требования «Отозванное разрешение не действует с момента отзыва»:
  - до отзыва внутри интервала;
  - ровно в минуту отзыва;
  - после отзыва до окончания срока;
  - отзыв раньше начала срока.
  
  Добавить `isEffectiveAt` в `src/domain/local-time.ts` и вызывать её в фильтре `calculateAccess`. Проверка: `npx vitest run src/domain`
- [x] 1.3 Тестами покрыть сценарии требования «Отзыв одного разрешения не снимает другие источники» с точным сравнением `sources`. Добавить `isRevocableAt` в `local-time.ts` с тестами в `src/domain/local-time.test.ts`: без окончания — `true`, раньше окончания — `true`, равно окончанию и позже — `false`. Добавить строки `access-calculation` в `openspec/traceability.md`. Проверка: тесты проходят, `make lint-arch` чист

## 2. Формат файла конфигурации

- [x] 2.1 Тестами в `src/app/config-file.test.ts` покрыть сценарии требования «Необязательный момент отзыва в файле»:
  - обратный импорт отозванного разрешения;
  - `revokedAt: null`;
  - экспорт без отозванных разрешений без поля `revokedAt`.
  
  Читать `revokedAt` в `readPermission`, ключ отсутствующего поля не создавать. Проверка: тесты проходят, `exportConfig(seedConfig)` совпадает с прежним текстом
- [x] 2.2 Тестами покрыть с точными текстами ошибок сценарии требований:
  - «Проверка вида момента отзыва»;
  - «Момент отзыва только у разрешения со сроком»;
  - «Момент отзыва раньше окончания срока в файле».
  
  Порядок проверять через `isRevocableAt`. Обновить комментарий о формате в начале `config-file.ts`. Добавить строки `config-import` в `openspec/traceability.md`. Проверка: `npx vitest run src/app/config-file.test.ts`

## 3. Операции слоя приложения

- [x] 3.1 Тестами в `src/app/permissions.test.ts` задать чистую `revokePermission(config, id, revokedAt)`:
  - у временного разрешения появляется `revokedAt`, остальные записи равны прежним и число записей то же;
  - для постоянного, уже отозванного и несуществующего разрешения возвращается тот же объект `config`.
  
  Проверка: `npx vitest run src/app/permissions.test.ts`
- [x] 3.2 Тестом в `src/app/permissions.test.ts` задать правило дубликата: `addPermission` с теми же получателем, сервисом и границами, что у отозванной записи, добавляет новую запись без `revokedAt`. Проверка: прежние тесты дубликата зелёные без правок
- [x] 3.3 В `src/app/index.ts`:
  - переименовать метод хука `revokePermission(id)` в `removePermission(id)`;
  - добавить `RevokeResult = "revoked" | "missing-moment" | "after-expiry"`;
  - добавить `revokePermission(id, revokedAtField, evaluationTime)` по шагам из design.md.
  
  В `App.tsx` передать в `PermissionsPanel` `evaluationTime`, `onRemove` и `onRevoke`. Проверка: `npm run typecheck` и `make test` проходят, тесты `permission-remove-*` зелёные без правок

## 4. Панель разрешений

- [x] 4.1 Тестами в `src/components/Permissions.test.tsx` покрыть сценарии требований «Кнопка отзыва у разрешения со сроком» и «Поле момента отзыва». Добавить поле «Момент отзыва» `permission-revoked-at` с подсказкой «Пусто — по моменту расчёта» и кнопку «Отозвать» `permission-revoke-<id>`. Проверка: `npx vitest run src/components/Permissions.test.tsx`
- [x] 4.2 Тестами покрыть сценарии требований:
  - «Отзыв на момент из поля»;
  - «Пустое поле — отзыв по моменту расчёта»;
  - «Момент отзыва не задан»;
  - «Момент отзыва раньше окончания срока»;
  - «Отзыв меняет ровно одну запись».
  
  В `localStorage` сверять поле `revokedAt`. Показывать тексты `RevokeResult` в `permission-message`. Проверка: тесты проходят
- [x] 4.3 Тестами покрыть новые сценарии MODIFIED-требований «Дубликат — тот же получатель, сервис и интервал» («Повторная выдача после отзыва») и «Список разрешений показывает срок» («Отозванное разрешение в списке»). Дописывать `, отозвано <момент>` в `describeTerm`. Проверка: прежние сценарии этих требований зелёные без правок
- [x] 4.4 Тестами покрыть сценарии «Загрузка файла с отзывом у постоянного разрешения» и «Нет кнопок отзыва после импорта прежнего файла». Добавить строки `permission-management` и оставшиеся строки `config-import` в `openspec/traceability.md`. Переименовать в нём требование «Отзыв временного разрешения — удаление записи» в «Удаление разрешения». Проверка: `npx vitest run src/components/Permissions.test.tsx`

## 5. Ответ экрана проверки

- [x] 5.1 Тестами в `src/components/App.test.tsx` покрыть сценарии требования «Ответ до и после момента отзыва»: отзыв выполнять кнопкой `permission-revoke-<id>`, момент менять через `evaluation-time`. Проверка: `npx vitest run src/components/App.test.tsx`
- [x] 5.2 Тестами покрыть сценарии требования «Отзыв не снимает другие источники на экране»:
  - прямое при группе;
  - одно из двух прямых;
  - разрешение группы;
  - удаление рядом с отозванным.
  
  Добавить строки `access-check-screen` в `openspec/traceability.md`. Проверка: у каждого сценария всех четырёх дельт есть строка с файлом и строкой теста

## 6. Итоговые проверки

- [x] 6.1 Сверить дифф с `docs/architecture.md` и `docs/security-requirements.md`. Проверка:
  - `grep -rnE "fetch|XMLHttpRequest|sendBeacon|WebSocket" src` пуст;
  - компоненты импортируют только `../app`;
  - `git diff main -- src/components | grep -E '^-.*data-testid'` не показывает переименованных идентификаторов;
  - `seed.ts` не изменён.
- [x] 6.2 Вручную в `make dev` выдать Вере разрешение на «Учёт» на срок, отозвать его кнопкой «Отозвать» с пустым полем и с заданным моментом и сменить момент расчёта. Проверка: ответ переключается между «Доступ есть» и «Доступа нет» без перезагрузки, строка остаётся в списке с пометкой «отозвано»
- [x] 6.3 Прогнать `make test`, `make lint`, `make lint-arch` и `openspec validate --all --strict`. Проверка: все проходят

## Workflow follow-up

- Независимое ревью для этого изменения не проводится, так решил пользователь.
- Заархивировать изменение (`openspec-archive-change`) и проверить, что `access-calculation`, `access-check-screen`, `config-import` и `permission-management` в `openspec/specs/` обновились. В ADR 0002 заменить путь изменения на путь архива.
