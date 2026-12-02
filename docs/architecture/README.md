# Архитектура Beta Climb

Скалолаз загружает видео одной попытки и может закрыть приложение. Воркер продолжает обработку, а при следующем открытии в том же браузере пользователь видит статус или готовый разбор. Каждый опубликованный совет привязан к наблюдению, интервалу ролика и источнику по технике.

Шесть листов PDF и общий файл draw.io сохраняют конфигурацию рабочего дерева от 28 ноября 2026 года с S3 и Eliza. В сборке от 2 декабря API и воркер используют общий файловый том. Браузер читает видео через API с поддержкой HTTP Range. Актуальные схемы контекста и контейнеров для показа лежат в [каталоге прототипа](prototype/). [Открыть шесть схем в PDF](beta-climb-c4.pdf) · [Редактировать схемы в draw.io](beta-climb-c4.drawio).

Для защиты прототипа обе схемы описаны в одной модели Structurizr. Контекстная схема показывает, как скалолаз использует Beta Climb и для чего система обращается к шлюзу моделей ИИ. На контейнерной схеме видны опрос статуса через API, очередь задач в PostgreSQL и чтение видео из S3 по подписанной ссылке. [Модель Structurizr DSL](prototype/workspace.dsl) · [Контекст в draw.io](prototype/context.drawio) · [Контейнеры в draw.io](prototype/containers.drawio).

В draw.io блок Beta Climb на первом листе ведёт к контейнерам. Нажатие на веб-клиент, HTTP API или воркер открывает его компоненты, а на исполнитель этапа — граф обработки. Внизу подробных листов есть обратные ссылки. Поле `source` в меню «Изменить данные» (`Edit Data`) содержит путь и номер строки на момент построения схемы. Ссылки ниже учитывают перенос кода воркера в пакеты `app`, `tasks` и `infrastructure`.

