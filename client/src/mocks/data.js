// Seed data for the mock API, the same as server/src/seed/ztracenyDukaz.js
// (story „Ztracený důkaz“, 6 scenes, 2 endings), so mock and backend show the same story.

export const mockItems = [
  { id: 1, name: 'Mock položka A', done: false },
  { id: 2, name: 'Mock položka B', done: true },
  { id: 3, name: 'Mock položka C', done: false },
];

// Signed-in user in the mock: player „Petr“ (the seed story is by Jan, so Petr can play and rate it).
// Has both profiles so that Authorities screens (audit log) can be built against the mock too.
export const mockUser = {
  "id": "100000000000000000002",
  "name": "Petr",
  "email": "petr@example.com",
  "picture": null,
  "profileList": [
    "Users",
    "Authorities"
  ]
};

export const mockStories = [
  {
    "id": "6720a1f0c2b5a1d3e4f50001",
    "name": "Ztracený důkaz",
    "description": "Z policejního skladu zmizel klíčový důkaz v případu vraždy. Stopa vede do malé kavárny na okraji města. Najdete ho dřív, než zmizí nadobro?",
    "genre": "Detektivka",
    "state": "published",
    "authorId": "100000000000000000001",
    "createdAt": "2026-11-13T18:00:00Z",
    "updatedAt": "2026-11-13T18:40:00Z",
    "publishedAt": "2026-11-13T18:40:00Z"
  }
];

export const mockScenes = [
  {
    "storyId": "6720a1f0c2b5a1d3e4f50001",
    "createdAt": "2026-11-13T18:05:00Z",
    "updatedAt": "2026-11-13T18:30:00Z",
    "id": "6720a1f0c2b5a1d3e4f51001",
    "name": "Příchod do kavárny",
    "content": "Je deštivé odpoledne. Vcházíte do kavárny U Zlaté lžičky, kde byl naposledy viděn zloděj důkazu. U baru stojí nervózní číšník a dveře do zadní místnosti jsou pootevřené.",
    "type": "initial",
    "decisions": [
      {
        "id": "6720a1f0c2b5a1d3e4f5d001",
        "text": "Objednat si kávu",
        "targetSceneId": "6720a1f0c2b5a1d3e4f51002"
      },
      {
        "id": "6720a1f0c2b5a1d3e4f5d002",
        "text": "Vklouznout rovnou do zadní místnosti",
        "targetSceneId": "6720a1f0c2b5a1d3e4f51003"
      }
    ]
  },
  {
    "storyId": "6720a1f0c2b5a1d3e4f50001",
    "createdAt": "2026-11-13T18:05:00Z",
    "updatedAt": "2026-11-13T18:30:00Z",
    "id": "6720a1f0c2b5a1d3e4f51002",
    "name": "Rozhovor v kavárně",
    "content": "Číšník je nervózní a při pohledu na váš odznak mu skoro vypadne šálek. U okna sedí muž v šedém kabátě a nenápadně sleduje dveře.",
    "type": "regular",
    "decisions": [
      {
        "id": "6720a1f0c2b5a1d3e4f5d003",
        "text": "Vyptávat se číšníka",
        "targetSceneId": "6720a1f0c2b5a1d3e4f51004"
      },
      {
        "id": "6720a1f0c2b5a1d3e4f5d004",
        "text": "Nenápadně se vytratit do zadní místnosti",
        "targetSceneId": "6720a1f0c2b5a1d3e4f51003"
      }
    ]
  },
  {
    "storyId": "6720a1f0c2b5a1d3e4f50001",
    "createdAt": "2026-11-13T18:05:00Z",
    "updatedAt": "2026-11-13T18:30:00Z",
    "id": "6720a1f0c2b5a1d3e4f51003",
    "name": "Zadní místnost",
    "content": "Mezi pytli kávy stojí starý trezor a na stole leží kožený kufřík. Z chodby se ozývají kroky, máte jen pár vteřin.",
    "type": "regular",
    "decisions": [
      {
        "id": "6720a1f0c2b5a1d3e4f5d005",
        "text": "Otevřít trezor",
        "targetSceneId": "6720a1f0c2b5a1d3e4f51005"
      },
      {
        "id": "6720a1f0c2b5a1d3e4f5d006",
        "text": "Vzít kufřík a utéct oknem",
        "targetSceneId": "6720a1f0c2b5a1d3e4f51006"
      }
    ]
  },
  {
    "storyId": "6720a1f0c2b5a1d3e4f50001",
    "createdAt": "2026-11-13T18:05:00Z",
    "updatedAt": "2026-11-13T18:30:00Z",
    "id": "6720a1f0c2b5a1d3e4f51004",
    "name": "Číšníkova výpověď",
    "content": "Číšník se přizná: muž v šedém kabátě mu zaplatil, aby schoval balíček. Právě teď se muž zvedá a míří k východu.",
    "type": "regular",
    "decisions": [
      {
        "id": "6720a1f0c2b5a1d3e4f5d007",
        "text": "Sledovat muže v šedém kabátě",
        "targetSceneId": "6720a1f0c2b5a1d3e4f51005"
      },
      {
        "id": "6720a1f0c2b5a1d3e4f5d008",
        "text": "Zavolat posily a čekat",
        "targetSceneId": "6720a1f0c2b5a1d3e4f51006"
      }
    ]
  },
  {
    "storyId": "6720a1f0c2b5a1d3e4f50001",
    "createdAt": "2026-11-13T18:05:00Z",
    "updatedAt": "2026-11-13T18:30:00Z",
    "id": "6720a1f0c2b5a1d3e4f51005",
    "name": "Důkaz nalezen",
    "content": "V trezoru i v kapse muže v šedém kabátě najdete zapečetěný sáček s důkazem. Případ může pokračovat a pachatel jde před soud. Gratulujeme, detektive!",
    "type": "final",
    "decisions": []
  },
  {
    "storyId": "6720a1f0c2b5a1d3e4f50001",
    "createdAt": "2026-11-13T18:05:00Z",
    "updatedAt": "2026-11-13T18:30:00Z",
    "id": "6720a1f0c2b5a1d3e4f51006",
    "name": "Důkaz ztracen",
    "content": "Když se vrátíte, kavárna je prázdná a zadní dveře dokořán. Důkaz zmizel i s mužem v šedém kabátě. Případ se uzavírá bez viníka.",
    "type": "final",
    "decisions": []
  }
];
