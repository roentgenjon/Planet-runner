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
  (alternativ `B` / `N` / `G`), `X` baut eine Platte ab (`Q`/`E` wählt, auch Antippen/Anklicken), `U` Upgrades, `T` Tiere, `R` Planet vergrößern, `C` wechselt die Ansicht, `P`/`Esc` Pause, `M` Ton an/aus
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
  bestehenden Platten). Du musst dafür **nicht bis zum Inselrand laufen**: Ist der Rand weiter weg, zeigt die Vorschau auf den freien
  Platz, der am besten in deiner Blickrichtung liegt – dreh dich einfach zur gewünschten Seite. `1`/`2`/`3` bzw. die Buttons kaufen sie.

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

### Planet vergrößern

- Platten kannst du **so lange kaufen, bis der Ozean voll ist** – es gibt keine feste Obergrenze, sondern erst dann Schluss,
  wenn kein freier Platz mehr übrig ist (der Anfangsplanet fasst gut 250 Platten).
- Den Planeten kannst du **schon ab halber Belegung** vergrößern (oder wenn nur noch wenige Plätze frei sind) – du musst nicht jede
  Lücke einzeln suchen. Dann erscheint in der Bauleiste **🌍 Planet vergrößern** (Taste `R`, auch im Upgrade-Fenster `U` ganz oben;
  dort steht, zu wie viel Prozent der Ozean gefüllt ist und wie viele Plätze noch frei sind). Der Planet wächst in
  **100 Größen** (Größe 1 = Radius 22, jede Stufe +0,4 bis Radius 61,6 bei Größe 100, Platz für rund 2000 Platten). Jede Vergrößerung wird teurer:
  Größe 1 → 2 kostet 300 Holz + 150 Stein, Größe 50 → 51 kostet 13.380 H + 6.690 S, Größe 99 → 100 kostet 40.870 H + 20.440 S (Holz ≈ `300 + 120·n + 3·n²`, Stein die Hälfte).
- Die Platten behalten ihre Größe; auf der größeren Kugel rücken sie dicht um die Startinsel zusammen und es entsteht **freies Wasser**
  für neue Platten. Bäume, Felsen und dein Standort wandern mit. Die Planetengröße steht im Spielstand (auch online).
- Beim Admin-Bearbeiten einer Insel geht das Vergrößern jederzeit und gratis.

### Tiere halten

- Mit dem Knopf 🐾 oben rechts (oder `T`) öffnest du das Tier-Fenster. Dort kaufst du **Hühner, Schafe und Kühe**; sie erscheinen auf der
  freien Platte, die dir am nächsten ist, und laufen dort umher (sie bleiben immer auf ihrer Platte).
- Auf jeder Platte (auch den Startplatten) ist Platz für **2 Tiere**, insgesamt höchstens **300**. Ohne freie Plätze musst du mehr Platten bauen.
- Jede Art bringt in Abständen etwas ein (das Upgrade „Dünger“ beschleunigt es, das Plus erscheint als Zahl über dem Tier):
  | Tier | Preis | Ertrag |
  | --- | --- | --- |
  | 🐔 Huhn | 20 Holz | 1 Holz alle 15 s |
  | 🐑 Schaf | 60 Holz | 4 Holz alle 40 s |
  | 🐄 Kuh | 100 Holz + 30 Stein | 3 Stein alle 30 s |
- Mit **−** verkaufst du das zuletzt gekaufte Tier der Art für den halben Preis zurück.
- Baust du eine Platte ab oder geht sie unter, ziehen ihre Tiere auf die nächste Platte mit freiem Platz um – gibt es keine, werden sie verkauft.
  Beim Vergrößern des Planeten wandern die Tiere mit ihrer Platte mit.
- Die Tiere stehen im Spielstand (auch online). Bei Besuchen und beim Admin-Bearbeiten bringen sie nichts ein.
- Preise, Erträge und Grenzen stehen in `src/game/config.ts` (`ANIMALS`).

### Upgrades

- Mit dem Knopf 🛠️ oben rechts (oder `U`) öffnest du das Upgrade-Fenster. Es gibt **7 Upgrades** mit je 4 Stufen
  (Stein → Eisen → Gold → Diamant). Der Knopf leuchtet grün, sobald du genug Holz/Stein hast; angezeigt wird jeweils „jetzt → nächste Stufe“.

  | Upgrade | Wirkung (Stufe 1 → 4) | Kosten für Stufe 2 / 3 / 4 |
  |---|---|---|
  | 🪓 Axt | Baum: 3 Holz in 1,1 s → 6 Holz in 0,4 s | 14 Holz / 24 Holz + 6 Stein / 36 Holz + 16 Stein |
  | ⛏️ Spitzhacke | Fels: 2 Stein in 1,6 s → 5 Stein in 0,6 s | 10 H + 6 S / 16 H + 14 S / 24 H + 24 S |
  | 🥾 Laufstiefel | Lauftempo 100 → 130 % | 12 H / 20 H + 4 S / 30 H + 12 S |
  | 🦘 Sprungfedern | Sprunghöhe 100 → 154 % (Abflug +8 % je Stufe) | 10 H + 4 S / 18 H + 10 S / 28 H + 20 S |
  | 📏 Langer Stiel | Hackreichweite 2,3 → 4,1 | 12 H / 22 H + 6 S / 34 H + 14 S |
  | 🧪 Dünger | Bäume, Felsen und Setzlinge wachsen 100 → 230 % so schnell | 16 H / 26 H + 8 S / 40 H + 18 S |
  | 🔨 Baumeister | Plattenpreise 100 → 55 % (Rückerstattung beim Abbauen bleibt der bezahlte Preis) | 18 H + 4 S / 30 H + 12 S / 44 H + 24 S |

