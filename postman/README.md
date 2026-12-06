# Postman kolekce

`gamebook-realm-s2.postman_collection.json` je kolekce na ruční testování backendu přes gateway. Sloužila i pro sprint demo S2.

Obsahuje 19 requestů ve třech složkách:

| Složka | Requesty | Co ověřuje |
|---|---|---|
| 0 Systém | Stav služeb (`/api/ready`) | gateway a všechny 4 služby běží |
| 1 Autor (Jan) | A1–A11 | vytvoření příběhu a scén, rozhodnutí, detail a seznam, publikace a chybové stavy (druhá úvodní scéna, slepá ulička, mazání scény s příchozím rozhodnutím, opakovaná publikace) |
| 2 Hráč (Petr) | H1–H7 | hraní seed příběhu „Ztracený důkaz“ až do konce, seznam rozehraných her, hodnocení, opakované hodnocení a průměr |

Každý request má test na očekávaný stavový kód. Requesty se řetězí: A1 uloží `storyId`, A2 a A3 id scén, H1 `playthroughId`. Proto se pouští shora dolů.

## Spuštění

1. Spusť databázi a aplikaci (viz hlavní README): `npm run db:local`, `npm run db:seed`, `npm run dev`.
2. V Postmanu Import → tento soubor.
3. Vytvoř přihlášení: `npm run dev:session -- jan` a `npm run dev:session -- petr`. Každý vypíše řádek `gr_session=...`.
4. V proměnných kolekce (Variables) vlož celý řádek `gr_session=...` do `janCookie` a `petrCookie`. Cookie platí 8 hodin.
5. Pusť requesty shora dolů (jednotlivě, nebo Run collection).

`baseUrl` je `http://localhost:3001` (gateway). `seedStoryId` je id seed příběhu „Ztracený důkaz“.

## Opakované spuštění

Hráčská část počítá s tím, že Petr ještě seed příběh nehrál ani nehodnotil. `npm run db:seed` stávající data nemaže, takže před dalším během smaž databáze `gamebook_*` (např. v mongo-express na http://localhost:8081 nebo přes `mongosh`) a pak pusť `npm run db:seed`. Autorská část jde pouštět opakovaně, vždy vytvoří nový příběh.

## Známé potíže

- **401 Unauthorized:** cookie vypršela nebo není vyplněná. Vygeneruj novou přes `dev:session`.
- **Postman nahradí cookie za `{{json_web_token_...}}`:** Postman při importu prostředí s tokenem někdy schová hodnotu do Vaultu a request pak vrací 401. Hodnotu vlož ručně do proměnných kolekce (krok 4), ne přes import prostředí.
- **Prostředí s cookies do repa nepatří.** Obsahují platné přihlášení.
