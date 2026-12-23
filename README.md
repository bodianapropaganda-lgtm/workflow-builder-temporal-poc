# Workflow Builder × Temporal · Java + TypeScript

Демонстрация обработки двух синтетических сделок. Java запускает граф Workflow Builder через Temporal. Граф исполняется TypeScript-воркером и вызывает Java Activities на отдельной очереди того же Temporal Server. Собственный HTTP-сервис между воркерами не требуется.

```mermaid
flowchart LR
  A[Java client] --> B[Temporal]
  B --> C[Workflow Builder / TypeScript]
  C --> D[Fanout / Java]
  D --> E[ChildrenStatus / Java]
  E --> F{Decision}
  F -- WAIT --> G[Delay 250 ms]
  G --> E
  F -- COMPLETED --> H[FinalizeRoot / Java]
  F -- FAILED --> I[FinalizeRoot / Java]
```

Java запускает два независимых тестовых Workflow. Сигнал теста разрешает сделкам завершиться после первого опроса. Возврат к ChildrenStatus выполняет планировщик графа. Журнал и дедупликация моделируются в памяти JVM. Ставка и дата заданы в тестовом графе, финансовые расчёты и корпоративные сервисы отсутствуют.

## Запуск без Docker

Нужны Git, Node.js **22.12.0**, pnpm **10.17.0**, JDK 17+ (проверено на 18), Maven 3 и Temporal CLI в PATH. Нужен доступ к GitHub, npm и Maven Central для установки зависимостей. Используйте короткий путь без пробелов на Windows, например D:\\lab. Команды ниже запускаются из корня этого репозитория.

```sh
git clone https://github.com/bodianapropaganda-lgtm/workflow-builder-temporal-poc.git
cd workflow-builder-temporal-poc
node prepare.cjs
pnpm -C community install --frozen-lockfile
pnpm -C community build:temporal

cd interop
mvn org.apache.maven.plugins:maven-dependency-plugin:3.8.1:copy-dependencies -DoutputDirectory=lib
javac -encoding UTF-8 -cp "lib/*" JavaSide.java ActivityContractDump.java
cd ..

node run.cjs --dev
```

`prepare.cjs` клонирует [Workflow Builder Community](https://github.com/synergycodes/workflowbuilder/tree/e06dd7348d173aa90964862e0a3e4a3c85820afc) в **отдельный** каталог `community/`, применяет [патч цикла](patches/loop-core.patch), подключает палитру и копирует исходники TS. Скрипт можно повторить после изменения файлов в `probe/` и `ui/`. Скопированные файлы в community будут обновлены. Не используйте для этого каталог своей рабочей разработки.

`--dev` запускает временный Temporal на 127.0.0.1:18533, UI на 18534 и останавливает свой сервер после проверки. PostgreSQL для этих тестов не нужен. Если хотите рассмотреть историю в браузере, запустите в отдельном терминале:

```sh
temporal server start-dev --ip 127.0.0.1 --port 18533 --ui-port 18534
```

Затем выполните `node run.cjs` без флага. В выводе будут ссылки на [Temporal UI](http://127.0.0.1:18534). Используйте отдельный тестовый сервер с namespace default и свободными очередями `WbFixingV1Lab`, `FixingIndexProcessLab`, `FixingTradeProcessLab`. Не запускайте несколько копий одновременно.

## Что проверяет тест

| Сценарий | Итог корня | Новых сделок | Что важно |
|---|---|---:|---|
| Обе успешны | COMPLETED | 2 | Есть хотя бы один сработавший таймер |
| Ошибка первой | FAILED | 2 | В отчёт попадает T1 |
| Повтор упавшего корня | FAILED | 0 | Прежний Workflow ID, новый Run ID, те же дети и их результаты |

Два исхода FAILED ожидаемы. Успешный прогон заканчивается строкой `PASS: success, child failure, deduplicated retry and three replays.` В `interop/audit.json` сохраняются извлечённые вызовы, счётчики и ссылки, в `interop/test.log` — диагностика. Тест проверяет историю и выполняет replay каждого запуска. Артефакты выполнения исключены из Git.

Дополнительные проверки:

```sh
pnpm -C community --filter @workflow-builder/execution-core test
pnpm -C community exec tsc --noEmit -p apps/execution-worker/interop-probe/tsconfig.json
```

## Редактор и сохранённая схема

[Инструкция для визуального редактора](ui/README.md) описывает необязательный локальный запуск UI с PostgreSQL. [Снимок холста](ui/diagram.json) и [исполняемый граф](interop/definition.json) — разные форматы. Для проверки преобразования без базы и браузера:

```sh
cd community/apps/backend
node --import tsx convert.ts
cd ../../..
node run.cjs --dev --local
```

## Где смотреть код

- [Входной Workflow](probe/workflow.ts) использует createRunWorkflow. Каждый Run ID получает свой идентификатор журнала.
- [Перехватчик](probe/route.ts) меняет команду executeNode до планирования Activity. Сохраняет технические действия WB и передаёт бизнес-вызовы в Java.
- [Воркер](probe/worker.ts) регистрирует Trigger, Decision, Delay и локальную проверку полей. События WB пишет в файл.
- [JavaSide](interop/JavaSide.java) содержит тестовый клиент, воркеры и три сценария. [ActivityContractDump](interop/ActivityContractDump.java) показывает реальные имена методов Java SDK для проверки контрактов.
- [Аудит](interop/audit.cjs) проверяет типы Activity, очереди, идентификаторы, результаты и повторы по Event History.

## Ограничения

Поддерживается один цикл чтения с Decision и Delay. Лабораторный лимит от 1 до 100 проверок, по умолчанию 12. Путь TIMEOUT есть на холсте, но не входит в три теста. Проверка финализации в Java рассчитана только на закрытые тестовые сделки. Для переноса в приложение нужно сверить DTO и очереди, заменить тестовый журнал, определить обработку таймаута, отмены и незавершённых маршрутов, обеспечить идемпотентность и закрепить версию графа на запуск. Служебные Activity WB увеличивают историю.

Проект предназначен для локальных экспериментов с синтетическими данными. Не подключайте к рабочим очередям и не исполняйте недоверенные схемы.

[Apache License 2.0](LICENSE). В основе патча — модифицированные файлы Workflow Builder Community компании Synergy Codes. Исходная ревизия указана выше. Изменения добавляют распознавание цикла, повторное планирование, счётчик итераций, восстановление входов и тесты.
