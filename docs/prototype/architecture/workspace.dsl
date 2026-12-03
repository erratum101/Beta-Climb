workspace "Beta Climb" "Архитектура прототипа разбора скалолазной попытки по видео." {
    !impliedRelationships false

    model {
        climber = person "Скалолаз" "Снимает попытку на скалодроме и разбирает свои движения."

        beta = softwareSystem "Beta Climb" "Анализирует видео и привязывает советы по технике к моментам попытки." {
            web = container "Веб-клиент" "Показывает профиль, историю попыток и видеоплеер с разбором." "React / TypeScript"
            api = container "API попыток и профилей" "Принимает видео, ставит первую задачу и выдает статус и результат." "Java / Spring Boot"
            media = container "Хранилище видео" "Хранит исходники, видео для плеера, превью и результаты этапов анализа." "S3-совместимый бакет" "Хранилище"
            db = container "База данных и очередь" "Хранит профили, попытки, задачи обработки и готовые разборы." "PostgreSQL" "Хранилище"
            worker = container "Воркер видеоанализа" "Распознает зацепки и позу, выделяет эпизоды и проверяет советы." "Python / asyncio"
        }

        modelGateway = softwareSystem "Шлюз моделей ИИ" "Предлагает советы по технике на основе наблюдений из видео." "Внешняя система"

        climber -> beta "Загружает видео и смотрит разбор"
        beta -> modelGateway "Запрашивает советы по технике"

        climber -> web "Загружает попытку и открывает разбор"
        web -> api "Загружает видео, опрашивает статус и получает разбор" "HTTP через Nginx / multipart и JSON"
        web -> media "Читает видео по подписанной ссылке" "HTTPS / GET"
        api -> media "Сохраняет исходное видео" "S3 API / HTTPS"
        api -> db "Сохраняет попытку, ставит задачу и читает готовый разбор" "Протокол PostgreSQL"
        worker -> db "Забирает задачи и публикует результаты обработки" "Протокол PostgreSQL"
        worker -> media "Читает видео и сохраняет результаты этапов" "S3 API / HTTPS"
        worker -> modelGateway "Запрашивает советы, когда достаточно наблюдений" "HTTPS / JSON"
    }

    views {
        systemContext beta "1-context" {
            title "C4 L1 · Контекст Beta Climb"
            description "Кто пользуется разбором попытки и у какой внешней системы Beta Climb запрашивает советы."
            include *
            autoLayout tb 220 140
        }

        container beta "2-container" {
            title "C4 L2 · Контейнеры Beta Climb"
            description "Путь видео от загрузки до просмотра разбора. Показаны локальный вход через Nginx и облачный S3 из конфигурации Docker Compose."
            include *
            autoLayout tb 240 180
        }

        terminology {
            person "Человек"
            softwareSystem "Программная система"
            container "Контейнер"
            relationship "Взаимодействие"
        }

        styles {
            element "Element" {
                width 450
                height 235
                fontSize 24
                color #181B1E
            }
            element "Person" {
                shape Person
                background #8FC2F3
                height 290
            }
            element "Software System" {
                shape RoundedBox
                background #5EA9F2
            }
            element "Container" {
                shape RoundedBox
                background #70A6CF
            }
            element "Хранилище" {
                shape Cylinder
            }
            element "Внешняя система" {
                background #A1A1A1
            }
            element "Boundary:SoftwareSystem" {
                color #858A8D
                stroke #858A8D
            }
            relationship "Relationship" {
                style solid
                fontSize 21
                width 320
            }
        }
    }
}
