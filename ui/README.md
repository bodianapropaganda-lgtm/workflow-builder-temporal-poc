# Визуальный редактор без Docker

Эта часть необязательна для тестов. Выполните установку и сборку из [основной инструкции](../README.md). Понадобится локальный PostgreSQL с отдельной пустой тестовой БД и пользователем с правом создавать таблицы. В примерах используется PowerShell. Каждый терминал открывайте в корне проекта.

## 1. Backend

Установите DATABASE_URL в текущем сеансе для вашей тестовой БД. Не сохраняйте пароль в репозитории. Запуск с allow-all подходит только для изолированной локальной машины. Не публикуйте порты наружу.

```powershell
if (!$env:DATABASE_URL) {throw 'Set DATABASE_URL for an isolated local database first'}
$env:HOST='127.0.0.1'
$env:PORT='18531'
$env:ALLOWED_ORIGINS='http://127.0.0.1:18542'
$env:WB_AUTH_PORT='allow-all'
$env:ENABLE_WB_LISTING='true'
$env:TEMPORAL_ADDRESS='127.0.0.1:18533'
Set-Location community/apps/backend
pnpm db:migrate
if ($LASTEXITCODE -ne 0) {throw 'Database migration failed'}
node --import tsx src/server.ts
```

## 2. UI

В другом терминале:

```powershell
$env:VITE_BACKEND_URL='http://127.0.0.1:18531'
Set-Location community/apps/ai-studio
pnpm exec vite --host 127.0.0.1 --port 18542 --strictPort
```

## 3. Измените паузу

В третьем терминале выполните `node ui/import.cjs`. Скрипт создаёт новый черновик через локальный backend и печатает URL. Откройте его, выберите Delay, задайте 1s вместо 250ms и дождитесь сохранения. Для повторного редактирования откройте тот же URL. Если диалог знакомства перекрывает холст, нажмите Start exploring.

**Для запуска используйте Java-клиент ниже.** Штатная кнопка Run отправляет задания в другую очередь. В этом примере UI служит для редактирования. Привязка штатных Run/Stop и хранилища истории WB к Java-инициатору в проект не входит.

## 4. Передайте сохранённую схему в тест

Возьмите значение workflowId из адреса в браузере.

```powershell
$workflowId = Read-Host 'workflowId'
Set-Location community/apps/backend
node --import tsx convert.ts $workflowId
if ($LASTEXITCODE -ne 0) {throw 'Graph conversion failed'}
Set-Location ../../..
node run.cjs --dev --local
```

Если тестовый Temporal уже запущен на порту 18533, опустите `--dev`. Скрипт читает черновик, проверяет его стандартной схемой WB и создаёт `interop/local.json` через mapToExecutionModel. С флагом `--local` Java передаёт этот снимок в Workflow. Проверьте длительность TimerStarted в истории или в локальном файле `interop/<Run ID>.json`. По завершении остановите UI и backend через Ctrl+C.

Тест ожидает фиксированную синтетическую ставку, два исхода сделок и одну повторную попытку. Для демонстрации меняйте только задержку в пределах нескольких секунд. Конвертация произвольных недоверенных графов, публикация версий и обработка внешних команд здесь не предусмотрены.
