workspace "Beta Climb" "Архитектура прототипа разбора скалолазной попытки по видео." {
    !impliedRelationships false

    model {
        climber = person "Скалолаз" "Снимает попытку на скалодроме и разбирает свои движения."
        visitor = person "Посетитель" "Знакомится с сервисом на лендинге."

        beta = softwareSystem "Beta Climb" "Анализирует видео и привязывает советы по технике к моментам попытки." {
            web = container "Веб-клиент" "Показывает лендинг, анкету профиля, историю попыток и видео с разбором." "React / TypeScript"
            api = container "API попыток и профилей" "Сохраняет профиль, принимает видео и выдает статус и разбор." "Java / Spring Boot"
            media = container "Хранилище видео" "Хранит исходники, видео для плеера, превью и результаты этапов анализа." "S3-совместимый бакет" "Хранилище"
            db = container "База данных и очередь" "Хранит профили, попытки, задачи обработки и готовые разборы." "PostgreSQL" "Хранилище"
            worker = container "Воркер видеоанализа" "Распознает зацепки и позу, выделяет эпизоды и проверяет советы." "Python / asyncio"
        }

        modelGateway = softwareSystem "Шлюз моделей ИИ" "Предлагает советы по технике на основе наблюдений из видео." "Внешняя система"

        climber -> beta "Создает профиль, загружает видео и смотрит разбор"
        visitor -> beta "Переходит с лендинга к анкете"
        beta -> modelGateway "Запрашивает советы по технике"

        climber -> web "Создает профиль, загружает видео и открывает разбор"
        visitor -> web "Переходит с лендинга к анкете"
        web -> api "Передает профиль и видео, запрашивает статус и разбор" "HTTP через Nginx / multipart и JSON"
        web -> media "Читает видео по подписанной ссылке" "HTTPS / GET"
        api -> media "Сохраняет исходное видео" "S3 API / HTTPS"
        api -> db "Сохраняет профиль и попытку, ставит задачу и читает разбор" "Протокол PostgreSQL"
        worker -> db "Забирает задачи и публикует результаты обработки" "Протокол PostgreSQL"
        worker -> media "Читает видео и сохраняет результаты этапов" "S3 API / HTTPS"
        worker -> modelGateway "Запрашивает советы, когда достаточно наблюдений" "HTTPS / JSON"
    }

    views {
        systemContext beta "1-context" {
            title "C4 L1 · Контекст Beta Climb"
            description "Кто пользуется Beta Climb и где сервис получает советы по технике."
            include *
            autoLayout tb 220 140
        }

        container beta "2-container" {
            title "C4 L2 · Контейнеры Beta Climb"
            description "От создания профиля и загрузки видео до просмотра разбора попытки."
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
