# Gamebook Realm

Platforma pro tvorbu a hraní interaktivních příběhů (gamebooků). Autoři vytvářejí příběhy ze scén s větvením, čtenáři je hrají a ohodnocují.

Projekt je ve vývoji. Backend tvoří gateway a čtyři služby (story, gameplay, discovery, audit), data se ukládají do MongoDB.

## Struktura

- `server/` backend (Node.js, Express)
- `client/` frontend (React, Vite)
- [Příkazy gateway](server/src/app.js) a [inicializace databází](server/src/db/init.js)
- [Dokumentace veřejného REST API](API.md)
- [Testy serveru](server/test/), [testy klienta](client/test/) a [scénáře v prohlížeči](client/e2e/illustrative.mjs)

## Spuštění

Pro běh aplikace je potřeba Node.js 22.12+. Pro vývoj včetně ESLint použij Node.js 22.13+ z řady 22 (`.nvmrc`) nebo 24+.

Po klonování spusť v kořeni projektu jediný příkaz:

```bash
npm run dev
```

Otevři http://localhost:5173. Při prvním spuštění se podle tří zámků závislostí automaticky nainstalují chybějící balíčky. Je potřeba připojení k internetu. Další spuštění existující instalaci ponechá.

- Pokud je dostupný klíč k `server/.env`, spustí se přihlášení Google a připojení k MongoDB Atlas.
- Bez klíče a vlastního nastavení se automaticky spustí místní MongoDB s ukázkovým příběhem. Na přihlašovací stránce si vyber účet Petra, Jana nebo správce. Změny zůstanou v `server/.mongo-data/demo/` i po restartu. Běží všechny čtyři služby. Testovací účty jsou dostupné jen při místním vývoji.
- Demo používá databáze s prefixem `gamebook_demo` a vlastní session klíč pro každý běh. Po restartu se přihlas znovu. Ukázkový příběh se vloží při první inicializaci demo databáze.
- Pro vlastní nastavení slouží `server/.env.local`. Sdílený soubor `server/.env` obsahuje zašifrovaná data. Klíč se načítá z `~/.config/gamebook-realm/server.key` nebo z cesty v `GAMEBOOK_KEY_FILE`. Klíč ani nešifrované hodnoty nepatří do Gitu. Proměnné prostředí mají přednost.

Další příkazy:

```bash
npm run ci           # instalace podle všech tří package-lock.json
npm run dev:server   # http://localhost:3001
npm run dev:client   # http://localhost:5173
npm run check        # ESLint, testy serveru a klienta, produkční build
npm run test:e2e     # produkční build a end-to-end scénáře v prohlížeči
npm run build        # client/dist
```

