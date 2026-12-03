# 🪐 Tiny Planet Runner

Ein kleines 3D-Browserspiel im Low-Poly-Stil: Du läufst auf einem winzigen, runden Planeten mit eigener
Schwerkraft, sammelst leuchtende Kristalle und weichst Meteoriten aus. Nach jeder Runde **wächst der Planet** –
und die Meteoriten werden schneller und häufiger. Ein Highscore-Backend (Cloudflare Worker + D1) speichert die Top 10.

- **Frontend:** Vite + TypeScript + [Three.js](https://threejs.org/), gehostet auf GitHub Pages
- **Backend:** Cloudflare Worker + D1 (SQLite) für das Leaderboard
- **Ohne externe Assets:** Grafik komplett prozedural, Sounds & Musik per WebAudio generiert

## Spielprinzip

| | |
|---|---|
| **Ziel** | Kristalle einsammeln (`10 × Runde` Punkte pro Kristall) |
| **Gefahr** (nur mit „Meteoriten: an") | Meteoriten kündigen sich mit einem roten Kreis am Boden an. Ein Treffer kostet 1 von 3 Leben. Über den Einschlag **springen** schützt ebenfalls. |
| **Runden** | Nach `5 + 2 × Runde` Kristallen beginnt die nächste Runde: der Planet wächst, Meteoriten werden schneller und häufiger. |
| **Game Over** | Name eingeben (max. 16 Zeichen) und in die Top 10 eintragen. |
| **Welt bauen** | Du startest auf drei Sechseck-Platten mitten im Ozean. Bäume geben Holz, davon kaufst du neue Platten im Meer. Später gibt es Felsplatten zum Steinabbau – Details unten. |

### Steuerung

- **Desktop:** `WASD` / Pfeiltasten laufen, `Leertaste` springt, `1` / `2` / `3` kaufen Holz-, Fels- bzw. Steinplatte
  (alternativ `B` / `N` / `G`), `C` wechselt die Ansicht, `P`/`Esc` Pause, `M` Ton an/aus
- **Touch (iPad/Smartphone):** virtueller Joystick links (erscheint dort, wo der Finger aufsetzt), Sprung-Button rechts,
  darüber die drei Platten-Buttons und oben ein Kamera-Knopf für die Ansicht; alles gleichzeitig bedienbar (Multi-Touch)

Die Kamera folgt von hinten/oben und richtet sich immer an der Planetennormale aus.

### Ansichten und Meteoriten-Schalter

- **Ansicht (`C` / Kamera-Knopf):** Verfolger → Weit → Vogelperspektive → Ego-Ansicht. Die Wahl wird gespeichert.
- **Meteoriten:** Standardmäßig sind sie **aus** (friedlicher Modus: keine Meteoriten, keine Leben, kein Game Over, kein Eintrag in
  die Bestenliste). Im Startmenü lässt sich *Meteoriten: an* einschalten – dann gilt das Abenteuer mit 3 Leben und Bestenliste.
  Die Einstellung wird gespeichert.

### Welt bauen: Platten im Ozean

- **Start:** Der Planet ist ein Ozean. Man steht auf drei Startplatten mit ein paar Bäumen. Nur auf Platten kann man laufen –
  das Wasser ist tabu (Springen über kleine Lücken geht, landet man im Wasser, platscht es und man wird zur nächsten Platte geschoben).
- **Ernten:** Steht man nah an einem Baum (3 Holz) oder Felsen (2 Stein) und rennt nicht, schlägt der Astronaut automatisch mit
  der Axt zu; ein Fortschrittsbalken zeigt den Abbau. Bäume/Felsen wachsen nach.
- **Platten kaufen:** Eine grüne/rote Vorschau zeigt, wo die nächste Platte entsteht (freier Platz in Blickrichtung, am Rand der
  bestehenden Platten). `1`/`2`/`3` bzw. die Buttons kaufen sie.

  | Platte | Kosten | Freigeschaltet | Besonderheit | Haltbarkeit |
  |---|---|---|---|---|
  | Holzplatte | 4 Holz | von Anfang an | trägt einen nachwachsenden Baum | 2 Einschläge |
  | Felsplatte | 8 Holz | nach 3 gekauften Platten | trägt 2 Felsen → **Steinabbau** | 3 Einschläge |
  | Steinplatte | 5 Stein + 2 Holz | nach 3 gekauften Platten | sehr stabil | 5 Einschläge |

  Das Holz wird alle 2 gekauften Platten um 1 teurer (`priceStep`). Startplatten sind unzerstörbar.
- **Meteoriten:** Sie treffen vor allem die Platten. Beschädigte Platten werden rötlich und gehen irgendwann unter
  (samt Bäumen/Felsen darauf). Mit dem Planeten wachsen auch die Platten.
- **Punkte:** Bauen und Ernten geben keine Punkte, die Wertung (und damit die Server-Plausibilitätsprüfung) bleibt unverändert.
  Kosten, Reichweite, Plattengröße usw. stehen unter `BUILD` in `src/game/config.ts`.

## Projektstruktur

```
├── index.html, vite.config.ts, .env.example
├── src/
│   ├── main.ts              # Verdrahtung Spiel <-> UI
│   ├── game/                # Game-Loop, Config/Balancing, Input, Kamera, Audio, Sphären-Mathematik
│   ├── entities/            # Planet (Ozean), Plates (Sechseck-Platten), Resources, Player, Crystals, Meteors, Particles, GroundFx, Sky
│   ├── ui/                  # HUD, Screens (Menü/Pause/Game Over), Leaderboard, Touch-Steuerung
│   └── api/                 # API-Client + lokaler Highscore (localStorage)
├── worker/                  # Cloudflare Worker + D1
│   ├── wrangler.toml
│   ├── migrations/          # 0001_init.sql (scores), 0002_rate_limits.sql
│   ├── src/                 # index.ts (Routen), validation.ts, cors.ts
│   └── test/                # Unit-Tests (node:test)
└── .github/workflows/       # deploy-pages.yml, deploy-worker.yml
```

Das Balancing (Kristalle pro Runde, Meteoritenfrequenz, Planetengröße …) steht zentral in `src/game/config.ts`.
**Achtung:** `crystalsForRound` und `crystalPoints` werden in `worker/src/validation.ts` für die
Plausibilitätsprüfung gespiegelt – bei Änderungen am Scoring beide Stellen anpassen.

## Lokal entwickeln

Voraussetzung: Node.js ≥ 20.

### Frontend

```bash
npm install
cp .env.example .env     # VITE_API_URL=http://localhost:8787
npm run dev              # http://localhost:5173
```

Weitere Skripte: `npm run build` (Typecheck + Produktions-Build), `npm run preview`, `npm run typecheck`.
Ist `VITE_API_URL` leer oder die API nicht erreichbar, läuft das Spiel trotzdem: die Bestenliste zeigt „offline“,
der persönliche Highscore liegt in `localStorage`.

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
| `deploy-pages.yml` | Push auf `main` | `npm ci` → `npm run build` → GitHub Pages (`actions/deploy-pages`) |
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
3. **GitHub-Secrets und -Variable** setzen (Token bzw. Account-ID aus der Shell, nicht in Dateien):
   ```bash
   printf %s "$CLOUDFLARE_API_TOKEN"  | gh secret set CLOUDFLARE_API_TOKEN
   printf %s "$CLOUDFLARE_ACCOUNT_ID" | gh secret set CLOUDFLARE_ACCOUNT_ID
   gh variable set VITE_API_URL --body "https://tiny-planet-runner-api.<account-subdomain>.workers.dev"
   ```
4. **`ALLOWED_ORIGIN`** in `worker/wrangler.toml` auf `https://<github-user>.github.io` setzen (nur die Origin, ohne Pfad).
5. **GitHub Pages aktivieren:** Settings → Pages → *Source: GitHub Actions* – oder
   `gh api -X POST repos/<user>/<repo>/pages -f build_type=workflow`.
6. Auf `main` pushen – ab jetzt deployen die Workflows automatisch. Das Spiel liegt unter
   `https://<github-user>.github.io/<repo-name>/`.

## Lizenz

Privates Hobbyprojekt – alle Assets (Grafik, Sound) sind im Code generiert.
