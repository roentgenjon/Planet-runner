# 🪐 Tiny Planet Runner

Ein kleines 3D-Browserspiel im Low-Poly-Stil: Du bist Astronaut auf einem winzigen, runden Ozean-Planeten.
Du fällst Bäume, kaufst vom Holz neue Platten im Meer und baust dir Stück für Stück deine eigene Inselwelt –
mit Tag und Nacht, nachwachsenden Bäumen und Felsen. Kein Zeitdruck, keine Punkte, kein Game Over – dein Fortschritt wird automatisch gespeichert.

- **Frontend:** Vite + TypeScript + [Three.js](https://threejs.org/), gehostet auf GitHub Pages
- **Ohne externe Assets:** Grafik komplett prozedural, Sounds & Musik per WebAudio generiert

## Spielprinzip

| | |
|---|---|
| **Welt bauen** | Du startest auf drei Sechseck-Platten mitten im Ozean. Bäume geben Holz, davon kaufst du neue Platten im Meer. Später gibt es Felsplatten zum Steinabbau. |
| **Abbauen** | Gekaufte Platten lassen sich wieder entfernen – die Kosten kommen zurück. |
| **Ernten** | Nah an einen Baum/Felsen laufen und stehen bleiben – die Axt schlägt automatisch zu. |
| **Nachwachsen** | Nichts ist endgültig weg (siehe unten). |
| **Tag und Nacht** | Die Sonne wandert um den Planeten, nachts leuchten Mond und Sterne. Die Uhr oben links zeigt die Zeit auf der Startinsel. |
| **Meteoriten** | Optional (Standard: aus). Sie zerstören nur Platten, dem Astronauten passiert nichts. |

### Steuerung

- **Desktop:** `WASD` / Pfeiltasten laufen, `Leertaste` springt, `1` / `2` / `3` kaufen Holz-, Fels- bzw. Steinplatte
  (alternativ `B` / `N` / `G`), `X` baut eine Platte ab (`Q`/`E` wählt, auch Antippen/Anklicken), `U` Werkzeuge, `C` wechselt die Ansicht, `P`/`Esc` Pause, `M` Ton an/aus
- **Touch (iPad/Smartphone):** virtueller Joystick links (erscheint dort, wo der Finger aufsetzt), Sprung-Button rechts,
  darüber die drei Platten-Buttons und oben ein Kamera-Knopf für die Ansicht; alles gleichzeitig bedienbar (Multi-Touch)

### Ansichten und Meteoriten-Schalter

- **Ansicht (`C` / Kamera-Knopf):** Verfolger → Weit → Vogelperspektive → Ego-Ansicht. Die Wahl wird gespeichert.
- **Meteoriten:** Im Startmenü per *Meteoriten: an* einschaltbar (wird gespeichert). Einschläge kündigen sich mit einem roten
  Kreis an, beschädigen Platten (rötlich) und lassen sie irgendwann untergehen – samt Bäumen/Felsen darauf.

### Welt bauen: Platten im Ozean

- **Start:** Der Planet ist ein Ozean. Man steht auf drei Startplatten mit ein paar Bäumen. Nur auf Platten kann man laufen –
  das Wasser ist tabu (Springen über kleine Lücken geht, landet man im Wasser, platscht es und man wird zur nächsten Platte geschoben).
- **Ernten:** Steht man nah an einem Baum (3 Holz) oder Felsen (2 Stein) und rennt nicht, schlägt der Astronaut automatisch mit
  der Axt zu; ein Fortschrittsbalken zeigt den Abbau.
- **Platten kaufen:** Eine grüne/rote Vorschau zeigt, wo die nächste Platte entsteht (freier Platz in Blickrichtung, am Rand der
  bestehenden Platten). `1`/`2`/`3` bzw. die Buttons kaufen sie.

  | Platte | Kosten | Freigeschaltet | Besonderheit | Haltbarkeit |
  |---|---|---|---|---|
  | Holzplatte | 4 Holz | von Anfang an | trägt einen Baum | 2 Einschläge |
  | Felsplatte | 8 Holz | nach 3 gekauften Platten | trägt 2 Felsen → **Steinabbau** | 3 Einschläge |
  | Steinplatte | 5 Stein + 2 Holz | nach 3 gekauften Platten | sehr stabil | 5 Einschläge |

  Das Holz wird alle 2 gekauften Platten um 1 teurer (`priceStep`). Startplatten sind unzerstörbar.
- **Abbauen:** `X` (bzw. der Knopf „Abbauen“) schaltet den Abbau-Modus ein. Dann wählst du die Platte selbst:
  - **Antippen/Anklicken** einer gekauften Platte (Touch und Maus, auch in der Joystick-Fläche) – sie leuchtet rot, ein Schild zeigt
    Typ und Rückgabe („Holzplatte · +4 Holz“). Mit der Vogelperspektive (`C`) siehst du alle Platten auf einmal.
  - **Durchschalten** mit `Q`/`E` oder den Knöpfen ‹ › (nächste Platte zuerst, sortiert nach Abstand zu dir).
  - Ohne eigene Wahl leuchtet automatisch die Platte vor dir (sonst die unter deinen Füßen / die nächste).
  - **Bestätigen:** nochmal `X`/Knopf drücken oder die rote (von dir gewählte) Platte **erneut antippen**. Sie versinkt, du bekommst
    **genau das zurück, was du bezahlt hast**; Bäume/Felsen darauf gehen mit unter.
  Startplatten lassen sich nicht abbauen (Hinweis beim Antippen). Der Modus endet nach 15 s ohne Eingabe, beim Kaufen oder in der Pause.

### Werkzeuge verbessern

- Mit dem Knopf 🛠️ oben rechts (oder `U`) öffnest du das Werkzeug-Fenster. **Axt** (Bäume) und **Spitzhacke** (Felsen) haben je 4 Stufen:
  Stein → Eisen → Gold → Diamant. Jede Stufe hackt schneller und bringt mehr pro Ernte; der Werkzeugkopf in der Hand ändert Farbe und Größe.

  | Stufe | Axt: Zeit / Holz je Baum | Kosten | Spitzhacke: Zeit / Stein je Fels | Kosten |
  |---|---|---|---|---|
  | 1 Stein | 1,1 s / 3 | – | 1,6 s / 2 | – |
  | 2 Eisen | 0,8 s / 4 | 14 Holz | 1,2 s / 3 | 10 Holz + 6 Stein |
  | 3 Gold | 0,6 s / 5 | 24 Holz + 6 Stein | 0,9 s / 4 | 16 Holz + 14 Stein |
  | 4 Diamant | 0,4 s / 6 | 36 Holz + 16 Stein | 0,6 s / 5 | 24 Holz + 24 Stein |

- Der Upgrade-Knopf leuchtet grün, sobald du genug Ressourcen hast. Die Stufen werden mit dem Spielstand gespeichert.
  Zahlen und Preise stehen in `TOOLS` in `src/game/config.ts`.

### Nachwachsen

- Ein gefällter Baum lässt zuerst einen **Stumpf** (8 s) zurück, dann sprießt ein **Setzling**, der sichtbar in ~70 s zur vollen Größe
  wächst (Felsen: 12 s Brocken, ~100 s). Geerntet wird erst ab 85 % Größe; Jungwuchs ist nicht im Weg.
- Zusätzlich sprießen auf Platten mit Platz alle ~20 s neue Setzlinge (maximal 3 Bäume pro Platte, Felsplatten auch Felsen).
- Frisch gekaufte Platten tragen Jungwuchs, der erst heranwachsen muss.

### Tag und Nacht

- Ein Tag dauert 5 Minuten (`CONFIG.day.length`). Um 12 Uhr steht die Sonne im Zenit über der Startinsel; wer weit wegläuft,
  erlebt dort schon Abend – die Sonne kreist ja um den ganzen Planeten. Die Uhr zeigt die Zeit auf der Startinsel.
- Beim Sonnenuntergang färbt sich der Himmel orange, nachts erscheinen Sterne, Mond und kühles Licht.

### Spielstand

- Das Spiel speichert automatisch (alle 8 s, nach jedem Plattenkauf, bei Pause, beim Verlassen/Wechseln des Tabs) im
  `localStorage` des Browsers: Platten samt Zustand, Bäume/Felsen mit Wachstumsstand, Holz, Stein, Uhrzeit und Position.
- Im Startmenü erscheint dann **Weiterspielen**; **Neues Spiel** (zweimal tippen) überschreibt den Stand.
- Der Stand liegt nur auf dem jeweiligen Gerät/Browser (nicht im Internet) und geht verloren, wenn die Browserdaten gelöscht werden.
  Ein beschädigter oder unbrauchbarer Stand wird ignoriert.

Kosten, Reichweite, Plattengröße, Wachstumszeiten usw. stehen zentral in `src/game/config.ts` (`BUILD`, `CONFIG`).

## Projektstruktur

```
├── index.html, vite.config.ts
├── src/
│   ├── main.ts              # Verdrahtung Spiel <-> UI
│   ├── game/                # Game-Loop, Config/Balancing, Input, Kamera, Audio, Sphären-Mathematik
│   ├── entities/            # Planet (Ozean), Plates (Sechseck-Platten), Resources (Bäume/Felsen), Player, Meteors, Particles, GroundFx, Sky
│   └── ui/                  # HUD, Screens (Menü/Pause), Touch-Steuerung
├── worker/                  # Cloudflare Worker + D1 (Highscore-API, vom Spiel aktuell nicht mehr genutzt)
└── .github/workflows/       # deploy-pages.yml, deploy-worker.yml
```

## Lokal entwickeln

Voraussetzung: Node.js ≥ 20.

```bash
npm install
npm run dev              # http://localhost:5173
```

Weitere Skripte: `npm run build` (Typecheck + Produktions-Build), `npm run preview`, `npm run typecheck`.

## Highscore-Backend (optional, aktuell ungenutzt)

Früher hatte das Spiel Punkte, Runden und eine Bestenliste. Dieses Run-System wurde entfernt; der Cloudflare Worker samt
D1-Datenbank liegt unverändert im Ordner `worker/` und wird vom Frontend nicht mehr angesprochen. Wer ihn für eine neue Wertung
nutzen möchte: Das Frontend müsste die API wieder einbinden (die Beschreibung unten gilt weiterhin für den Worker selbst).
Er prüft Scores noch gegen die alte Rundenformel (`worker/src/validation.ts`).

### Backend (Worker + lokale D1)

```bash
cd worker
npm install
npm run migrate:local    # wrangler d1 migrations apply tiny-planet-db --local
npm run dev              # wrangler dev -> http://localhost:8787
npm test                 # Unit-Tests der Validierung
```

`wrangler dev` nutzt eine lokale SQLite-Datenbank in `worker/.wrangler/` (nicht im Repo). CORS erlaubt für die
Entwicklung `localhost`/`127.0.0.1` automatisch.

## API

Basis-URL: der Worker (`https://tiny-planet-runner-api.<account-subdomain>.workers.dev`).

| Methode | Pfad | Beschreibung |
|---|---|---|
| `GET` | `/scores?limit=10` | Top-Scores (`limit` 1–50, Standard 10) → `{ "scores": [{ id, name, score, round, duration_ms, created_at }] }` |
| `POST` | `/scores` | Body `{ name, score, round, duration_ms }` → `201 { id, rank }` |

**Schutzmaßnahmen:**

- **CORS** nur für die GitHub-Pages-Domain (`ALLOWED_ORIGIN` in `worker/wrangler.toml`) und `localhost`; POSTs mit fremder `Origin` werden mit 403 abgelehnt.
- **Validierung:** Name 1–16 Zeichen (Buchstaben, Zahlen, Leerzeichen, `_`, `-`); Score muss zu Runde und Spielzeit passen (Struktur-Grenzen pro Runde + maximale Punkte pro Sekunde), sonst `400`.
- **Rate Limiting:** max. 5 Einträge pro Minute und IP (gleitendes Fenster in D1; die IP wird nur als abgeschnittener SHA-256-Hash und nur wenige Minuten gespeichert) → sonst `429`.
- **SQL:** ausschließlich Prepared Statements. Namen werden im Frontend nur per `textContent` angezeigt (kein XSS).

> Hinweis: Die Prüfungen erschweren Missbrauch, ersetzen aber keine echte Anti-Cheat-Lösung – der Score kommt vom Client.

## Deployment

Alles läuft über GitHub Actions:

| Workflow | Auslöser | Aktion |
|---|---|---|
| `deploy-pages.yml` | Push auf `main` (und den Entwicklungs-Branch) | `npm ci` → `npm run build` → GitHub Pages (`actions/deploy-pages`) |
| `deploy-worker.yml` | Push auf `main` mit Änderungen in `worker/` | Typecheck + Tests → `wrangler d1 migrations apply --remote` → `wrangler deploy` |

Der `base`-Pfad in `vite.config.ts` wird in CI aus `GITHUB_REPOSITORY` abgeleitet (`/<repo-name>/`).
Beide Workflows lassen sich zusätzlich manuell starten (`workflow_dispatch`).

### Einmalige Einrichtung

1. **Cloudflare-API-Token** (Dashboard → My Profile → API Tokens) mit den Rechten *Workers Scripts: Edit* und *D1: Edit* anlegen.
   Den Token **niemals** ins Repo schreiben, nur als Umgebungsvariable bzw. GitHub-Secret verwenden.
2. **D1-Datenbank anlegen** und die ausgegebene `database_id` in `worker/wrangler.toml` eintragen:
   ```bash
   export CLOUDFLARE_API_TOKEN="…"            # nur in der Shell
   cd worker && npx wrangler whoami            # zeigt die Account-ID
   export CLOUDFLARE_ACCOUNT_ID="…"
   npx wrangler d1 create tiny-planet-db
   npx wrangler d1 migrations apply tiny-planet-db --remote
   npx wrangler deploy                         # gibt die Worker-URL aus
   ```
3. **GitHub-Secrets** setzen (Token bzw. Account-ID aus der Shell, nicht in Dateien):
   ```bash
   printf %s "$CLOUDFLARE_API_TOKEN"  | gh secret set CLOUDFLARE_API_TOKEN
   printf %s "$CLOUDFLARE_ACCOUNT_ID" | gh secret set CLOUDFLARE_ACCOUNT_ID
   ```
4. **`ALLOWED_ORIGIN`** in `worker/wrangler.toml` auf `https://<github-user>.github.io` setzen (nur die Origin, ohne Pfad).
5. **GitHub Pages aktivieren:** Settings → Pages → *Source: GitHub Actions* – oder
   `gh api -X POST repos/<user>/<repo>/pages -f build_type=workflow`.
6. Auf `main` pushen – ab jetzt deployen die Workflows automatisch. Das Spiel liegt unter
   `https://<github-user>.github.io/<repo-name>/`.

## Lizenz

Privates Hobbyprojekt – alle Assets (Grafik, Sound) sind im Code generiert.
