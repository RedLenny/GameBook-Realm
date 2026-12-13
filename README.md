# Gamebook Realm

Platforma pro tvorbu a hraní interaktivních příběhů (gamebooků). Autoři vytvářejí příběhy ze scén s větvením, čtenáři je hrají a ohodnocují.

Projekt je ve vývoji. Backend tvoří gateway a čtyři služby (story, gameplay, discovery, audit), data se ukládají do MongoDB.

## Struktura

- `server/` backend (Node.js, Express)
- `client/` frontend (React, Vite)

## Spuštění

Potřeba Node.js 22.12+.

```bash
npm run install:all
npm run dev:server   # http://localhost:3001
npm run dev:client   # http://localhost:5173
npm test
npm run build        # client/dist
```

Produkční nasazení zatím není vyřešené, server soubory z `client/dist` nevrací.

Pro změnu nastavení zkopíruj `.env.example` na `.env` v dané složce. Endpointy, které vyžadují přihlášení, fungují jen s nastaveným `SESSION_SECRET`.

| Proměnná | Kde | Výchozí | Popis |
| --- | --- | --- | --- |
| `PORT` | server | `3001` | port gateway |
| `HOST` | server | `127.0.0.1` | adresa, na které poslouchá gateway |
| `SERVICE_HOST` | server | `127.0.0.1` | adresa, na které poslouchají služby |
| `STORY_PORT`, `GAMEPLAY_PORT`, `DISCOVERY_PORT`, `AUDIT_PORT` | server | `3002`–`3005` | porty služeb |
| `STORY_SERVICE_URL`, `GAMEPLAY_SERVICE_URL`, `DISCOVERY_SERVICE_URL`, `AUDIT_SERVICE_URL` | server | `http://127.0.0.1:<port služby>` | adresy služeb, pokud běží jinde |
| `SERVICE_TIMEOUT_MS` | server | `3000` | timeout volání mezi službami |
| `INTERNAL_SERVICE_TOKEN` | server | prázdné | token pro volání mezi službami, při prázdném ho vygeneruje `scripts/run.mjs` |
| `SESSION_SECRET` | server | prázdné | klíč pro podpis session cookie, aspoň 32 znaků |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | server | prázdné | Google OAuth, bez nich `/api/auth` vrací 503 |
| `FRONTEND_URL` | server | `http://localhost:5173` | kam gateway přesměruje po přihlášení |
| `AUTHORITIES` | server | prázdné | účty s profilem Authorities (e-maily nebo Google sub, oddělené čárkou), ostatní přihlášení mají profil Users |
| `CORS_ORIGIN` | server | `http://localhost:5173` | povolené originy, oddělené čárkou |
| `VITE_USE_MOCK` | client | `false` | `true` nebo `1` zapne mock data |
| `VITE_API_URL` | client | prázdné | adresa backendu, prázdné znamená relativní `/api` |
| `PROXY_TARGET` | client | `http://localhost:3001` | kam dev server přeposílá `/api` |

## Databáze (MongoDB)

Každá služba má vlastní databázi v jednom MongoDB clusteru: `gamebook_story` (příběhy a scény), `gamebook_gameplay` (hraní), `gamebook_discovery` (hodnocení) a `gamebook_audit` (audit log). Přístup k datům je v DAO vrstvě `server/src/services/<služba>/dao/`.

```bash
npm run db:init   # založí kolekce a indexy, převede starší data na tvar z Data Modelu (lze spouštět opakovaně)
npm run db:seed   # totéž + nahraje testovací příběh „Ztracený důkaz“
```

| Proměnná | Kde | Výchozí | Popis |
| --- | --- | --- | --- |
| `MONGODB_URI` | server | `mongodb://127.0.0.1:27017/?directConnection=true` | připojení k MongoDB (lokálně nebo Atlas) |
| `MONGODB_DB_PREFIX` | server | `gamebook` | prefix názvů databází služeb |

Serverové testy si spouští vlastní MongoDB v paměti přes `mongodb-memory-server`, žádná instalace není potřeba. Při prvním spuštění se MongoDB stáhne (na Windows asi 600 MB, v cache pak zabírá kolem 60 MB).

Testy příkazů jsou po souborech podle úkolů (např. `server/test/sceneDelete.test.js`, `storyPublish.test.js`). Nové testy můžou použít `server/test/helpers/stack.js`: spustí MongoDB, všechny služby a gateway a volá přes gateway s přihlášeným uživatelem (`moderator` má profil Authorities). Jeden soubor jde spustit přes `node --test test/sceneDelete.test.js` ve složce `server`.

## Lokální vývoj

Lokální MongoDB běží jako jednouzlový replica set, stejně jako Atlas. Spustit ji jde dvěma způsoby:

```bash
# a) Docker
npm run db:up      # MongoDB na 127.0.0.1:27017, data ve volume
npm run db:down    # zastavení (data zůstanou, smazání: docker compose down -v)
docker compose --profile tools up -d   # navíc mongo-express na http://localhost:8081

# b) bez Dockeru (stejná binárka jako testy, data v server/.mongo-data)
npm run db:local   # běží v popředí, ukončení Ctrl+C
```

Pak v jiném terminálu:

```bash
cp server/.env.example server/.env   # poprvé; doplň SESSION_SECRET (min. 32 znaků)
npm run db:seed    # kolekce, indexy a testovací příběh
npm run dev        # gateway + 4 služby + klient
```

Přihlášení bez Google OAuth: `npm run dev:session -- jan` (autor seedu) nebo `npm run dev:session -- petr` (hráč) vypíše cookie `gr_session` podepsanou `SESSION_SECRET`. Skript ukáže příklad pro `curl` i příkaz pro konzoli prohlížeče. Google přihlášení (`/api/auth/google`) potřebuje navíc `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` a `GOOGLE_REDIRECT_URI`.

Ruční testování API přes Postman: kolekce a návod jsou v [`postman/`](postman/README.md).

## Mock nebo backend

Klient může běžet nad mock daty, aby šel vyvíjet bez backendu. Implementace jsou v `client/src/api/` (`httpApi.js` a `mockApi.js`). Nový endpoint patří do obou a má vracet stejné chybové hlášky.

Zdroj dat určuje `VITE_USE_MOCK`, zkratka je `npm run dev:client:mock` (soubor `client/.env.mock`). Při vývoji jde zdroj přepnout i checkboxem v aplikaci. Volba platí jen v aktuálním tabu a do jeho zavření má přednost před env. V buildu checkbox není.

## API klient (frontend)

Backend se volá jen přes `client/src/api/` a gateway (`/api/...`), ne přímo přes `fetch`.

- `loadApi(mock)` z `client/src/api/index.js` vrátí `httpApi` nebo `mockApi`. Oba mají stejné funkce, jednu na příkaz z Command List: `storyCreate`, `storyGet`, `storyList`, `storyPublish`, `sceneCreate`, `sceneUpdate`, `sceneDelete`, `decisionCreate`, `storySearch`, `ratingCreate`, `ratingGetStats`, `playthroughStart`, `playthroughChooseDecision`, `playthroughGet`, `playthroughList`, `getMe`, `logout`, `loginUrl`.
- Funkce vrací dtoOut příkazu. Poslední nepovinný argument `{ signal }` jde rovnou předat z TanStack Query (`queryFn: ({ signal }) => api.storyGet(id, { signal })`).
- Chyba je `ApiError` se `status`, `code`, `message` (česká hláška z backendu, jde rovnou zobrazit), `details` a `requestId`. Nedostupný backend má `status` 0 a `code` `NETWORK_ERROR`.
- `onUnauthorized(listener)` se zavolá při každé odpovědi 401 (session chybí nebo vypršela), např. pro přesměrování na `/login`. `getMe()` při 401 vrací `null` a listener nevolá.
- Přihlášení přes Google je přesměrování celé stránky: `window.location.assign(api.loginUrl())`.
- Mock začíná se seed příběhem „Ztracený důkaz“ a přihlášeným hráčem Petr (profily Users a Authorities), data se resetují po obnovení stránky.

## Struktura frontendu (UVE → route → components)

- `client/src/uve/` je kostra aplikace: `routes.jsx` (tabulka rout), `Layout.jsx` (hlavička s navigací a uživatelem), `paths.js` (adresy obrazovek), `AppProviders.jsx` (TanStack Query, MUI téma, API), `useCurrentUser.js` (přihlášený uživatel a jeho profily).
- `client/src/routes/` má jednu komponentu na obrazovku. Zatím jsou to zástupné stránky s názvem úkolu, který je doplní.
- Odkazy vždy přes `paths`, např. `<Link to={paths.play(playthrough.id)}>`, ne ručně psanou adresou.
- API v komponentě: `const { api } = useApi();` a volání přes TanStack Query (`useQuery`, `useMutation`).
- Nová obrazovka: komponenta v `src/routes/`, adresa v `paths.js` a záznam v `routes.jsx` s `handle.title` (název v záložce prohlížeče). Položka v hlavní navigaci se přidává do `navigation` v `Layout.jsx`, `profile: 'Authorities'` ji skryje ostatním.
- Vzhled podle wireframů: barvy, písmo a zaoblení jsou v `uve/theme.js` (v komponentách barvy z tématu, např. `color="primary"`, ne vlastní hex kódy). Nadpis stránky přes `PageHeader` (`components/PageHeader.jsx`): `<PageHeader title={scene.name} meta={['Typ: Běžná', 'Příběh: Ztracený důkaz']} actions={…} />`.
- Drobečková navigace v hlavičce: route má v `routes.jsx` `handle.crumbs` (např. `[{ label: 'Moje příběhy', to: paths.myStories }, { slot: 'story' }]`), obrazovka doplní název příběhu přes `useBreadcrumbSlot('story', story?.name)` z `uve/Breadcrumbs.jsx`.