Для моделирования использован скилл `c4-codebase-architecture`, для нативного файла diagrams.net — `drawio` от JGraph. [Ревизия C4-скилла](https://github.com/lmammino/c4-codebase-architecture-skill/blob/41b9e00f33d71a0a60ac5fb79ea83bc69e6dbe61/skills/c4-codebase-architecture/SKILL.md) · [Ревизия скилла draw.io](https://github.com/jgraph/drawio-mcp/blob/b7941af5541ba45edb72d6db164302294bf6cb40/plugins/codex/drawio/skills/drawio/SKILL.md).

| Лист | Что на нём искать |
| --- | --- |
| [1 · Контекст, C4 L1](beta-climb-c4.pdf#page=1) | Цель скалолаза, граница Beta Climb и роль внешнего сервиса Eliza. |
| [2 · Контейнеры, C4 L2](beta-climb-c4.pdf#page=2) | Веб-клиент, Nginx, Java API, Python-воркер, PostgreSQL и приватный S3-бакет. |
| [3 · Веб-клиент, C4 L3](beta-climb-c4.pdf#page=3) | Где выбирают видео, кто опрашивает API и как карточка совета управляет плеером. |
| [4 · API, C4 L3](beta-climb-c4.pdf#page=4) | Профили, владелец попытки, идемпотентная загрузка, очередь и выдача медиа. |
| [5 · Воркер, C4 L3](beta-climb-c4.pdf#page=5) | Планирование, аренда задачи, изоляция вычислений, обмен файлами и проверка советов. |
| [6 · Входы и выходы восьми этапов](beta-climb-c4.pdf#page=6) | Какие этапы могут идти одновременно и какие результаты нужны следующему этапу. |

![Контейнеры Beta Climb в конфигурации с Nginx. API и воркер обращаются к PostgreSQL и S3. Браузер читает видео из бакета по подписанной ссылке, а воркер запрашивает рекомендации у Eliza.](containers.png)

## Путь одной попытки

1. **Профиль.** Клиент создаёт профиль через `POST /api/profiles`, сохраняет полученный UUID в `localStorage` и использует его для чтения и изменения профиля. Попытки дополнительно привязаны к браузеру. Когда клиент обращается к API попыток, `BrowserOwner` читает или выдаёт HttpOnly-cookie `betaclimb-owner`. В БД хранится хеш идентификатора владельца. [Клиент API](../../frontend/src/shared/api/climbApi.ts) · [ProfileController](../../backend/api/src/main/java/ru/betaclimb/controllers/ProfileController.java) · [BrowserOwner](../../backend/api/src/main/java/ru/betaclimb/controllers/BrowserOwner.java).
2. **Загрузка.** Клиент отправляет видео из камеры или галереи как `multipart/form-data` на `POST /api/attempts` с `profileId` и заголовком `Idempotency-Key`. API проверяет профиль и файл, записывает оригинал в S3. Затем в одной транзакции PostgreSQL сохраняет попытку со снимком профиля и первую задачу `prepare_video`. Ответ `202 Accepted` содержит ID и начальный статус. При повторе с тем же ключом для того же владельца и профиля API возвращает существующую попытку. Для лишнего объекта после гонки или подтверждённого отката предусмотрено удаление. [CaptureGuide](../../frontend/src/features/capture/CaptureGuide.tsx) · [AttemptService](../../backend/api/src/main/java/ru/betaclimb/services/AttemptService.java) · [AttemptRepository](../../backend/api/src/main/java/ru/betaclimb/repositories/AttemptRepository.java).
3. **Обработка.** Воркер сам забирает доступную задачу из PostgreSQL. Он скачивает оригинал из S3, проверяет длительность до 60 секунд, готовит MP4 и JPEG-превью. После этого записывает семь задач. Каждая ждёт готовности своих входов. Промежуточные результаты лежат в S3, а ключи этих объектов — в строках очереди. [Подготовка медиа](../../backend/worker/src/service/video/media.py) · [Постановка следующих задач](../../backend/worker/src/tasks/prepare_video.py) · [Публикация файлов](../../backend/worker/src/tasks/stage_task.py).
4. **Рекомендации.** Если есть пригодные измерения, воркер отправляет Eliza текстовое описание наблюдений, контекст спортсмена и принципы техники. В запрос попадают опыт, дисциплины и, при согласии, диапазон роста. Клиент HTTPX вызывает chat completions по HTTPS. В коде по умолчанию выбрана модель `glm-5.3-flash`. Воркер сверяет ответ с известными наблюдениями и источниками и сохраняет до трёх советов с таймкодами. При отсутствии пригодных наблюдений публикует ограничения съёмки без вызова модели. [Сборка и проверка советов](../../backend/worker/src/service/feedback/generation.py) · [Клиент Eliza](../../backend/worker/src/infrastructure/chat.py).
5. **Просмотр.** Пока статус равен `processing`, клиент делает `GET /api/attempts/{id}?profileId=…`, начиная через 2 с и планируя следующий опрос через 2,5 с после предыдущего. Для видео и превью API проверяет владельца и профиль и возвращает `307 Temporary Redirect`. Браузер читает байты напрямую из приватного бакета по подписанному GET, действующему 15 минут. При выборе совета плеер переходит к началу соответствующего интервала. [SessionProvider](../../frontend/src/app/session.tsx) · [AttemptController](../../backend/api/src/main/java/ru/betaclimb/controllers/AttemptController.java) · [Подпись URL](../../backend/api/src/main/java/ru/betaclimb/services/VideoStorage.java) · [Экран разбора](../../frontend/src/pages/AnalysisPage.tsx).

## Границы и компоненты

| Контейнер | Что делает и с кем взаимодействует |
| --- | --- |
| Веб-клиент | React, TypeScript, React Router. Маршрутизатор открывает экраны профиля, загрузки, истории и разбора. Экраны используют состояние `SessionProvider` и адаптер `climbApi` для запросов с cookie того же origin. `AttemptStage` отображает видео и разметку. [Маршруты](../../frontend/src/app/router.tsx) · [Сессия](../../frontend/src/app/session.tsx) · [Адаптер](../../frontend/src/shared/api/climbApi.ts) · [Плеер](../../frontend/src/features/analysis/AttemptStage.tsx). |
| Nginx | В варианте Docker Compose раздаёт собранную Vite статику и проксирует `/api/` на `http://api:8080`. Клиентский JavaScript выполняется в браузере. [Dockerfile клиента](../../frontend/Dockerfile) · [Маршруты Nginx](../../frontend/nginx.conf). |
| API | Java 25, Spring Boot 4.1.2, Spring MVC. Путь профиля проходит через `ProfileController → ProfileService → ProfileRepository` (Spring Data JPA). Путь попытки проходит через `AttemptController → AttemptService`. Сервис использует профиль, `AttemptRepository` (Spring JDBC) и `VideoStorage` (AWS SDK v2). При старте Flyway применяет общие миграции. [Сборка и зависимости](../../backend/api/build.gradle.kts) · [Сервис профиля](../../backend/api/src/main/java/ru/betaclimb/services/ProfileService.java) · [Сервис попыток](../../backend/api/src/main/java/ru/betaclimb/services/AttemptService.java) · [Миграции](../../backend/migrations/). |
| Воркер | Python 3.12, asyncio. `WorkerService` запускает циклы восьми этапов. `StageTask` запрашивает работу у `DBManager`, продлевает аренду и публикует файлы через `S3ArtifactStore`. Первые семь этапов выполняются в отдельных дочерних процессах. Восьмой этап вызывает генератор рекомендаций и `ElizaChatClient` из основного процесса. [Точка сборки воркера](../../backend/worker/src/app/main.py) · [Видеопроцесс](../../backend/worker/src/tasks/video_stage_task.py) · [S3-адаптер](../../backend/worker/src/infrastructure/s3.py) · [Этап рекомендаций](../../backend/worker/src/tasks/build_feedback.py). |
| PostgreSQL и S3 | API и воркер используют одну схему PostgreSQL для координации и один бакет для файлов. Доступ Java к PostgreSQL идёт через JDBC, доступ Python — через SQLAlchemy и psycopg 3. Бакет хранит оригинал, подготовленный MP4, превью и JSON каждого следующего этапа. [Соединение воркера](../../backend/worker/src/database/connection.py) · [SQL-публикация результатов](../../backend/worker/src/database/manager.py) · [Формирование ключей S3](../../backend/worker/src/tasks/stage_task.py). |

S3-бакет и БД показаны внутри границы продукта как хранилища его данных. Поставщик инфраструктуры может обслуживать их отдельно. Compose описывает Nginx, API и опциональный PostgreSQL 17 в профиле `local-db`. Для полного сценария воркер запускают отдельной командой `python -m app` и подключают к тем же БД и бакету. [Compose](../../docker/docker-compose.yml) · [Инструкции запуска](../../README.md).

Стрелка на листах 1–5 показывает инициатора запроса или вызова. На листе 6 она ведёт от производителя данных к потребителю. Вариант Compose выбран для показа конкретного сетевого пути. При локальной разработке роль прокси выполняет Vite. В репозитории также заданы отдельные сборки API для Railway и статики для Vercel. [Конфигурация Vite](../../frontend/vite.config.ts) · [Railway](../../railway.toml) · [Vercel](../../vercel.json).

## Что читает каждый этап воркера

| Этап | Вход | Что публикует |
| --- | --- | --- |
| `prepare_video` | Оригинал из S3 | MP4 H.264, 30 кадров/с, единая шкала времени и JPEG-превью. FFprobe и FFmpeg проверяют и нормализуют запись. |
| `detect_holds` | MP4 | YOLO находит ограничивающие прямоугольники зацепок на фоне стены. |
| `track_pose` | MP4 | MediaPipe Pose Landmarker строит ряды 2D-точек тела. OpenCV проверяет, совпадает ли положение стены с исходным кадром. |
| `segment_holds` | MP4 и результат `detect_holds` | MobileSAM выделяет маски. В результат входят контур, цвет и положение зацепки. |
| `match_contacts` | `segment_holds` и `track_pose` | Последовательности предполагаемых контактов кистей и стоп с зацепками и интервалы наблюдений. В рабочем дереве временной декодер использует рамки зацепок, а для прежних артефактов с одними полигонами сохранён отдельный путь. |
| `infer_route` | `segment_holds` и `match_contacts` | Гипотеза о цвете трассы с опорными зацепками либо статус `unknown`. Если контакты уже содержат оценку трассы, этап публикует её. |
| `find_episodes` | `segment_holds`, `track_pose`, `match_contacts`, `infer_route` | Хронология попытки с движениями, измерениями, интервалами контактов и ограничениями видимости. |
| `build_feedback` | `find_episodes`, снимок профиля, локальная библиотека техники | Проверенные советы или ограничения, длительность и итоговый разбор. |

Поиск зацепок и оценка позы готовы к запуску сразу после подготовки MP4. Фактическое число одновременных этапов одного процесса задаёт `CONCURRENCY`, по умолчанию 1. [Классы этапов и их входы](../../backend/worker/src/tasks/) · [Настройки исполнения](../../backend/worker/src/app/settings.py) · [Зацепки](../../backend/worker/src/service/video/holds.py) · [Поза](../../backend/worker/src/service/video/pose.py) · [Декодер последовательностей](../../backend/worker/src/service/analysis/hold_sequence.py) · [Контакты, трасса и эпизоды](../../backend/worker/src/service/analysis/).

Рабочий код читает веса YOLO, MobileSAM и MediaPipe с диска воркера. В `frontend/ratpoc` лежат прототип, загрузчик весов и средства оценки. В `research/contact-analysis` и `backend/worker/evaluation` собраны эксперименты и сверка с экспертной разметкой. Эти инструменты запускают отдельно от пользовательской загрузки видео. [Прототип и данные](../../frontend/ratpoc/README.md) · [Исследование контактов](../../research/contact-analysis/REPORT.md) · [Сверка с тренерами](../../backend/worker/evaluation/README.md).

## Где зафиксирован результат

| Таблица PostgreSQL | Кто записывает | Для чего читают |
| --- | --- | --- |
| `athlete_profiles` | API создаёт и обновляет профиль | API загружает профиль по UUID и копирует параметры в попытку при приёме видео. |
| `videos` | API создаёт попытку. Воркер обновляет стадию, статус, длительность, ключи медиа и итоговый `result_data` | API отдаёт историю, текущий статус и разбор. Воркер использует источник и снимок профиля. |
| `tasks` | API создаёт первую задачу. Воркер создаёт остальные и обновляет аренду, число попыток, результат и ошибки | Воркер выбирает готовые задачи и находит ключи входных артефактов. Уникальная пара `(video_id, type)` соответствует одному этапу данной попытки. |
| `video_analyzation_comments` | Воркер сохраняет таймкод и действие для опубликованных советов | Это отдельная проекция советов. Для экрана разбора Java API читает `videos.result_data`. |

Воркер захватывает строку через `FOR UPDATE SKIP LOCKED`. Завершение задачи и изменение статуса видео требуют действующей аренды. На финальном этапе результат, готовность видео и строки комментариев фиксируются в одной транзакции. Статус `ready` означает готовый разбор, `limited` — готовый разбор с ограничениями, `rejected` — неподходящую запись, `failed` — ошибку обработки. [Миграция конвейера](../../backend/migrations/V5__video_pipeline.sql) · [Захват и публикация](../../backend/worker/src/database/manager.py) · [Чтение попытки](../../backend/api/src/main/java/ru/betaclimb/repositories/AttemptRepository.java).

## Сверка с презентацией в docs/reports

| Что было на слайде | Что подтверждено в рабочем дереве |
| --- | --- |
| 4 · Администратор настраивает систему по HTTPS | В клиенте и контроллерах реализованы пользовательские маршруты профиля и попыток. Параметры сервера задаются при запуске. Единственный пользовательский актор, показанный на L1, — скалолаз. [Маршрутизатор](../../frontend/src/app/router.tsx) · [Контроллеры API](../../backend/api/src/main/java/ru/betaclimb/controllers/). |
| 5–6 · TLS у Nginx, клиент получает события API | Репозиторная конфигурация Nginx слушает HTTP на 80 и 8080. В приложении клиент опрашивает REST API по таймеру. Возможное внешнее завершение TLS относится к окружению. [Nginx](../../frontend/nginx.conf) · [Цикл опроса](../../frontend/src/app/session.tsx). |
| 5–6 · Передача видео и внешний LLM обозначены обобщённо, предусмотрен шаблон при недоступности модели | Браузер загружает оригинал через API, а видео и превью читает из S3 по подписанному редиректу. Eliza получает структурированные наблюдения через chat completions. Повторяемая сетевая ошибка ведёт к повтору задачи, при окончательной ошибке выставляется `failed`. Разбор с ограничениями также может возникнуть при нехватке наблюдений или после проверки ответа модели. [HTTP-контроллер](../../backend/api/src/main/java/ru/betaclimb/controllers/AttemptController.java) · [Клиент Eliza](../../backend/worker/src/infrastructure/chat.py) · [Обработка ошибок модели](../../backend/worker/src/tasks/build_feedback.py) · [Валидация результата](../../backend/worker/src/service/feedback/generation.py). |
| 6 · Для воркера указан GPU | Детектор YOLO, сегментатор MobileSAM и оценка позы MediaPipe явно выбирают CPU. [Зацепки](../../backend/worker/src/service/video/holds.py) · [Поза](../../backend/worker/src/service/video/pose.py). |
| 9 · Предложена аренда около 10 минут | По умолчанию аренда длится 90 с, продление происходит каждые 30 с, максимум — три попытки этапа. Отдельный лимит в 600 с применяется к одному запуску дочернего видеопроцесса. [Параметры очереди](../../backend/worker/src/database/settings.py) · [Тайм-аут этапа](../../backend/worker/src/tasks/settings.py). |

Номера слайдов относятся к [исходной презентации RAT POC](../reports/RAT_POC_Непорожнев_Пустовой_Родманич.pdf). Поведение при повторной загрузке и откате воспроизводят [интеграционные тесты API](../../backend/api/src/test/java/ru/betaclimb/AttemptApiTests.java). Захват задач и публикацию артефактов проверяют [тесты очереди](../../backend/worker/tests/test_queue.py) и [тесты публикации](../../backend/worker/tests/test_publication.py).
