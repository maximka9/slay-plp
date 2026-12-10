# SLAY PLP AWARDS 2026

Закрытая премия на React и Next.js App Router. Vinext собирает страницы и Route Handlers для Cloudflare Workers. D1 хранит бюллетени, список допуска и сессии. Workers KV хранит аватары, превью и небольшие клипы. Участники и администраторы входят через Discord OAuth 2.0.

## Локальный запуск

На Windows установите Git, Node.js 24 LTS и npm. Для браузерной приёмки установите FFmpeg с libx264 и добавьте его в PATH. Команды ниже рассчитаны на PowerShell.

```powershell
git clone https://github.com/maximka9/slay-plp.git
Set-Location slay-plp
npm.cmd ci
npm.cmd run db:local
Copy-Item .dev.vars.example .dev.vars
npm.cmd run dev
```

Сайт откроется на `http://localhost:3179`, админ-панель на `/admin`. Для локального OAuth заполните параметры Discord в `.dev.vars` и перезапустите сервер. Для локального запуска production-сборки выполните `npm.cmd run build` и `npm.cmd run preview -- --env-file .dev.vars`. Локальные D1 и KV работают без облачных идентификаторов.

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd audit
npx.cmd playwright install chromium
npm.cmd run e2e:integration
```

Браузерный сценарий запускает сборку в изолированном Miniflare с тестовыми D1 и KV. Тестовый рантайм имитирует ответы Discord OAuth.

## Discord

1. Создайте приложение в Discord Developer Portal и скопируйте Application ID. На вкладке OAuth2 получите Client Secret.
2. Добавьте Redirect URL `http://localhost:3179/api/auth/discord/callback` для локального запуска и `https://<ваш-домен>/api/auth/discord/callback` для развёртывания. Строки должны точно совпадать с `DISCORD_REDIRECT_URI`. Бот не требуется.
3. В Discord включите «Режим разработчика». В контекстном меню собственного профиля выберите «Копировать ID пользователя». Укажите один или несколько ID через запятую в `ADMIN_DISCORD_IDS`.
4. При необходимости скопируйте ID сервера и ID роли в `DISCORD_GUILD_ID` и `DISCORD_REQUIRED_ROLE_ID`. Сайт запрашивает `identify`, а при проверке сервера также `guilds.members.read`. Проверка выполняется при каждом входе участника. Уход с сервера сам по себе не отзывает сессию до её истечения. Деактивация или отключение права голоса в админ-панели отзывает доступ через D1 сразу. [Discord Developer Portal](https://discord.com/developers/applications) · [Discord OAuth](https://discord.com/developers/docs/topics/oauth2)

Сессия действует 8 часов. В D1 сохраняется только хеш случайного идентификатора. Токены Discord используются во время входа и не сохраняются.

## Cloudflare и развёртывание

Используйте тариф Workers Free. Для этой конфигурации достаточно Workers, D1 и Workers KV на бесплатном тарифе.

```powershell
npx.cmd wrangler login
npx.cmd wrangler d1 create slay-plp-db
npx.cmd wrangler kv namespace create slay-plp-media
```

В `wrangler.jsonc` добавьте выданный `database_id` в запись `d1_databases` с binding `DB`. В записи `kv_namespaces` рядом с `"binding": "MEDIA"` добавьте `"id": "<ID namespace slay-plp-media>"`. Для сайта на `workers.dev` настройте поддомен аккаунта Cloudflare и добавьте точный URL обратного вызова в Discord.

```powershell
npm.cmd run db:remote
npm.cmd run build
npm.cmd run deploy -- --dry-run
npm.cmd run deploy
npx.cmd wrangler secret put APP_ORIGIN
npx.cmd wrangler secret put DISCORD_CLIENT_ID
npx.cmd wrangler secret put DISCORD_CLIENT_SECRET
npx.cmd wrangler secret put DISCORD_REDIRECT_URI
npx.cmd wrangler secret put ADMIN_DISCORD_IDS
```

В `APP_ORIGIN` укажите только HTTPS-адрес сайта, а в `DISCORD_REDIRECT_URI` добавьте к нему `/api/auth/discord/callback`. При необходимости задайте `DISCORD_GUILD_ID`, `DISCORD_REQUIRED_ROLE_ID` или уменьшите `MAX_CLIP_SIZE_MB` до целого числа от 1 до 10 той же командой `npx.cmd wrangler secret put`, указав имя параметра.

## Голосование и файлы

Добавьте участников вручную в админ-панели. Участник без привязанного Discord может быть кандидатом. Для входа нужны привязанный Discord ID, активность и право голоса. Администратор из серверного списка может зайти в панель без собственной записи участника.

Заполните кандидатов отдельно по номинациям, затем откройте голосование. Бюллетень сохраняется атомарно в D1. Закройте голосование, проверьте итоги и опубликуйте их перед церемонией. Сброс после подтверждения словом «СБРОС» удаляет голоса и снимок публикации.

Аватары и превью клипов принимают JPG, PNG и WebP до 4 МиБ. MP4 и WebM принимаются до 10 МиБ. Для более крупных видео сожмите файл или приложите ссылку YouTube, YouTube Shorts, Vimeo либо прямую HTTPS-ссылку на MP4 или WebM. Каждый запрос к закрытому файлу проверяет сессию и ссылку на файл в D1. Старые и брошенные объекты удаляются кнопкой «Очистить хранилище». Снимок публикации защищает использованные аватары до сброса.

KV читает значение с начала. Для запроса Range Worker пропускает предшествующие байты, отдаёт нужный диапазон и закрывает поток. Перемотка к концу файла может потребовать прочитать почти всё значение. В память Worker не загружается весь видеофайл. Новые файлы получают неизменяемые ключи и могут появляться в других регионах с задержкой около минуты. Если только что загруженный файл недоступен, подождите и обновите страницу. [Чтение KV](https://developers.cloudflare.com/kv/api/read-key-value-pairs/) · [Запись KV](https://developers.cloudflare.com/kv/api/write-key-value-pairs/)

Workers Free допускает до 100 000 запросов в сутки, 10 мс CPU на запрос и 128 МБ памяти на изолят. У KV Free общий предел 1 ГБ, 100 000 чтений, 1 000 записей, 1 000 удалений и 1 000 операций списка в сутки. Cloudflare применяет квоты тарифа. Проверяйте занятый объём перед массовой загрузкой и замеряйте CPU и воспроизведение на рабочем домене. [Лимиты Workers](https://developers.cloudflare.com/workers/platform/limits/) · [Лимиты KV](https://developers.cloudflare.com/kv/platform/limits/) · [Квоты KV](https://developers.cloudflare.com/kv/platform/pricing/)

## Резервные копии и ручная проверка

Экспорт администратора содержит отчёт. Для полного восстановления отдельно храните экспорт D1, значения KV с ключами и метаданными, а также секреты в менеджере секретов. Остановите изменения до согласованной копии. Используйте `npx.cmd wrangler d1 export slay-plp-db --remote --output private-backup.sql` и KV API для скачивания ключей, метаданных и бинарных значений. Сначала восстановите данные в отдельные D1 и KV, затем проверьте доступ к файлам и состояние голосования. [Резервирование D1](https://developers.cloudflare.com/d1/reference/time-travel/) · [KV API](https://developers.cloudflare.com/api/resources/kv/)

Перед запуском войдите с настоящими Discord-аккаунтами администратора, допущенного участника и постороннего. Проверьте отказ, выход, деактивацию, отправку одного тестового бюллетеня, публикацию, аватары и перемотку MP4 в рабочем домене. Для пробного сброса используйте отдельное тестовое окружение.

Перенос прежней базы описан в [MIGRATION.md](MIGRATION.md).
