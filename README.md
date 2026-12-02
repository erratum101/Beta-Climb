# Beta Climb

Прототип сохраняет профиль скалолаза и разбирает видео одной попытки. Через мобильный интерфейс можно загрузить ролик, закрыть приложение, затем открыть разбор в истории и перейти от совета к соответствующему моменту видео.

[Порядок показа прототипа и схемы C4](docs/prototype/README.md)

## API и интерфейс

Команды ниже выполняются из корня репозитория. API и воркер используют общую папку с видео и одну схему PostgreSQL. Для анализа всего пролаза нужны Python 3.12, Poetry 2, FFmpeg с `ffprobe` и `libx264`, а для выдачи советов — доступ к текстовой модели.

1. Создайте локальный `.env` по [шаблону](.env.example). Для DeepSeek задайте `DEEPSEEK_API_KEY`. В шаблоне указана модель `deepseek-flash`. Для текстового воркера через Eliza задайте `MEMORY_ELIZA_OAUTH_TOKEN`, `LLM__URL=https://api.eliza.yandex.net/raw/zai/v1/chat/completions` и `LLM__MODEL=glm-5.3-flash`. Вариант Eliza поддерживает `LLM__REASONING_EFFORT`. [Модели DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/)
2. Заполните `docker/.env.managed` по [примеру PostgreSQL](docker/.env.managed.example). Пользователю БД нужны права для миграций в схеме `betaclimb`. На хосте Compose ожидает сертификат PostgreSQL в `~/.cloud-certs/root.crt`. Внутри контейнера тот же файл доступен по пути `/certs/root.crt`.
3. Соберите и запустите API и UI. На macOS с отдельно установленным Homebrew Compose замените `docker compose` на `docker-compose`, если плагин недоступен в Docker CLI.

```sh
# Выполните в терминале, из которого запускаете Compose и затем воркер.
export HOST_MEDIA_DIR="$PWD/data/media" STORAGE_DIR="$PWD/data/media"
export FRAME_REVIEW_ENABLED=false
mkdir -p "$HOST_MEDIA_DIR"
docker compose --env-file .env -f docker/docker-compose.yml up -d --build api frontend
docker compose --env-file .env -f docker/docker-compose.yml ps
```

При запуске API Flyway применяет миграции в `betaclimb`. [V5](backend/migrations/V5__video_pipeline.sql) расширяет существующие таблицы `videos` и `tasks` полями владельца, снимка профиля, результата и аренды задачи. Compose монтирует `HOST_MEDIA_DIR` в API как `/data/media`. Локальный воркер открывает те же файлы через абсолютный `STORAGE_DIR`. При запуске без `HOST_MEDIA_DIR` Compose использует существующий именованный том `api_media`.

## Python-воркер

В отдельном терминале, начиная из корня репозитория, установите окружение из `backend/worker/poetry.lock`. Следующие команды рассчитаны на macOS/Linux.

```sh
cd backend/worker
poetry env use 3.12
poetry install
ffmpeg -version
ffprobe -version
```

В `MODELS_DIR` передаётся папка с тремя файлами весов — `holds.pt`, `mobile_sam.pt` и `pose_landmarker_heavy.task`. Можно указать абсолютный путь к уже скачанной папке `web_services/ratpoc/assets/models`. Для новой копии проекта скрипт RatPoC скачает веса и три размеченных демонстрационных ролика. Адреса источников и контрольные суммы SHA-256 приведены в [манифесте](frontend/ratpoc/sources.json).

```sh
poetry run python ../../frontend/ratpoc/fetch_assets.py
```

Запустите воркер из той же папки `backend/worker`. При старте `app` загружает настройки PostgreSQL, очереди, хранилища, модели и этапов из окружения. `ENV_FILES` перечисляет dotenv-файлы через двоеточие, уже экспортированные переменные имеют приоритет. `PGSSLROOTCERT` указывает путь на хосте и заменяет путь контейнера в строке подключения. `CONCURRENCY=1` ограничивает этот процесс одним одновременно исполняющимся этапом. На машине с достаточной памятью значение можно увеличить для обработки независимых задач.

```sh
DB_SCHEMA=betaclimb PGSSLROOTCERT="$HOME/.cloud-certs/root.crt" \
  ENV_FILES=../../.env:../../docker/.env.managed \
  MODELS_DIR=../../frontend/ratpoc/assets/models CONCURRENCY=1 \
  poetry run python -m app
```

## Разработка с локальным PostgreSQL

1. Создайте `docker/.env.managed` по примеру из предыдущего раздела, чтобы Compose мог загрузить конфигурацию. Для запуска только локальной БД выполните `docker compose -f docker/docker-compose.yml --profile local-db up -d db`. Можно также использовать установленный PostgreSQL.
2. Из корня проекта задайте переменные в терминалах API и воркера.

```sh
export DB_URL=jdbc:postgresql://127.0.0.1:5433/betaclimb DB_SCHEMA=betaclimb
export DB_USERNAME=betaclimb DB_PASSWORD=betaclimb
export STORAGE_DIR="$PWD/data/media" FRAME_REVIEW_ENABLED=false
```

