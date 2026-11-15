# TTL HR

Новый внутренний HR-продукт TTL. Полное production-ТЗ: [docs/TZ_TTL_HR_PRODUCTION_v1.1.md](docs/TZ_TTL_HR_PRODUCTION_v1.1.md). Подтверждённые кадровые правила: [docs/HR_DECISIONS_2026-11-15.md](docs/HR_DECISIONS_2026-11-15.md). Актуальная схема подразделений: [docs/ORG_STRUCTURE_2026-05-19.md](docs/ORG_STRUCTURE_2026-05-19.md).

В ветке `main` пока работает только **bootstrap-контейнер** для проверки подключения приватного GitHub-репозитория к VPS2 через Coolify. Ветка `codex/foundation` содержит первый локальный рабочий срез: вход с паролем и TOTP, защищённую сессию и просмотр подтверждённой структуры компании. Кадровые карточки и production-развёртывание этого среза ещё не выполнены.

## Локальный запуск первого среза

Требуются Node.js 22+, pnpm 11 и Docker. Из корня репозитория:

1. Создайте `.env` по `.env.example`. Укажите случайный пароль PostgreSQL и необходимые для API `DATABASE_URL`, `APP_ENV=local`, `APP_ORIGIN=http://localhost:3000`, `API_PORT=3001`, `MFA_ENCRYPTION_KEY` и `CSRF_SECRET`. Оба ключа — по 32 случайных байта в base64. Файл `.env` исключён из Git.
2. Выполните `pnpm install`, затем `pnpm db:up`.
3. Выполните `pnpm build` и `pnpm --filter @ttl-hr/api migrate`.
4. В личном терминале выполните `pnpm --filter @ttl-hr/api bootstrap:admin`. Команда попросит email, имя, пароль, покажет одноразовую ссылку для добавления TOTP в приложение аутентификации и проверит текущий код. Не пересылайте эту ссылку и код.
5. В двух терминалах запустите `pnpm --filter @ttl-hr/api start` и `pnpm --filter @ttl-hr/web dev`. Откройте `http://localhost:3000/login`.

Проверки: `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm lint`. Интеграционный тест API требует запущенного локального PostgreSQL и применённой миграции; он создаёт и удаляет временного пользователя.

## Проверка контейнера

Контейнер слушает порт `3000` внутри Docker. `GET /health` возвращает `200` и JSON со статусом `ok`. Корневая страница показывает статус разработки. Секреты и персональные данные в образ не включаются.

Локально: `docker build -t ttl-hr-bootstrap .`, затем `docker run --rm -p 127.0.0.1:3000:3000 ttl-hr-bootstrap` и открыть `http://127.0.0.1:3000/health`.

## Развёртывание

Coolify на VPS2: проект `HR-TTL-NEW`, окружение `production`, источник `TimMadibaev/HR-TTL-NEW`, ветка `main`, сборка из корневого `Dockerfile`, внутренний порт `3000`. Доступ к репозиторию выполняется отдельным deploy key только для чтения. Утверждённый production-домен: <https://hr.madibaev.online/>. Сейчас там работает только bootstrap-контейнер: кадровых функций и персональных данных нет. Постоянная staging-среда не требуется; релизы проверяются локально и, при необходимости, во временном изолированном контуре.