Pro běžnou instalaci s aktualizací závislostí slouží `npm run install:all`. Pro spuštění celého projektu s daty postupuj podle části [Lokální vývoj](#lokální-vývoj). Produkční build může vracet přímo gateway, viz [Nasazení](#nasazení).

Pro vlastní konfiguraci zkopíruj `.env.example` do `.env.local` v dané složce. Nastav `SESSION_SECRET` pro přihlašování. Pro výslovnou aktualizaci sdíleného nastavení slouží `npm run env:seal` s původním klíčem a vyplněným `server/.env.local`.

| Proměnná                                                                                  | Kde    | Výchozí                          | Popis                                                                                                        |
| ----------------------------------------------------------------------------------------- | ------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `PORT`                                                                                    | server | `3001`                           | port gateway                                                                                                 |
| `HOST`                                                                                    | server | `127.0.0.1`                      | adresa, na které poslouchá gateway                                                                           |
| `SERVE_CLIENT`                                                                            | server | `false`                          | při `true` obslouží gateway také frontend z `client/dist`                                                    |
| `SERVICE_HOST`                                                                            | server | `127.0.0.1`                      | adresa, na které poslouchají služby                                                                          |
| `STORY_PORT`, `GAMEPLAY_PORT`, `DISCOVERY_PORT`, `AUDIT_PORT`                             | server | `3002`–`3005`                    | porty služeb                                                                                                 |
| `STORY_SERVICE_URL`, `GAMEPLAY_SERVICE_URL`, `DISCOVERY_SERVICE_URL`, `AUDIT_SERVICE_URL` | server | `http://127.0.0.1:<port služby>` | adresy služeb, pokud běží jinde                                                                              |
| `SERVICE_TIMEOUT_MS`                                                                      | server | `7500`                           | timeout volání mezi službami, dvě třetiny z něj má MongoDB na výběr serveru                                  |
| `INTERNAL_SERVICE_TOKEN`                                                                  | server | prázdné                          | token pro volání mezi službami, při prázdném ho vygeneruje `scripts/run.mjs`                                 |
| `SESSION_SECRET`                                                                          | server | prázdné                          | klíč pro podpis session cookie, aspoň 32 znaků                                                               |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`                         | server | prázdné                          | Google OAuth, bez nich `/api/auth/google` vrací 503                                                          |
| `FRONTEND_URL`                                                                            | server | `http://localhost:5173`          | kam gateway přesměruje po přihlášení                                                                         |
| `AUTHORITIES`                                                                             | server | prázdné                          | účty s profilem Authorities (e-maily nebo Google sub, oddělené čárkou), ostatní přihlášení mají profil Users |
| `AUTHORITIES_EMAILS`                                                                      | server | prázdné                          | e-maily správců oddělené čárkou. Obě nastavení správců se sloučí při startu gateway                          |
| `CORS_ORIGIN`                                                                             | server | `http://localhost:5173`          | povolené originy, oddělené čárkou                                                                            |
| `CLIENT_PORT`                                                                             | client | `5173`                           | port vývojového serveru Vite                                                                                 |
| `VITE_USE_MOCK`                                                                           | client | `false`                          | `true` nebo `1` zapne mock data                                                                              |
| `VITE_API_URL`                                                                            | client | prázdné                          | adresa backendu, prázdné znamená relativní `/api`                                                            |
| `PROXY_TARGET`                                                                            | client | `http://127.0.0.1:3001`          | kam dev server přeposílá `/api`                                                                              |

Po změně účtů správců restartuj gateway. Profil se vyhodnotí znovu při dalším požadavku. Přehled auditu zaznamenává změny seznamu správců bez zveřejnění e-mailů. Stav spojení se všemi čtyřmi databázemi ověříš na `/api/ready?database=true`. Pro kontrolu velikosti auditu slouží `npm run audit:archive` (viz [skript pro archivaci](server/scripts/archive-audit.mjs)).

## Databáze (MongoDB)

Každá služba má vlastní databázi v jednom MongoDB clusteru. Jsou to `gamebook_story` (příběhy a scény), `gamebook_gameplay` (hraní), `gamebook_discovery` (katalog a hodnocení) a `gamebook_audit` (audit log a události). Přístup k datům je v DAO vrstvě `server/src/services/<služba>/dao/`.

```bash
npm run db:init   # založí kolekce a indexy, převede starší data na tvar z Data Modelu (lze spouštět opakovaně)
npm run db:seed           # původní ukázka „Ztracený důkaz“
npm run db:seed:example   # stejný název, jiná ID a děj z Business Requests (kontrola kavárny a nemocnice)
```

| Proměnná            | Kde    | Výchozí                                            | Popis                                    |
| ------------------- | ------ | -------------------------------------------------- | ---------------------------------------- |
| `MONGODB_URI`       | server | `mongodb://127.0.0.1:27017/?directConnection=true` | připojení k MongoDB (lokálně nebo Atlas) |
| `MONGODB_DB_PREFIX` | server | `gamebook`                                         | prefix názvů databází služeb             |

Serverové testy si spouští vlastní MongoDB v paměti přes `mongodb-memory-server`, žádná instalace není potřeba. Při prvním spuštění se MongoDB stáhne (na Windows asi 600 MB, v cache pak zabírá kolem 60 MB).

Testy příkazů jsou po souborech podle úkolů (např. `server/test/sceneDelete.test.js`, `storyPublish.test.js`). Nové testy můžou použít `server/test/helpers/stack.js`: spustí MongoDB, všechny služby a gateway a volá přes gateway s přihlášeným uživatelem (`moderator` má profil Authorities). Jeden soubor jde spustit přes `node --test test/sceneDelete.test.js` ve složce `server`.

## Lokální vývoj

Pro běžnou ukázku stačí `npm run dev`. Pokud potřebuješ vlastní lokální MongoDB jako jednouzlový replica set, vyber si jeden z těchto postupů.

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
cp server/.env.example server/.env.local   # jen pro vlastní konfiguraci, doplň SESSION_SECRET (min. 32 znaků)
npm run db:seed    # kolekce, indexy a testovací příběh
npm run dev        # gateway + 4 služby + klient
```

Přihlášení bez Google OAuth: `npm run dev:session -- jan` (autor seedu) nebo `npm run dev:session -- petr` (hráč) vypíše cookie `gr_session` podepsanou `SESSION_SECRET`. Skript ukáže příklad pro `curl` i příkaz pro konzoli prohlížeče. Google přihlášení (`/api/auth/google`) potřebuje navíc `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` a `GOOGLE_REDIRECT_URI`.

Kolekci pro ruční testování API najdeš v [`postman/`](postman/README.md). Pro další samostatný běh zvol nový `MONGODB_DB_PREFIX` a spusť seed jen pro tento prefix.

### Ruční ověření hlavních scénářů

V demo režimu lze celý následující průchod provést přes uživatelské rozhraní.

1. Přihlas se jako **Jan**, v sekci Moje příběhy vytvoř nový koncept a otevři editor. Přidej úvodní scénu, koncovou scénu a nepoužitou běžnou scénu.
2. Přidej volbu z úvodní do koncové scény. U koncové scény zkus smazání. Tlačítko bude neaktivní a přes Příchozí volby lze přejít ke zdrojové scéně. Smaž nepoužitou scénu po potvrzení. Seznam scén i graf se aktualizují.
3. Odeber volbu do koncové scény a zkus Publikovat příběh. Backend vrátí problémy struktury a editor je zobrazí s odkazy na scény. Přidej chybějící volbu, znovu publikuj a ověř, že editor přejde do režimu pouze ke čtení.
4. Odhlas Jana, přihlas se jako **Petr** a vyhledej publikovaný příběh v katalogu. Začni hrát, dokonči příběh a odešli hodnocení 1–5 hvězdiček. Obnovením stránky ověř, že další hlas už nelze odeslat, a na detailu příběhu ověř průměr.
5. Jako **Správce** otevři Audit log a vyfiltruj vytvořený příběh. Uvidíš záznamy o mazání scény, publikaci, dokončení hraní a hodnocení.

### Kontrola kódu

V kořeni projektu spusť `npm run lint`. Pro formátování vybraného souboru nebo adresáře použij `npm run format -- cesta`, pro kontrolu bez zápisu `npm run format:check -- cesta`. Nastavení ESLint a Prettier je společné pro obě části. Projekt používá ES moduly, odsazení dvěma mezerami, jednoduché uvozovky a středníky. Texty rozhraní jsou česky.

`npm test` spouští serverové a klientské testy. Pro testy skutečné FE/BE komunikace lze spustit:

```bash
node --test client/test/playthroughIntegration.test.js
npm run test:e2e
```

End-to-end scénáře v [client/e2e/illustrative.mjs](client/e2e/illustrative.mjs) používají produkční build klienta, skutečnou gateway, služby a izolovanou testovací MongoDB. Ověřují mimo jiné vytvoření a publikaci příběhu, hraní, ochranu a mazání scén, hodnocení a ztracené odpovědi při zápisu. Pro výběr prohlížeče lze nastavit `TEST_BROWSER` na `chrome`, `msedge`, `firefox` nebo `webkit`. Testy vyžadují odpovídající prohlížeč pro Playwright.

## Nasazení

Provoz na jednom hostiteli využívá stejných pět procesů jako lokální vývoj. Služby poslouchají na `127.0.0.1` a veřejná HTTPS adresa vede pouze na gateway.

1. Připrav Node.js 22.12+ a MongoDB. V kořeni spusť `npm --prefix server ci --omit=dev`, `npm --prefix client ci --include=dev` a `npm run build`. Pro tento build ponech `VITE_API_URL` prázdné a `VITE_USE_MOCK=false`.
2. Za běhu nastav `NODE_ENV=production`, `SERVE_CLIENT=true`, `HOST=0.0.0.0` a přidělený `PORT`. Bez `HOST=0.0.0.0` poslouchá gateway jen na `127.0.0.1` (výchozí hodnota) a zvenku není dostupná. Nastav `FRONTEND_URL` a `CORS_ORIGIN` na veřejný HTTPS origin bez závěrečného lomítka. V Google OAuth zaregistruj stejný origin s cestou `/api/auth/google/callback` a tuto adresu použij jako `GOOGLE_REDIRECT_URI`.
3. V úložišti tajných hodnot prostředí nastav `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET` a `MONGODB_URI`. Ověř `MONGODB_DB_PREFIX` a případné účty `AUTHORITIES`. Přístup k databázi potřebuje server, do klienta tajné hodnoty nepatří.
4. Pro cílovou databázi spusť `npm run db:init`, potom `npm start`. Pro nový build musí být k dispozici celý adresář `client/dist`. Po startu ověř `npm run smoke -- https://adresa-aplikace` a v prohlížeči ověř přihlášení, obnovení stránky a odhlášení.

Při samostatném nasazení služeb lze použít `npm --prefix server run start:story`, `start:gameplay`, `start:discovery`, `start:audit` a `start:gateway`. Nastav jim společný `INTERNAL_SERVICE_TOKEN`, interní adresy `*_SERVICE_URL` a `SERVICE_HOST=0.0.0.0`, jinak služby poslouchají jen na `127.0.0.1` a ostatní je nezastihnou. Služba Story řadí zápisy do téhož příběhu v rámci jednoho procesu, proto musí běžet v jediné instanci. Při odděleném hostování klienta vypni `SERVE_CLIENT`, na webu přesměruj `/api` na gateway a ostatní adresy obrazovek na `index.html`.

## Mock nebo backend

Klient může běžet nad mock daty, aby šel vyvíjet bez backendu. Implementace jsou v `client/src/api/` (`httpApi.js` a `mockApi.js`). Nový endpoint patří do obou a má vracet stejné chybové hlášky.

Zdroj dat určuje `VITE_USE_MOCK`, zkratka je `npm run dev:client:mock` (soubor `client/.env.mock`). Při vývoji jde zdroj přepnout i checkboxem v aplikaci. Volba platí jen v aktuálním tabu a do jeho zavření má přednost před env. V buildu checkbox není.

## REST API

Všechny veřejné příkazy (adresy, dtoIn, dtoOut, chybové kódy) jsou popsané v [API.md](API.md). Pro ruční testování je Postman kolekce ve složce `postman/`.

## API klient (frontend)

Backend se volá jen přes `client/src/api/` a gateway (`/api/...`), ne přímo přes `fetch`.

- `loadApi(mock)` z `client/src/api/index.js` vrátí `httpApi` nebo `mockApi`. Oba mají stejné funkce pro [veřejné příkazy](server/src/app.js), včetně `storyUpdate`, `ratingGetMine` a `auditList`.
- Funkce vrací dtoOut příkazu. Poslední nepovinný argument `{ signal }` jde rovnou předat z TanStack Query (`queryFn: ({ signal }) => api.storyGet(id, { signal })`).
- Chyba je `ApiError` se `status`, `code`, `message` (česká hláška z backendu, jde rovnou zobrazit), `details` a `requestId`. Nedostupný backend má `status` 0 a `code` `NETWORK_ERROR`.
- `onUnauthorized(listener)` reaguje na odpovědi 401. `getMe()` při `NOT_AUTHENTICATED` vrací `null` bez volání listeneru. Při `SESSION_CHANGED` předá chybu SessionHandleru, který zablokuje starou záložku.
- Po ztrátě odpovědi na `scene/delete`, `story/publish` nebo `rating/create` frontend nejprve ověřuje stav přes `story/get` nebo `rating/getMine`. Pokud se změna prokazatelně uložila, obnoví mezipaměť příslušných seznamů a zobrazí uložený stav. Pokud nový stav nelze potvrdit, zobrazí chybu.
- Pro opakované odeslání `story/create`, `scene/create` a `decision/create` se používá stejný `requestKey`, dokud uživatel nemění vstup formuláře.
- Přihlášení přes Google je přesměrování celé stránky: `window.location.assign(api.loginUrl())`.
- Mock začíná se seed příběhem „Ztracený důkaz“ a přihlášeným hráčem Petr (profily Users a Authorities), data se resetují po obnovení stránky.

## Struktura frontendu (UVE → route → components)

- `client/src/uve/` je kostra aplikace: `routes.jsx` (tabulka rout), `Layout.jsx` (hlavička s navigací a uživatelem), `paths.js` (adresy obrazovek), `AppProviders.jsx` (TanStack Query, MUI téma, API), `useCurrentUser.js` (přihlášený uživatel a jeho profily).
- `client/src/routes/` má jednu komponentu na obrazovku. `Root` řeší session, `Layout` společnou navigaci a `RequireAuth` přístup k jednotlivým obrazovkám.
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
- `ClampedText`: delší text příběhu na úzkých displejích zkrátí a umožní rozbalení. Na širších displejích zobrazí celý text.

### Obrazovky (`client/src/routes/`)

Fungují i odkazy z Application Modelu `/catalog`, `/my-stories`, `/story/:storyId/edit`, `/story/:storyId` a `/my-playthroughs`. Zachovávají parametry filtrů a vybranou scénu.

- Katalog (`/stories`, `StoryLibrary.jsx`): hledání publikovaných příběhů podle názvu a žánru (`storySearch`). Výraz, žánr a stránka jsou v URL. Z karty lze otevřít detail nebo přímo začít hrát.
- Detail (`/stories/:storyId`, `StoryDetail.jsx`) ukazuje údaje příběhu, dostupné hodnocení a podle oprávnění otevře editor nebo nabídne hraní.
- Moje příběhy (`/my/stories`, `MyStories.jsx`) načítají stránkovaný seznam autora s hledáním podle názvu, filtrem žánru a stavu, řazením a možností smazat vlastní koncept. Tlačítko Nový příběh otevře `StoryForm` a po založení konceptu přejde do editoru.
- Editor (`/editor/:storyId`, `StoryEditor.jsx`) používá stejný klíč `storyKey` jako detail. Autor konceptu může změnit hlavičku, přidat, upravit i smazat scénu, přidat, upravit, přesměrovat nebo odstranit rozhodnutí a příběh publikovat. Před smazáním scény musí autor odstranit nebo přesměrovat všechny příchozí volby. Úvodní scénu smazat nelze. `StoryGraph` vykreslí propojení a výběr uzlu otevře scénu (`?scene=<id>`). Obsah publikovaného příběhu je uzamčený. Authorities mohou číst i cizí koncepty a po potvrzení smazat celý příběh včetně scén, hraní a hodnocení. V auditu zůstanou záznamy i počty odstraněných položek.
- Moje hraní (`/my/playthroughs`, `MyPlaythroughs.jsx`) přepíná rozehrané a dohrané příběhy. `PlaythroughList` načte stránku z URL a po změně záložky začne od první.
- Hraní (`/play/:playthroughId`, `Play.jsx`) ukazuje aktuální scénu (`SceneCard`), postup a volby. Na konci `RatingForm` ověří autorství a předchozí hlas hráče pro daný příběh. Hráč může hodnocení přeskočit nebo po hlasování uvidí nový průměr.
- Audit log (`/audit`, `AuditLog.jsx`) je přístupný pouze profilu Authorities. Zobrazuje záznamy, filtry, stránkování a detail události.

### Hraní příběhu (`client/src/playthrough/`)

- `SceneCard`: scéna s typem, textem a rozhodnutími jako tlačítky, `<SceneCard scene={currentScene} onChoose={(decision) => …} choosingId={…} />`.
- `useStartPlaythrough(storyId)`: zahájení hraní (BUC Start Playthrough), vrací úvodní scénu, výběr rozhodnutí a stav „příběh už je rozehraný“ pro `InProgressDialog`.
- `PlaythroughError` + `START_ERRORS` / `CONTINUE_ERRORS` / `CHOOSE_ERRORS`: chybové hlášky z BUC (A1–A6) podle kódu z backendu.
- Výsledek `playthrough/start` a `chooseDecision` se ukládá pod `playthroughKey(id)`. Obrazovka hraní (`/play/:id`) ho zobrazí hned a ověří na pozadí. Při uložení další volby se starší dotaz zruší.
- Obrazovka hraní je `routes/Play.jsx`: pro Continue Playthrough má „Uložit a odejít“, hlášku „Pokračujete od naposledy uloženého postupu.“ a opakování neuloženého rozhodnutí (A6).
- Dokončené hraní zobrazí závěr. `RatingForm` používá `ratingGetMine` pro kontrolu dřívějšího hlasu a `ratingCreate` pro uložení hodnocení. Vlastní příběh autor hodnotit nemůže. Po hodnocení se obnoví statistiky v detailu a katalogu.
- `InProgressPlaythroughs` a `PlaythroughCard`: seznam „Moje rozehrané příběhy“ s postupem, „Naposledy hráno“ a „Pokračovat“. Používá ho `routes/MyPlaythroughs.jsx`.

### Přihlášení a session (`routes/Login.jsx`, `uve/SessionHandler.jsx`, `uve/session.js`)

- Tlačítko „Přihlásit se účtem Google“ přesměruje celou stránku na `/api/auth/google`. S mock daty se rovnou přihlásí testovací uživatel.
- Chyby z gateway přijdou jako `/login?error=<kód>` a stránka ukáže hlášku: `cancelled` (A1), `google_error` (A2), `invalid_state` (A3), `invalid_code` (A4).
- `?returnTo=` přidá auth guard. Před odchodem na Google se adresa uloží do `sessionStorage` a otevře se i po opakovaném pokusu o přihlášení. Povolené jsou jen adresy uvnitř aplikace.
- Po úspěšném odhlášení se odstraní data předchozího uživatele z mezipaměti. Při výpadku gateway se zobrazí chyba a odhlášení lze zopakovat.
- Pokud se v jiné kartě změní účet, původní karta zablokuje zápis. Rozpracovaný formulář lze obnovit po návratu k původnímu účtu nebo zahodit a přejít na nový účet.
- Když API vrátí 401 kvůli chybějící či neplatné session nebo nastane `sessionExpiresAt`, uživatel se odhlásí a dostane se na přihlášení s hláškou, že platnost vypršela. Po přihlášení se vrátí, kde byl.
- Bez Google účtu jde session pro vývoj vytvořit přes `npm run dev:session -- <jméno>`.
