# Gamebook Realm – veřejné REST API

Popis aplikačních příkazů, které frontend (nebo Postman) volá přes API gateway. Vychází z Application Modelu (Command List) a z implementace v `server/src/app.js` a jednotlivých službách.
Interní příkazy mezi službami (`/internal/...`) nejsou veřejné a gateway je nepřeposílá.

- Základní adresa: `http://localhost:3001` lokálně, ve frontendu relativně `/api` (dev server ji přeposílá na gateway).
- Formát: JSON v UTF-8, tělo POST max. 100 kB.
- Kolekce pro ruční testování: `postman/gamebook-realm-s2.postman_collection.json`.

## Obsah

1. [Společná pravidla](#1-společná-pravidla)
2. [Přihlášení a session](#2-přihlášení-a-session)
3. [Story Service – příběhy, scény, rozhodnutí](#3-story-service--příběhy-scény-rozhodnutí)
4. [Gameplay Service – hraní](#4-gameplay-service--hraní)
5. [Discovery Service – katalog a hodnocení](#5-discovery-service--katalog-a-hodnocení)
6. [Audit Service – audit log](#6-audit-service--audit-log)
7. [Provozní endpointy](#7-provozní-endpointy)
8. [Přehled chybových kódů](#8-přehled-chybových-kódů)

---

## 1. Společná pravidla

### Autorizace a profily

| Profil        | Kdo                                                                           | Co smí                                                             |
| ------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `Users`       | každý přihlášený uživatel                                                     | tvorba vlastních příběhů, hraní, hodnocení                         |
| `Authorities` | účty z proměnných `AUTHORITIES` a `AUTHORITIES_EMAILS`, v demo režimu Správce | navíc moderace (čtení cizích konceptů, mazání příběhů) a audit log |

- Přihlášení drží podepsaná session cookie (HttpOnly), kterou nastaví `/api/auth/google/callback`. Klient ji posílá automaticky (`credentials: 'include'`).
- Všechny příkazy v kapitolách 3–6 vyžadují přihlášení. Bez platné session vrací gateway `401 NOT_AUTHENTICATED`.
- Gateway předává službám id a profily uživatele v hlavičkách `x-player-id` a `x-player-profiles`; klient je neposílá a gateway je od klienta nepřijme.
- Frontend po ověření uživatele posílá `x-session-user` s jeho očekávaným ID. Při změně účtu v jiné záložce gateway vrátí `401 SESSION_CHANGED` a původní session cookie nemaže.

### Adresy příkazů

Aplikační příkazy Story, Gameplay, Discovery a Audit mají dvě adresy se stejnými kontrolami:

| Služba    | Hlavní adresa                  | Krátká adresa podle Application Modelu |
| --------- | ------------------------------ | -------------------------------------- |
| Story     | `/api/stories/story/get`       | `/story/get`                           |
| Gameplay  | `/api/playthroughs/start`      | `/playthrough/start`                   |
| Discovery | `/api/discovery/rating/create` | `/rating/create`                       |
| Audit     | `/api/audit/audit/list`        | `/audit/list`                          |

Frontend používá hlavní adresy (`client/src/api/httpApi.js`). V tomto dokumentu jsou uvedené hlavní adresy.
Krátké adresy podle Application Modelu překládají kódy chyb `storyNotEditable` na `storyPublished`, `storyAlreadyPublished` na `storyNotConcept` a u `/playthrough/get` také `sceneLoadFailed` na `playthroughLoadFailed`. Stavové HTTP kódy se nemění.

### dtoIn

- `GET` příkazy berou parametry z query stringu, `POST` z JSON těla.
- Id jsou MongoDB ObjectId: 24 hexadecimálních znaků.
- Neplatný vstup: `400 invalidDtoIn`, `details` obsahuje `missingKeyMap`, `invalidTypeKeyMap` a `invalidValueKeyMap` (klíč = název pole).
- Nepodporované klíče se ignorují a vrátí se jako varování v `uuAppErrorMap.unsupportedKeys.unsupportedKeyList`.
- Stránkování (seznamy): `pageIndex` (od 0, výchozí 0) a `pageSize` (1–100, výchozí podle příkazu). Lze poslat i jako `pageInfo[pageIndex]`, `pageInfo[pageSize]`.

### dtoOut

Úspěšná JSON odpověď aplikačních příkazů Story, Gameplay, Discovery a Audit obsahuje `uuAppErrorMap` (varování, prázdný objekt = bez varování). Přihlášení a provozní endpointy mají vlastní tvar odpovědi.
Seznamy vrací `{ itemList, pageInfo: { pageIndex, pageSize, total }, uuAppErrorMap }`.

### Chyby

Každá chyba má stejný tvar:

```json
{
  "error": "Příběh nebyl nalezen.",
  "code": "storyNotFound",
  "requestId": "4f1c…",
  "details": { "storyId": "6720a1f0c2b5a1d3e4f50001" }
}
```

- `error` je text pro uživatele (česky), `code` je stabilní kód pro program, `details` je nepovinné.
- `requestId` dohledá požadavek v lozích (posílá se i v hlavičce odpovědi `x-request-id`; klient může vlastní id poslat ve stejné hlavičce).
- `4xx` zpravidla znamená chybu vstupu, oprávnění nebo konflikt stavu. Při konfliktu může být nutné znovu načíst data. Po technické chybě nebo ztrátě odpovědi může být zápis už uložen, proto jeho stav nejprve ověř čtecím příkazem.

### Opakované odeslání (`requestKey`)

`story/create`, `scene/create` a `decision/create` přijímají nepovinný `requestKey` (32 hex znaků, např. UUID bez pomlček).
Když se ztratí odpověď a klient pošle stejný požadavek se stejným klíčem znovu, vrátí se už vytvořený objekt místo nového.
Stejný klíč s jinými daty vrací `409 requestKeyConflict`.

---

## 2. Přihlášení a session

| Metoda | Adresa                      | Popis                                                                                                                                                      |
| ------ | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/auth/google`          | Přesměruje na přihlášení Google (OAuth 2.0 / OpenID Connect s PKCE). Volá se přesměrováním celé stránky, ne `fetch`.                                       |
| GET    | `/api/auth/google/callback` | Návrat z Googlu. Ověří přihlášení, nastaví session cookie a přesměruje na frontend. Při chybě přesměruje na `/login?error=<kód>`.                          |
| GET    | `/api/auth/me`              | Přihlášený uživatel.                                                                                                                                       |
| POST   | `/api/auth/logout`          | Odhlášení, smaže session cookie. Odpověď `204` bez těla.                                                                                                   |
| POST   | `/api/auth/demo`            | Pouze při izolovaném lokálním demo běhu. JSON `{ "account": "jan" }` (nebo `petr`, `moderator`), povolený lokální origin a odpověď `204` s session cookie. |

`GET /api/auth/me` – dtoOut:

```json
{
  "id": "100000000000000000002",
  "name": "Petr",
  "email": "petr@example.com",
  "picture": null,
  "profileList": ["Users"],
  "sessionExpiresAt": "2026-12-17T18:00:00.000Z"
}
```

Chyby: `401 NOT_AUTHENTICATED` (nepřihlášen), `401 SESSION_CHANGED` (v jiné záložce se změnil uživatel). Endpointy přihlášení Google vrací `503 AUTH_NOT_CONFIGURED`, pokud chybí jejich konfigurace. `/api/auth/me` a `/api/auth/logout` fungují i bez Google OAuth.

---

## 3. Story Service – příběhy, scény, rozhodnutí

Profily `Users` a `Authorities`. Měnit příběh, scény a rozhodnutí smí jen autor a jen dokud je příběh koncept (`state: "draft"`).

Limity: název příběhu 100 znaků, popis 1000, žánr 50; název scény 120, text scény 10 000, text rozhodnutí 255, max. 20 rozhodnutí ve scéně. Typ scény: `initial` (úvodní, v příběhu nejvýš jedna), `regular`, `final` (koncová, bez rozhodnutí).

### Objekty

```text
story    { id, name, description, genre, state: "draft" | "published", authorId, authorName?,
           createdAt, updatedAt, publishedAt, sceneCount? }
scene    { id, storyId, name, content, type: "initial" | "regular" | "final",
           decisions: [ { id, text, targetSceneId } ], createdAt, updatedAt }
```

### `GET /api/stories/story/get`

Detail příběhu. Koncept vidí jen autor a `Authorities`, ostatním se tváří jako neexistující. Scény dostane jen autor a `Authorities`, ostatní hráči jen jejich počet (aby se neprozradil děj).

| dtoIn         | Typ            |                                                   |
| ------------- | -------------- | ------------------------------------------------- |
| `id`          | ObjectId       | povinné                                           |
| `sceneOffset` | celé číslo ≥ 0 | od které scény (výchozí 0), viz `nextSceneOffset` |

dtoOut: `{ story, sceneList?, nextSceneOffset?, uuAppErrorMap }`, počet scén je v `story.sceneCount`. Scény se vrací po stránkách (max. 250 scén nebo ~3 MiB). Pokud je `nextSceneOffset`, klient si načte další část. Klient při stránkování ověřuje počet scén, jejich jedinečná ID, stav a čas poslední změny příběhu.

Chyby: `404 storyNotFound`, `500 storyLoadFailed`.

### `GET /api/stories/story/list`

Příběhy přihlášeného autora (Moje příběhy).

| dtoIn                   | Typ                                         |                              |
| ----------------------- | ------------------------------------------- | ---------------------------- |
| `state`                 | `draft` \| `published`                      | filtr podle stavu            |
| `name`                  | text ≤ 120                                  | hledání v názvu              |
| `genre`                 | text ≤ 50                                   | filtr podle žánru            |
| `sort`                  | `updated` \| `newest` \| `oldest` \| `name` | řazení                       |
| `includeGenres`         | `true` \| `false`                           | vrátit i seznam žánrů autora |
| `pageIndex`, `pageSize` |                                             | výchozí `pageSize` 20        |

dtoOut: `{ itemList: [story + sceneCount], pageInfo, genreList?, uuAppErrorMap }`. Chyby: `500 storyListFailed`.

### `POST /api/stories/story/create`

| dtoIn         | Typ                   |                                                          |
| ------------- | --------------------- | -------------------------------------------------------- |
| `name`        | text 1–100            | povinné                                                  |
| `description` | text ≤ 1000           |                                                          |
| `genre`       | text ≤ 50 nebo `null` |                                                          |
| `requestKey`  | 32 hex znaků          | viz [Opakované odeslání](#opakované-odeslání-requestkey) |

dtoOut `201`: `{ story, uuAppErrorMap }` – nový koncept. Chyby: `400 invalidDtoIn`, `409 requestKeyConflict`, `500 storyCreateFailed`.

### `POST /api/stories/story/update`

Úprava názvu, popisu a žánru konceptu. dtoIn: `id` (povinné), `name` (povinné), `description`, `genre`, `expectedUpdatedAt`.
Editor posílá v `expectedUpdatedAt` původní hodnotu `story.updatedAt` (UTC s milisekundami). Starší klienti mohou pole vynechat, pak server nemůže ověřit, jakou verzi načetli.
dtoOut: `{ story, uuAppErrorMap }`. Chyby: `404 storyNotFound`, `403 userNotAuthorized`, `409 storyNotEditable`, `409 storyChanged`, `500 storyUpdateFailed`.

### `POST /api/stories/story/publish`

Publikace konceptu. Příběh potřebuje úvodní scénu, alespoň jednu koncovou scénu a cestu z každé nekoncové scény k některému konci. Cykly s cestou ke konci jsou povolené. Scéna, která je nedosažitelná z úvodní scény, ale má vlastní cestu ke konci, neblokuje publikaci. Editor na ni upozorňuje před potvrzením. Po publikaci autor už nemůže upravovat obsah.

dtoIn: `storyId` (povinné). dtoOut: `{ story, uuAppErrorMap }` (stav `published`).

Chyby: `404 storyNotFound`, `403 userNotAuthorized`, `409 storyAlreadyPublished`, `500 storyLoadFailed`, `500 sceneLoadFailed`, `500 storyPublishFailed` a `409 publishCheckFailed` se seznamem problémů:

```json
{
  "code": "publishCheckFailed",
  "details": {
    "storyId": "…",
    "errorCount": 2,
    "issueList": [
      { "code": "missingFinalScene", "sceneId": null },
      { "code": "deadEndScene", "sceneId": "…" }
    ]
  }
}
```

Kódy v `issueList`: `missingInitialScene`, `missingFinalScene`, `invalidDecision` (rozhodnutí vede na neexistující scénu nebo je v koncové scéně, má i `decisionId`), `deadEndScene` (ze scény se nedá dojít do konce).
Varování `storyIndexUpdateFailed` znamená, že publikace proběhla, ale aktualizace katalogu selhala. Discovery index doplní později.

### `POST /api/stories/story/deleteDraft` a `POST /api/stories/story/delete`

- `story/deleteDraft`: autor smaže vlastní koncept.
- `story/delete`: moderátor (`Authorities`) smaže jakýkoli příběh včetně publikovaného; s ním se smažou i hraní a hodnocení.

dtoIn: `id`. dtoOut: `{ deletedStoryId, sceneCount, playthroughCount, ratingCount, uuAppErrorMap }`.
Když ostatní služby ještě nepotvrdily smazání, vrací `202 { storyId, pending: true }` s varováním `deletionPending`; příběh už ale není dostupný a smazání se dokončí samo.

Chyby: `404 storyNotFound`, `403 userNotAuthorized`, `409 storyNotEditable` (deleteDraft na publikovaný příběh), `409 storyChanged`, `500 storyDeleteFailed`.

### `POST /api/stories/scene/create`

| dtoIn        | Typ                               |         |
| ------------ | --------------------------------- | ------- |
| `storyId`    | ObjectId                          | povinné |
| `name`       | text 1–120                        | povinné |
| `content`    | text ≤ 10 000, ne jen mezery      | povinné |
| `type`       | `initial` \| `regular` \| `final` | povinné |
| `requestKey` | 32 hex znaků                      |         |

dtoOut `201`: `{ scene, uuAppErrorMap }`.
Chyby: `404 storyNotFound`, `403 userNotAuthorized`, `409 storyNotEditable`, `409 initialSceneAlreadyExists`, `409 requestKeyConflict`, `500 sceneCreateFailed`.

### `POST /api/stories/scene/update`

dtoIn: `id`, `name`, `content`, `type` (povinné), `expectedUpdatedAt` (nepovinné). dtoOut: `{ scene, uuAppErrorMap }`.
Editor posílá v `expectedUpdatedAt` původní hodnotu `scene.updatedAt` (UTC s milisekundami). Pokud se scéna mezitím změnila, server zápis odmítne. Pro starší klienty bez tohoto pole nelze ověřit, zda načetli aktuální verzi.
Chyby: `404 sceneNotFound`, `404 storyNotFound`, `403 userNotAuthorized`, `409 storyNotEditable`, `409 sceneChanged`, `409 initialSceneAlreadyExists`, `409 finalSceneHasDecisions` (koncová scéna nesmí mít rozhodnutí), `500 sceneUpdateFailed`.

### `POST /api/stories/scene/delete`

dtoIn: `id` (povinné ID scény). Z důvodu kompatibility server přijímá i nepovinný boolean `removeIncomingDecisions`, jeho hodnota nemá vliv na mazání.
dtoOut: `{ deletedSceneId, storyId, removedIncomingDecisionCount, uuAppErrorMap }`, `removedIncomingDecisionCount` je vždy 0.
Při existenci příchozích rozhodnutí vrací `409 sceneHasIncomingDecisions`, v `details` je `id`, `incomingDecisionCount` a `incomingDecisionList` s nejvýše 100 položkami tvaru `{ sceneId, sceneName, decisionId, text }`. Autor musí nejprve příchozí volby odstranit nebo přesměrovat pomocí `decision/delete` nebo `decision/update`.
Chyby: `404 sceneNotFound`, `404 storyNotFound`, `403 userNotAuthorized`, `409 storyNotEditable`, `409 sceneIsInitial` (úvodní scénu nelze smazat), `409 sceneHasIncomingDecisions`, `500 sceneDeleteFailed`.

### `POST /api/stories/decision/create`, `decision/update`, `decision/delete`

| Příkaz            | dtoIn                                                                                                           |
| ----------------- | --------------------------------------------------------------------------------------------------------------- |
| `decision/create` | `sceneId`, `text` (1–255), `targetSceneId`, `requestKey`                                                        |
| `decision/update` | `sceneId`, `decisionId`, `text`, `targetSceneId`, `expectedUpdatedAt` (nepovinný čas `updatedAt` výchozí scény) |
| `decision/delete` | `sceneId`, `decisionId`                                                                                         |

dtoOut: `{ scene, uuAppErrorMap }` – výchozí scéna s aktuálním seznamem rozhodnutí (`201` u create).
Chyby: `404 sceneNotFound`, `404 decisionNotFound`, `404 storyNotFound`, `404 targetSceneNotFound`, `400 targetSceneSameAsSource`, `400 targetSceneDifferentStory`, `403 userNotAuthorized`, `409 storyNotEditable`, `409 decisionChanged`, `409 finalSceneDecisionForbidden`, `409 decisionLimitExceeded`, `409 requestKeyConflict`, `500 decisionCreateFailed` / `decisionUpdateFailed` / `decisionDeleteFailed`.

---

## 4. Gameplay Service – hraní

Profily `Users` a `Authorities`. Hraní (`playthrough`) patří jednomu hráči.

```text
playthrough  { id, storyId, storyName, state: "inProgress" | "finished" | "abandoned",
               currentSceneId, startedAt, updatedAt, finishedAt, history? }
currentScene { id, name, content, type, decisionList: [ { id, text } ] }   // bez cílů rozhodnutí
progress     { visitedSceneCount, totalSceneCount, percent } | null
```

### `POST /api/playthroughs/start`

Zahájí hraní publikovaného příběhu od úvodní scény.

dtoIn: `storyId` (povinné), `restart` (boolean, výchozí `false`; `true` ukončí rozehrané hraní a začne znovu).
dtoOut `201`: `{ playthrough, currentScene, progress, uuAppErrorMap }`.

Chyby: `404 storyNotFound`, `409 storyNotPublished`, `409 initialSceneNotFound`, `409 playthroughInProgress` (hráč už příběh hraje, `details.playthroughId` = rozehrané hraní), `503 sceneLoadFailed`, `500 playthroughCreateFailed`.
Varování: `progressLoadFailed` (hraní vzniklo, jen se nepodařilo spočítat postup, `progress: null`). Postup vyjadřuje podíl různých scén navštívených hráčem napříč jeho hraními stejného příběhu.

### `POST /api/playthroughs/chooseDecision`

Uloží volbu a vrátí další scénu. Když je další scéna koncová, hraní přejde do stavu `finished`.

dtoIn: `playthroughId`, `decisionId` (povinné). dtoOut: `{ playthrough, currentScene, progress, uuAppErrorMap }`.

Chyby: `404 playthroughNotFound`, `404 decisionNotFound`, `404 storyNotFound`, `404 sceneNotFound`, `403 userNotAuthorized`, `409 storyNotPublished`, `409 playthroughNotInProgress`, `409 playthroughChanged` (hraní se mezitím změnilo v jiném okně – načíst znovu přes `get`), `409 historyLimitExceeded` (max. 10 000 voleb), `503 sceneLoadFailed`, `500 decisionSaveFailed`.
Varování `progressLoadFailed` znamená, že volba byla uložena, ale postup nebylo možné spočítat (`progress: null`).

### `GET /api/playthroughs/get`

Uložené hraní a jeho aktuální scéna (pokračování v hraní).

dtoIn: `id` (povinné). dtoOut: `{ playthrough (s history), currentScene, progress, uuAppErrorMap }`.

Historie obsahuje položky `{ sceneId, decisionId, at }`. Dokončené hraní vrátí koncovou scénu bez voleb, pokud možno z uloženého závěru. Při dočasném výpadku Story Service mohou starší dokončená hraní bez uloženého závěru zobrazit náhradní koncovou scénu s varováním `sceneLoadFailed`. U rozehraného hraní je limit načtení scény nejvýše 2 sekundy. Pokud se nepodaří spočítat postup, vrátí se `progress: null` a varování `progressLoadFailed`.

Chyby: `404 playthroughNotFound`, `403 userNotAuthorized`, `409 playthroughAbandoned`, `404 storyUnavailable` (příběh nebo uložená scéna už neexistují), `503 sceneLoadFailed`, `500 playthroughLoadFailed`.

### `GET /api/playthroughs/list`

Hraní přihlášeného hráče, od naposledy hraného.

dtoIn: `state` (`inProgress` – výchozí, nebo `finished`), `pageIndex`, `pageSize` (výchozí 50).
dtoOut: `{ itemList: [ { id, storyId, storyName, state, currentSceneId, currentSceneName, startedAt, updatedAt, finishedAt, progressPercent } ], pageInfo, uuAppErrorMap }`.
Chyby: `503 playthroughListFailed`.

---

## 5. Discovery Service – katalog a hodnocení

Profily `Users` a `Authorities`.

### `GET /api/discovery/story/search`

Vyhledávání v katalogu publikovaných příběhů podle názvu. Koncepty se nikdy nevrací. Prázdný výsledek není chyba.

| dtoIn                   | Typ               |                                                      |
| ----------------------- | ----------------- | ---------------------------------------------------- |
| `query`                 | text ≤ 120        | hledaný výraz, prázdný = všechny publikované příběhy |
| `genre`                 | text ≤ 50         | filtr podle žánru                                    |
| `includeGenres`         | `true` \| `false` | vrátit i seznam žánrů v katalogu                     |
| `pageIndex`, `pageSize` |                   | výchozí `pageSize` 20                                |

dtoOut: `{ itemList: [ { id, name, description, genre, state, publishedAt, averageRating, ratingCount, authorName } ], pageInfo, genreList?, uuAppErrorMap }`.
Chyby: `500 storySearchFailed`.

### `GET /api/discovery/rating/getStats`

dtoIn: `storyId`. dtoOut: `{ storyId, averageRating (1–5, jedno desetinné místo, nebo null), ratingCount, uuAppErrorMap }`.
Chyby: `404 storyNotFound` (příběh není v katalogu).

### `GET /api/discovery/rating/getMine`

Hodnocení přihlášeného hráče pro daný příběh napříč všemi jeho hraními. dtoIn: `storyId`. dtoOut: `{ storyId, stars (1–5 nebo null), uuAppErrorMap }`. Hodnota `null` znamená, že hráč nemá uložený hlas.

### `POST /api/discovery/rating/create`

Hodnocení dohraného příběhu. Hráč hodnotí každý příběh jen jednou, autor nehodnotí vlastní příběh.

dtoIn: `playthroughId` (dokončené hraní), `stars` (celé číslo 1–5).
dtoOut `201`: `{ rating: { id, storyId, stars, createdAt }, averageRating, ratingCount, uuAppErrorMap }`.

Chyby: `404 playthroughNotFound`, `403 userNotAuthorized`, `409 playthroughNotFinished`, `409 storyNotPublished`, `403 ownStoryRatingForbidden`, `409 ratingAlreadyExists`, `500 ratingSaveFailed`, `503 ratingSaveFailed` (selhání komunikace s jinou službou).
Varování `storyIndexUpdateFailed` znamená, že hodnocení bylo uloženo, ale výpočet nebo aktualizace průměru selhaly. Pokud se průměr nepodařilo načíst, jsou `averageRating` a `ratingCount` v odpovědi `null`. Pokud se ztratila odpověď na zápis, klient může existenci hlasu ověřit přes `rating/getMine`.

---

## 6. Audit Service – audit log

### `GET /api/audit/audit/list`

Jen profil `Authorities` (ověřuje gateway i služba). Stránkovaný seznam záznamů od nejnovějších; samo čtení se neaudituje.

| dtoIn                   | Typ                                                                        |
| ----------------------- | -------------------------------------------------------------------------- |
| `actorId`               | text ≤ 200                                                                 |
| `storyId`               | ObjectId                                                                   |
| `entityType`            | `story` \| `scene` \| `decision` \| `playthrough` \| `rating` \| `profile` |
| `result`                | `success` \| `denied` \| `error`                                           |
| `pageIndex`, `pageSize` | výchozí `pageSize` 20, max. 100                                            |

dtoOut: `{ itemList: [ { id, at, actorId, actorName, actorProfiles, operation, entityType, entityId, storyId, result, errorCode?, detail? } ], pageInfo, uuAppErrorMap }`.
Chyby: `403 userNotAuthorized`, `500 auditListFailed`.

---

## 7. Provozní endpointy

Bez přihlášení.

| Metoda | Adresa                     | Popis                                                                                                     |
| ------ | -------------------------- | --------------------------------------------------------------------------------------------------------- |
| GET    | `/api/health`              | Gateway běží: `{ status: "ok", time }`.                                                                   |
| GET    | `/api/ready`               | Gateway i služby (story, gameplay, discovery, audit) jsou připravené; jinak `503 DEPENDENCY_UNAVAILABLE`. |
| GET    | `/api/ready?database=true` | Navíc ověří připojení každé služby k databázi.                                                            |

---

## 8. Přehled chybových kódů

| HTTP      | Kódy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400       | `invalidDtoIn`, `INVALID_JSON`, `INVALID_URL`, `targetSceneSameAsSource`, `targetSceneDifferentStory`                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 401       | `NOT_AUTHENTICATED`, `SESSION_CHANGED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 403       | `userNotAuthorized`, `ownStoryRatingForbidden`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 404       | `NOT_FOUND`, `storyNotFound`, `sceneNotFound`, `decisionNotFound`, `targetSceneNotFound`, `playthroughNotFound`, `storyUnavailable`                                                                                                                                                                                                                                                                                                                                                                                               |
| 409       | `storyNotEditable`, `storyAlreadyPublished`, `storyChanged`, `sceneChanged`, `decisionChanged`, `publishCheckFailed`, `initialSceneAlreadyExists`, `finalSceneHasDecisions`, `finalSceneDecisionForbidden`, `sceneIsInitial`, `sceneHasIncomingDecisions`, `decisionLimitExceeded`, `requestKeyConflict`, `storyNotPublished`, `initialSceneNotFound`, `playthroughInProgress`, `playthroughNotInProgress`, `playthroughChanged`, `playthroughAbandoned`, `historyLimitExceeded`, `playthroughNotFinished`, `ratingAlreadyExists` |
| 413 / 415 | `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_ENCODING`, `UNSUPPORTED_CHARSET`                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 500       | `INTERNAL_ERROR`, `*Failed` (např. `storyCreateFailed`, `decisionSaveFailed`, `ratingSaveFailed`)                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 502       | `SERVICE_UNAVAILABLE`, `INVALID_SERVICE_RESPONSE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 503       | `DATABASE_UNAVAILABLE`, `DEPENDENCY_UNAVAILABLE`, `AUTH_NOT_CONFIGURED`, `sceneLoadFailed`, `playthroughListFailed`, `ratingSaveFailed`                                                                                                                                                                                                                                                                                                                                                                                           |
| 504       | `SERVICE_TIMEOUT`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
