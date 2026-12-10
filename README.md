# SLAY PLP AWARDS 2026

Закрытая премия на React и Next.js App Router. Vinext собирает существующие страницы и Route Handlers для Cloudflare Workers. D1 хранит бюллетени, список допуска и сессии, приватный R2 хранит аватары и клипы. Участники и администраторы входят через Discord OAuth 2.0.

## Локальный запуск

Нужны Node.js 24 и npm. Для полной браузерной приёмки нужен FFmpeg с libx264. Docker не используется.

```bash
npm ci
npm run db:local
npm run dev
```

Сайт откроется на `http://localhost:3179`, админ-панель на `/admin`. Для настоящего локального OAuth скопируйте `.dev.vars.example` в `.dev.vars`, заполните параметры и перезапустите сервер. Production-режим локально запускается через `npm run build` и `npm run preview`. При необходимости передайте Wrangler `--env-file .dev.vars`.

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm audit
npx playwright install chromium
npm run e2e:integration
```

Браузерный сценарий запускает сборку в изолированном Miniflare с тестовыми D1 и R2. OAuth-запросы к Discord перехватываются на уровне тестового рантайма. Приложение не содержит маршрута для подмены входа.

## Discord

1. Создайте приложение в Discord Developer Portal и скопируйте Application ID. На вкладке OAuth2 получите Client Secret.
2. Добавьте Redirect URL `http://localhost:3179/api/auth/discord/callback` для локального запуска и `https://<ваш-домен>/api/auth/discord/callback` для развёртывания. Строки должны точно совпадать с `DISCORD_REDIRECT_URI`. Бот не требуется.
3. В Discord включите «Режим разработчика». В контекстном меню собственного профиля выберите «Копировать ID пользователя». Укажите один или несколько ID через запятую в `ADMIN_DISCORD_IDS`.
4. При необходимости скопируйте ID сервера и ID роли в `DISCORD_GUILD_ID` и `DISCORD_REQUIRED_ROLE_ID`. Сайт запрашивает `identify`, а при проверке сервера также `guilds.members.read`. Проверка выполняется при каждом входе участника. Уход с сервера сам по себе не отзывает сессию до её истечения. Деактивация или отключение права голоса в админ-панели отзывает доступ через D1 сразу. [Discord Developer Portal](https://discord.com/developers/applications) · [Discord OAuth](https://discord.com/developers/docs/topics/oauth2)

Сессия действует 8 часов. В D1 сохраняется только хеш случайного идентификатора. Токены Discord используются во время входа и не сохраняются.

## Cloudflare и развёртывание

```bash
npx wrangler login
npx wrangler d1 create slay-plp-db
npx wrangler r2 bucket create slay-plp-media
```

Скопируйте выданный `database_id` в блок DB в `wrangler.jsonc`. Исходная конфигурация оставляет это поле пустым для локальной работы. Проверьте имена ресурсов и отключённый публичный доступ к R2. Активация R2 может потребовать настройки биллинга. Рабочий домен заранее задайте в Discord Redirect URL. Если нужен `workers.dev`, проверьте поддомен аккаунта в Cloudflare.

```bash
npm run db:remote
npm run build
npm run deploy
npx wrangler secret put APP_ORIGIN
npx wrangler secret put DISCORD_CLIENT_ID
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put DISCORD_REDIRECT_URI
npx wrangler secret put ADMIN_DISCORD_IDS
```

По необходимости добавьте через `wrangler secret put` параметры сервера, роли и `MAX_CLIP_SIZE_MB`. Для автоматизации можно связать ветку `main` с Workers Builds и настроить сборку `npm run build`, тесты и команду `npm run deploy` в одном механизме. Рабочий D1 ID укажите в конфигурации для выбранного окружения. В репозитории настроены проверки GitHub Actions. Рабочие учётные данные и автоматический production-деплой не активированы.

## Голосование и файлы

Добавьте участников вручную в админ-панели. Участник без привязанного Discord может быть кандидатом. Для входа нужны привязанный Discord ID, активность и право голоса. Администратор из серверного списка может зайти в панель без собственной записи участника.

Заполните кандидатов отдельно по номинациям, затем откройте голосование. Бюллетень сохраняется атомарно в D1. Закройте голосование, проверьте итоги и опубликуйте их перед церемонией. Сброс после подтверждения словом «СБРОС» удаляет голоса и снимок публикации.

Аватары до 4 МиБ проверяются по формату и сигнатуре. Видео MP4 и WebM до 50 МиБ по умолчанию потоково пишется в R2 через Worker. Для закрытых объектов каждый запрос проверяет активную сессию. Видео отдаётся потоково с Range. Ретрансляция через тот же домен не требует публичного R2 или CORS. Старые и брошенные объекты удаляются кнопкой «Очистить хранилище». Снимки защищают используемые аватары до сброса.

Лимиты Free учитываются отдельно для Workers, D1 и R2. Workers Free даёт до 100 000 вызовов в день и 10 мс CPU на вызов. D1 Free включает 5 млн чтений и 100 тыс. записей строк в сутки, до 500 МБ на БД. R2 Standard включает 10 ГБ-месяцев, 1 млн операций класса A и 10 млн класса B в месяц. Максимум загрузки приложения ограничен 95 МиБ при лимите входного тела Free 100 МБ. Производительность и фактическое потребление проверьте в Cloudflare Analytics после развёртывания. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) · [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) · [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

## Резервные копии и ручная проверка

Экспорт администратора содержит отчёт. Для полного восстановления отдельно храните D1, байты объектов R2 с оригинальными ключами и секреты Cloudflare в менеджере секретов. Остановите изменения до согласованной копии. Используйте `npx wrangler d1 export slay-plp-db --remote --output private-backup.sql` и S3-совместимый клиент для полного скачивания приватного R2. Сначала восстановите материалы в отдельные D1 и R2, примените SQL через `wrangler d1 execute` и заново внесите секреты. Сравните счётчики и проверьте файлы, права и состояние голосования до смены bindings. [Резервирование D1](https://developers.cloudflare.com/d1/reference/time-travel/) · [R2 S3 API](https://developers.cloudflare.com/r2/api/s3/)

Перед запуском войдите с настоящими Discord-аккаунтами администратора, допущенного участника и постороннего. Проверьте отказ, выход, деактивацию, отправку одного тестового бюллетеня, публикацию, аватары и перемотку MP4 в рабочем домене. Для пробного сброса используйте отдельное тестовое окружение.

Перенос прежней базы описан в [MIGRATION.md](MIGRATION.md).