3. Из `backend/api` запустите `./gradlew bootRun` с JDK 25. Flyway подготовит схему. Из `backend/worker` запустите `ENV_FILES=../../.env MODELS_DIR=../../frontend/ratpoc/assets/models poetry run python -m app`.
4. В `frontend` выполните `npm ci`, затем `BETA_API_TARGET=http://127.0.0.1:8080 npm run dev -- --host 127.0.0.1`. Откройте [локальный интерфейс](http://127.0.0.1:5173/app?source=home). Без `BETA_API_TARGET` Vite использует API Railway.

## Проверка в браузере

Откройте [приложение](http://localhost:5174/app?source=home) в браузере на компьютере. [Главная страница](http://localhost:5174/) показывает лендинг. Порт Compose привязан к loopback компьютера.

Создайте профиль и загрузите один ролик длительностью до 60 секунд и размером до 250 МБ. Подойдёт `frontend/ratpoc/assets/clips/p3_orange.mp4` после скачивания набора. В режиме полного анализа API сохраняет оригинал в общей папке и ставит первую задачу в PostgreSQL. Воркер нормализует видео, выделяет зацепки и их маски, отслеживает 2D-позу, сопоставляет конечности с зацепками и оценивает трассу. Модель получает наблюдаемые эпизоды и материалы по технике. Разбор содержит до трёх советов, для каждого доступны интервал видео и источник. При нехватке данных результат может содержать только ограничения съёмки.

История попыток и воспроизведение привязаны к профилю и cookie браузера. API проверяет владельца и выдаёт файл из общей папки. Видеоплеер может запрашивать отдельные диапазоны байтов через HTTP Range. Для повторного просмотра используйте тот же браузер.

При включённом `FRAME_REVIEW_ENABLED=true` API также может выполнить быстрый разбор по одному кадру без воркера. Для этого нужны ключ DeepSeek у API и запрос с `review=true` и кадром. Для оценки контактов по всему видео используйте `FRAME_REVIEW_ENABLED=false`.

## Как изменить разбор

Код воркера находится в `backend/worker/src`. Пакет `app` собирает зависимости и запускает процесс, `tasks` управляет этапами, а `database` работает с очередью и результатами в PostgreSQL. В `service/video` находятся подготовка кадров и распознавание, в `service/analysis` — контакты, трасса и эпизоды, в `service/feedback` — формирование и проверка рекомендаций. Адаптеры хранилища и моделей находятся в `infrastructure`. [Видеоанализ](backend/worker/src/service/video) · [Проверка рекомендаций](backend/worker/src/service/feedback/generation.py) · [Общая папка](backend/worker/src/infrastructure/files.py) · [Клиент модели](backend/worker/src/infrastructure/chat.py).

Каждый из восьми этапов очереди — отдельная периодическая задача в [tasks](backend/worker/src/tasks). Класс этапа объявляет `inputs` — этапы, чьи результаты он читает, — и берёт из очереди только свои строки, когда все входы готовы. Общий цикл запуска задан в [IntervalTask](backend/worker/src/tasks/interval_task.py), захват строки, аренда и публикация — в [StageTask](backend/worker/src/tasks/stage_task.py), а зависимости воркера собирает [app/main.py](backend/worker/src/app/main.py). Период опроса и число параллельных циклов задаются для этапа через окружение, например `TRACK_POSE_TASK__PERIOD=2`. После нормализации видео могут параллельно выполняться поиск зацепок и отслеживание позы. Маски зацепок и координаты конечностей сопоставляются по времени. Затем воркер оценивает цвет трассы, собирает наблюдения за весь пролаз и передаёт их модели. Асинхронный [DBManager](backend/worker/src/database/manager.py) распределяет задачи через PostgreSQL, используя [типизированные модели SQLAlchemy](backend/worker/src/database/models.py). Структуру таблиц задают миграции Flyway, общие для Java API и воркера.

Ожидания от тренера, ограничения ракурса и формат ответа задаёт [системный промпт](backend/worker/src/service/prompts/climbing_coach.ru.md). [Библиотека техники](backend/worker/src/service/knowledge/climbing.ru.json) содержит принципы и реестр публикаций. Для каждого принципа указаны фаза движения, условия применения, видимый признак, альтернативное объяснение и ограничения камеры. Можно добавить принцип и его источники в JSON без изменений в коде. LLM выбирает эпизод, интерпретацию и упражнение по данным конкретного видео. Идентификаторы принципов связывают объяснение с публикациями.

## Что проверяют тесты

```sh
# Из backend/worker
poetry run python -m unittest discover -s tests -v
```

Тесты воркера проверяют длительность видео, видимость движений, формат ответа LLM и привязку советов к исходным наблюдениям. Тестовые HTTP-вызовы используют локальный транспорт. Чтобы включить интеграционные тесты очереди, задайте `BETA_TEST_DATABASE_URL` со строкой подключения к тестовому PostgreSQL. Тесты создают временные схемы, применяют миграции, проверяют конкурентный захват, повтор задачи и публикацию результата, затем удаляют свои схемы. Для сквозной проверки через браузер нужны запущенный воркер, PostgreSQL, общая папка с медиа и доступ к модели.

На контрольных видео The Way Up воркер определил цвет трассы в трёх из восьми новых записей. В пяти случаях данных оказалось недостаточно. Для оценки контакта отдельно сверяются конечность, зацепка и интервал. Для проверки советов по технике есть офлайн-инструмент сравнения с комментариями тренеров из Ego-Exo4D. Для съёмки предпочтительны одна видимая фигура и неподвижная камера. [Результаты сквозной проверки и распознавания](backend/worker/VERIFICATION.md) · [Оценка советов на Ego-Exo4D](backend/worker/evaluation/README.md) · [Веса и данные](frontend/ratpoc/SOURCES.md)