- Der Kopf von Axt und Spitzhacke in der Hand ändert mit der Stufe Farbe und Größe. Die Stufen werden mit dem Spielstand gespeichert
  (ältere Spielstände starten bei Stufe 1). Zahlen und Preise stehen in `TOOL_DEFS` in `src/game/config.ts`.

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
  `localStorage` des Browsers: Platten samt Zustand, Bäume/Felsen mit Wachstumsstand, Holz, Stein, Planetengröße, Tiere, Uhrzeit und Position.
- Im Startmenü erscheint dann **Weiterspielen**; **Neues Spiel** (zweimal tippen) überschreibt den Stand.
- Ohne Konto liegt der Stand nur auf dem jeweiligen Gerät/Browser und geht verloren, wenn die Browserdaten gelöscht werden. Mit einem
  [Online-Konto](#online-konten-besuche-und-admin-panel) wird er zusätzlich in der Cloud gesichert. Ein beschädigter oder unbrauchbarer
  Stand wird ignoriert.

Kosten, Reichweite, Plattengröße, Wachstumszeiten, Planetengrößen usw. stehen zentral in `src/game/config.ts` (`BUILD`, `CONFIG`, `PLANET`).

## Projektstruktur

```
├── index.html, vite.config.ts
├── src/
│   ├── main.ts              # Verdrahtung Spiel <-> UI
│   ├── game/                # Game-Loop, Config/Balancing, Input, Kamera, Audio, Sphären-Mathematik
│   ├── entities/            # Planet (Ozean), Plates (Sechseck-Platten), Resources (Bäume/Felsen), Player, Meteors, Particles, GroundFx, Sky
│   ├── net/                 # API-Client und Cloud-Abgleich (Konto, Spielstand hoch/runter, Admin-Befehle)
│   └── ui/                  # HUD, Screens (Menü/Pause), Online-Fenster (Konto, Spieler, Admin), Touch-Steuerung
├── worker/                  # Cloudflare Worker + D1 (Konten, Inseln, Admin-API)
└── .github/workflows/       # deploy-pages.yml, deploy-worker.yml
```

## Lokal entwickeln

Voraussetzung: Node.js ≥ 20.

```bash
npm install
npm run dev              # http://localhost:5173
```

Weitere Skripte: `npm run build` (Typecheck + Produktions-Build), `npm run preview`, `npm run typecheck`.

## Online: Konten, Besuche und Admin-Panel

Optional lässt sich ein **Online-Konto** anlegen (Menü → *Anmelden*). Das Spiel läuft weiterhin komplett offline – ohne Konto oder
ohne Netz passiert einfach nichts Online-Seitiges.

- **Name:** Man wählt nur einen Namen (3–16 Zeichen). Jeder Name kann **nur einmal** vergeben werden – „Entity_2806“,
  „entity 2806“ und „ENTITY-2806“ zählen als derselbe Name.
- **Gerätecode:** Beim Registrieren erzeugt der Server einen geheimen Code (64 Hex-Zeichen) und speichert nur dessen SHA-256.
  Der Code liegt im Browser (localStorage) und ist der Schlüssel zum Namen – wie ein Passwort, nicht weitergeben. Auf einem
  zweiten Gerät meldet man sich unter *Konto → Ich habe schon ein Konto* mit diesem Code an.
- **Eigene Insel online:** Der Spielstand wird zusätzlich (höchstens alle 15 s) in der Cloudflare-D1-Datenbank gespeichert. Ein bereits
  vorhandener Offline-Stand wird bei der Registrierung übernommen. *Abmelden* entfernt den lokalen Stand, online bleibt er erhalten.
- **Besuche:** Unter *Spieler & Inseln* sieht man alle Spieler und kann ihre Inseln ansehen (nur zuschauen: kein Bauen, kein Abbauen,
  die eigene Partie bleibt unangetastet und läuft nach „Zurück“ weiter).

### Admin-Panel

Das Konto mit dem Namen **`Entity_2806`** (Einstellung `ADMIN_NAME` in `worker/wrangler.toml`) ist Admin. Statt *Spieler & Inseln* heißt der
Menüpunkt dann *🛡️ Spieler & Admin*; bei jedem Spieler gibt es *Verwalten*:

| Aktion | Wirkung |
|---|---|
| **Ressourcen geben** | Holz/Stein schenken (negative Zahlen nehmen weg) – kommt als Befehl beim Spieler an, sobald er spielt |
| **Werkzeuge** | Einzelnes Werkzeug oder alle auf Stufe 1–4 setzen |
| **Nachricht** | Kurzer Text, den der Spieler als Hinweis sieht |
| **Insel ansehen / bearbeiten** | Bearbeiten: kostenlos Platten bauen und entfernen, dann *Speichern*. Der Server übernimmt nur Platten und Pflanzen – Vorräte, Werkzeuge und Position des Spielers bleiben. Der Spieler lädt die Insel beim nächsten Abgleich (≈ 12 s) neu |
| **Insel zurücksetzen** | Der Spieler beginnt mit einer frischen Insel |
| **Sperren / Entsperren** | Gesperrte Konten kommen nicht mehr online (sie spielen offline weiter) |
| **Löschen** | Entfernt das Konto, der Name ist wieder frei |

> **Wichtig – Admin-Name zuerst belegen:** Es gibt kein Passwort, nur den Namen (so war es gewünscht). Wer `Entity_2806` **als Erstes**
> registriert, ist Admin. Direkt nach dem ersten Deployment des Workers also selbst registrieren und den Gerätecode sichern
> (*Konto → Anzeigen*). Wer den Code kennt, ist Admin – er gehört nie in einen Chat, ein Repo oder einen Screenshot.
> Geht der Code verloren, lässt sich der Name nur über die Datenbank freigeben
> (`npx wrangler d1 execute tiny-planet-db --remote --command "DELETE FROM players WHERE name_key='entity2806'"`).

### Backend (Worker + lokale D1)

```bash
cd worker
npm install
npm run migrate:local    # wrangler d1 migrations apply tiny-planet-db --local
npm run dev              # wrangler dev -> http://localhost:8787
npm test                 # Tests (API-Tests laufen gegen das echte Schema in node:sqlite)
```

`wrangler dev` nutzt eine lokale SQLite-Datenbank in `worker/.wrangler/` (nicht im Repo). CORS erlaubt für die
Entwicklung `localhost`/`127.0.0.1` automatisch. Das Frontend spricht standardmäßig den produktiven Worker an
(`src/net/api.ts`); lokal gegen den Dev-Worker: `VITE_API_URL=http://127.0.0.1:8787 npm run dev`.

## API

Basis-URL: der Worker (`https://tiny-planet-runner-api.<account-subdomain>.workers.dev`). Authentifizierung per
`Authorization: Bearer <Gerätecode>`.

| Methode | Pfad | Beschreibung |
|---|---|---|
| `POST` | `/api/register` | `{ name }` → `201 { name, token, admin, rev }`; `409` wenn der Name vergeben ist |
| `POST` | `/api/login` | `{ token }` → Konto zum Gerätecode (zweites Gerät) |
| `GET` | `/api/me?rev=N` | Konto, aktuelle Revision, wartende Admin-Befehle; der Spielstand nur, wenn sich die Revision geändert hat |
| `PUT` | `/api/save` | `{ rev, save }` → `{ rev }`; `409` mit dem neuen Stand, wenn der Admin die Insel inzwischen geändert hat |
| `POST` | `/api/ack` | `{ upTo }` bestätigt angewendete Admin-Befehle |
| `GET` | `/api/players` | Spielerliste (Admin sieht zusätzlich Vorräte und gesperrte Konten) |
| `GET` | `/api/players/:name/island` | Insel eines Spielers (zum Besuchen) |
| `POST` | `/api/admin/players/:name/give` · `tools` · `message` · `ban` · `reset` | Admin-Befehle (siehe Tabelle oben) |
| `PUT` | `/api/admin/players/:name/island` | Admin ersetzt Platten/Pflanzen der Insel |
| `DELETE` | `/api/admin/players/:name` | Konto löschen |
| `GET`/`POST` | `/scores` | Altes Highscore-Backend, vom Spiel nicht mehr genutzt |

**Schutzmaßnahmen:**

- **CORS** nur für die GitHub-Pages-Domain (`ALLOWED_ORIGIN` in `worker/wrangler.toml`) und `localhost`; Requests mit fremder `Origin` werden mit 403 abgelehnt.
- **Namen:** nur lateinische Buchstaben, Ziffern, Umlaute, Leerzeichen, `_`, `-` (keine Lookalike-Zeichen anderer Schriften); Rollen-Namen wie „Admin“ sind gesperrt.
- **Spielstände** werden serverseitig streng geprüft und neu aufgebaut (nur bekannte Felder, begrenzte Mengen, max. 200 KB), bevor andere sie laden.
- **Rate Limiting:** max. 12 Registrierungsversuche pro 10 Minuten und IP (nur als abgeschnittener SHA-256-Hash, wenige Minuten gespeichert); Spielstand-Uploads frühestens alle 4 s; max. 500 Konten.
- **SQL:** ausschließlich Prepared Statements. Namen erscheinen im Frontend nur per `textContent` (kein XSS).
- Der Gerätecode wird serverseitig nur als SHA-256 gespeichert.

> Hinweis: Der Spielstand kommt vom Client – das ist ein Hobbyspiel ohne echte Anti-Cheat-Lösung.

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
