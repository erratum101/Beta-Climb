workspace "Beta Climb" "Архитектура прототипа разбора скалолазной попытки." {
    !impliedRelationships false

    model {
        climber = person "Скалолаз" "Снимает попытку и разбирает свои движения."

        beta = softwareSystem "Beta Climb" "Анализирует попытку и показывает видео с советами по технике." {
            web = container "Веб-клиент" "Загрузка, история попыток и видеоплеер с разбором." "React / TypeScript"
            api = container "API попыток и профилей" "Проверяет владельца, выдаёт медиа и запускает анализ." "Java / Spring Boot"
            media = container "Общий том с файлами" "Исходные видео, превью и результаты этапов анализа." "STORAGE_DIR" "Хранилище"
            db = container "База данных и очередь" "Профили, попытки, задачи и готовые разборы." "PostgreSQL" "Хранилище"
            worker = container "Воркер видеоанализа" "Распознаёт опоры и движения, выделяет эпизоды и проверяет советы." "Python / asyncio"
        }

        deepseek = softwareSystem "DeepSeek" "Даёт советы по кадру или по текстовым наблюдениям." "Внешняя система"
        eliza = softwareSystem "Eliza" "По выбору воркера даёт советы по текстовым наблюдениям." "Внешняя система"

        climber -> beta "Загружает видео и смотрит разбор"
        beta -> deepseek "Кадр или текст наблюдений"
        beta -> eliza "Текст наблюдений при выборе Eliza"
        climber -> web "Загружает попытку и открывает разбор"
        web -> api "Загружает видео, получает разбор, видео и превью владельца" "HTTP через Nginx • Range для видео"
        api -> media "Пишет исходник, читает видео и превью" "Файловая система"
        api -> db "Сохраняет попытку и результат или ставит задачу" "PostgreSQL"
        worker -> media "Читает видео, пишет превью и результаты этапов" "Файловая система"
        worker -> db "Берёт задачи, публикует разбор" "PostgreSQL"
        api -> deepseek "Быстрый разбор кадра" "HTTPS • JPEG"
        worker -> deepseek "Советы по наблюдениям" "HTTPS • текст"
        worker -> eliza "Советы при выборе Eliza" "HTTPS • текст"
    }

    views {
        systemContext beta "1-context" {
            title "C4 L1 · Контекст Beta Climb"
            description "Кто разбирает попытку и какие внешние модели дают советы."
            include *
            autoLayout tb 220 140
        }

        container beta "2-container" {
            title "C4 L2 · Контейнеры Beta Climb"
            description "Общий том, выдача медиа через API, полный анализ и быстрый разбор кадра."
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
