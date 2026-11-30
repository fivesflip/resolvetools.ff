# Edit Tools für DaVinci Resolve Studio

Workflow-Integration-Plugin für DaVinci Resolve Studio (macOS). Gegenstück zu [Edit Tools für Premiere Pro](https://github.com/fivesflip/premieretools.ff).

- **Footage Sync:** importiert neue Dateien aus `02_Footage`, `03_Audio` und `04_Graphics` in gleichnamige Bins im Media Pool. Proxies aus `Proxy`-, `Proxies`- oder `SUB`-Ordnern werden nicht importiert, sondern ans Original gehängt (Abspielen: Wiedergabe › Proxy-Medien verwenden).
- **Erste Timeline:** legt bei einem neuen Projekt eine 1920×1080-Timeline mit der Framerate des Footage an.
- **Stabilisieren:** stabilisiert die markierten Clips. Klappt das bei einem Clip mit Speed nicht direkt, wird er vorher zum Compound Clip. Auch als Script für einen Shortcut.
- **Interview Enhance:** verbessert Interviews aus `03_Audio/…Interview(s)` lokal mit DeepFilterNet: Rauschen raus, voller, P-Laute gedämpft, −8 LUFS.

Resolve speichert Projekte in einer Datenbank, nicht neben dem Footage. Das Panel sucht deshalb einen Ordner, der wie das Resolve-Projekt heißt (unter `~/Documents/filmmaking` und `/Volumes`); sonst wählst du ihn einmal über **Ordner**, danach merkt es ihn sich.

Braucht **DaVinci Resolve Studio**. Die kostenlose Version lädt keine Workflow-Integration-Plugins.

## Installation

Terminal öffnen und einfügen:

```bash
curl -fsSL https://raw.githubusercontent.com/fivesflip/resolvetools.ff/main/install.sh | bash
```

Mit Interview Enhance (installiert ffmpeg über Homebrew und eine Python-3.11-Umgebung, ca. 1–2 GB; teilt sie sich mit Edit Tools für Premiere):

```bash
curl -fsSL https://raw.githubusercontent.com/fivesflip/resolvetools.ff/main/install.sh | bash -s -- --enhance
```

Danach:

1. DaVinci Resolve Studio neu starten.
2. **Workspace › Workflow Integrations › Edit Tools** öffnen.
3. **Ordner** klicken und den Projektordner wählen.
4. Shortcut fürs Stabilisieren: Resolves eigene Tastenbelegung kennt keine Scripts, deshalb über macOS. **Systemeinstellungen › Tastatur › Tastaturkurzbefehle › App-Kurzbefehle › +**, App „DaVinci Resolve“, Menütitel `Edit Tools Stabilize`, Taste z. B. Cmd+4. Oder im Terminal (danach Resolve neu starten):

   ```bash
   defaults write com.blackmagic-design.DaVinciResolve NSUserKeyEquivalents -dict-add "Edit Tools Stabilize" "@4"
   ```

   Ist die Taste in Resolve schon belegt, wähl lieber eine freie Kombination.

**Automatisch mit Resolve öffnen:** Resolve startet Workflow-Plugins nicht selbst. `tools/autostart.sh install` (oder `--autostart` beim Installer) legt die kleine App `~/Applications/Edit Tools Autostart.app` an, die beim Login startet und einmal pro Resolve-Start den Menüpunkt Workspace › Workflow Integrations › Edit Tools anklickt, sobald Resolve vorne ist. Sie braucht die Freigabe unter Systemeinstellungen › Datenschutz & Sicherheit › Bedienungshilfen (und einmal „System Events steuern“). Die Logik liegt in `tools/autostart-core.applescript`, Änderungen daran brauchen keine neue Freigabe. Log: `~/Library/Logs/EditTools/autostart.log`.

**Palette:** Das Fenster ist rahmenlos, bleibt über Resolve und verschwindet, wenn ein anderes Programm vorne ist. Mit „–“ klappt es zum runden Button ein (ziehen zum Verschieben, klicken zum Ausklappen); die Zahl daran zählt neu importierte Dateien. Auto-Sync läuft in beiden Zuständen.

`WorkflowIntegration.node` (Blackmagics Brücke zu Resolve) ist nicht im Repo. Der Installer kopiert sie aus deiner Resolve-Installation.

## Updates

Updates installieren sich von selbst: beim Öffnen des Plugins und dann alle 3 Stunden, aber nur wenn gerade kein Sync, keine Timeline-Anlage und kein Enhance läuft. Einstellungen bleiben erhalten. Änderungen am Fenster selbst (`main.js`) greifen erst, wenn du das Plugin neu öffnest.

Ein Git-Checkout wird nie überschrieben, dort mit `git pull` aktualisieren.

## Veröffentlichen (Entwicklerrechner)

`tools/autopublish.js` beobachtet das Repo. 60 Sekunden nach der letzten Änderung prüft es die Syntax aller Dateien, zählt die Patch-Version in `manifest.xml` und `package.json` hoch, committet und pusht. Fehlerhafter Code wird nicht gepusht, sondern landet als Mitteilung und in `~/Library/Logs/EditTools/resolvetools-autopublish.log`.

```bash
tools/autopublish.sh install     # startet mit dem Mac
tools/autopublish.sh status
tools/autopublish.sh uninstall
```

## Aufbau

- `main.js`, `preload.js`: Electron-Fenster und Brücke zu Resolve
- `index.html`, `js/panel.js`: Panel
- `js/resolve.js`: alles, was mit der Resolve-API spricht
- `js/scan.js`, `js/enhance.js`, `js/rate.js`: Ordner-Scan, Enhance, Framerate (wie in der Premiere-Version)
- `scripts/Edit Tools Stabilize.py`: Shortcut-Script
- `tools/enhance.py`: Interview Enhance
- Log: `~/Library/Logs/EditTools/resolvetools.log`, Entwicklertools im Panel mit Cmd+Alt+I