### Sdílené komponenty (`client/src/components/`)

Import z `../components/index.js`:

- `RequireAuth` (auth guard): v `routes.jsx` obaluje obrazovky pro přihlášené, `<RequireAuth profile="Authorities" />` audit log. Nepřihlášeného pošle na `/login?returnTo=<adresa>`.
- `Loading`: indikátor načítání, `<Loading label="Načítám příběh…" />`.
- `ErrorMessage`: chyba s hláškou z backendu a tlačítkem Zkusit znovu, `<ErrorMessage error={error} onRetry={refetch} />`.
- `QueryState`: načítání a chyba dotazu TanStack Query na jednom místě, `<QueryState query={query}>{(data) => …}</QueryState>`.
- `ConfirmDialog`: potvrzení akce (mazání, publikace). `details` jsou další řádky pod otázkou, `destructive` ukáže varovný trojúhelník a červené tlačítko. `onConfirm` může vrátit promise, dialog počká a chybu ukáže v sobě. Pro jednoduché ano/ne stačí `const confirm = useConfirm(); if (await confirm({ title, confirmLabel, destructive: true })) …`.
- `useMessages()`: krátké zprávy po akci, `messages.success('Scéna byla uložena.')`, `messages.error(error)`.

### Obrazovky (`client/src/routes/`)

- Katalog (`/stories`, `StoryLibrary.jsx`): hledání publikovaných příběhů podle názvu (`storySearch`), výraz a stránka jsou v URL (`?q=…&page=…`), karty vedou na detail příběhu.
- Editor (`/editor/:storyId`, `StoryEditor.jsx`): načte příběh se scénami (`storyGet`, stejný klíč `storyKey` jako detail), pustí dál jen autora, vlevo seznam scén, vpravo vybraná scéna (`?scene=<id>`) a její rozhodnutí. Místa pro komponenty Add/Edit/Delete Scene, Add Decision a Publish Story jsou v kódu označená komentářem, zobrazit je jen když `editable` (autor a koncept). Po změně stačí `queryClient.invalidateQueries({ queryKey: storyKey(storyId) })`.
- Hraní (`/play/:playthroughId`, `Play.jsx`): aktuální scéna (`SceneCard`), postup a výběr rozhodnutí (`playthroughChooseDecision`), chyby podle `CONTINUE_ERRORS` / `CHOOSE_ERRORS`. Na konci příběhu je místo pro Rate Story (komponenta `Ending`).

### Hraní příběhu (`client/src/playthrough/`)

- `SceneCard`: scéna s typem, textem a rozhodnutími jako tlačítky, `<SceneCard scene={currentScene} onChoose={(decision) => …} choosingId={…} />`.
- `useStartPlaythrough(storyId)`: zahájení hraní (BUC Start Playthrough), vrací úvodní scénu, výběr rozhodnutí a stav „příběh už je rozehraný“ pro `InProgressDialog`.
- `PlaythroughError` + `START_ERRORS` / `CONTINUE_ERRORS` / `CHOOSE_ERRORS`: chybové hlášky z BUC (A1–A6) podle kódu z backendu.
- Výsledek `playthrough/start` a `chooseDecision` se ukládá pod `playthroughKey(id)`, takže obrazovka hraní (`/play/:id`) ho nemusí znovu načítat.
- Obrazovka hraní je `routes/Play.jsx`: pro Continue Playthrough má „Uložit a odejít“, hlášku „Pokračujete od naposledy uloženého postupu.“ a opakování neuloženého rozhodnutí (A6).
- `InProgressPlaythroughs` a `PlaythroughCard`: seznam „Moje rozehrané příběhy“ s postupem, „Naposledy hráno“ a „Pokračovat“. Používá ho `routes/MyPlaythroughs.jsx`.

### Přihlášení a session (`routes/Login.jsx`, `uve/SessionHandler.jsx`, `uve/session.js`)

- Tlačítko „Přihlásit se účtem Google“ přesměruje celou stránku na `/api/auth/google`. S mock daty se rovnou přihlásí testovací uživatel.
- Chyby z gateway přijdou jako `/login?error=<kód>` a stránka ukáže hlášku: `cancelled` (A1), `google_error` (A2), `invalid_state` (A3), `invalid_code` (A4).
- `?returnTo=` přidá auth guard. Před odchodem na Google se adresa uloží do `sessionStorage` a po návratu se otevře. Povolené jsou jen adresy uvnitř aplikace.
- Když jakékoli volání API vrátí 401, nebo nastane `sessionExpiresAt`, uživatel se odhlásí a dostane se na přihlášení s hláškou, že platnost vypršela. Po přihlášení se vrátí, kde byl.
- Bez Google účtu jde session pro vývoj vytvořit přes `npm run dev:session -- <jméno>`.
