# Takeproof-Benutzerhandbuch

## Überblick

Takeproof führt vorhandene Playwright-Testsuiten lokal auf Ihrem Rechner aus und erstellt daraus Nachweise für Tickets: Screenshots, kompakte H.264-MP4-Videos, verständliche Fehlerdiagnosen und eigenständige HTML-Übersichten, die direkt von der Festplatte ohne externe Netzwerkanfragen geöffnet werden können.

Takeproof arbeitet lokal über die Befehlszeile oder über eine lokale Weboberfläche, die ausschließlich auf `127.0.0.1` lauscht. Es verändert während der Nachweiserstellung niemals Dateien des Zielprojekts, fragt oder speichert niemals Passwörter und wendet keine Selektor-Reparatur ohne ausdrückliche menschliche Freigabe der exakten Änderung an.

## Installation

Voraussetzungen:

- Node.js `22.22.3+`, `24.15.0+` oder `26+`.
- Ein vorhandenes Playwright-Projekt (`@playwright/test` `1.50.0` oder neuer für Nachweise und Diagnose; `1.60.0` oder neuer mit `locator.normalize()` für Selektor-Reparaturen) mit eigenen installierten Abhängigkeiten und Browsern.

Installieren Sie das Paketarchiv global und prüfen Sie den Befehl:

```bash
npm install -g ./dist/takeproof-0.1.0.tgz
takeproof --version
takeproof --help
```

Takeproof deklariert `ffmpeg-static` als optionale Abhängigkeit für die H.264-MP4-Komprimierung. Hinter einem Unternehmensproxy oder in einer Offline-Umgebung installieren Sie ohne optionale Abhängigkeiten und stellen ein H.264-fähiges `ffmpeg` über `PATH`, `--ffmpeg` oder die Einstellungen bereit:

```bash
npm install -g --omit=optional ./dist/takeproof-0.1.0.tgz
```

Ist kein H.264-fähiges `ffmpeg` verfügbar, läuft Takeproof normal weiter und liefert die aufgenommenen `.webm`-Videos mit der ausdrücklichen Warnung `webm-fallback`.

## Nachweise erzeugen

Takeproof sucht ab `--tests` aufwärts nach `playwright.config.*` (oder nutzt `--config`) und löst `@playwright/test` aus dem Zielprojekt auf. Für die Ausführung wird eine temporäre Konfigurationsdatei neben dem Original angelegt, nach Abschluss oder Abbruch entfernt und der Arbeitsordner von Playwright strikt vom Zielprojekt und vom Ausgabeordner getrennt gehalten.

Listen Sie passende Tests ohne Browserstart auf, erzeugen Sie Nachweise für die gesamte Suite oder filtern Sie nach Ticket und maximaler Videogröße:

```bash
takeproof list --tests ./tests
takeproof generate --tests ./tests --output ./evidence
takeproof generate --tests ./tests --output ./evidence --ticket TMA-101 --max-size 10
```

Verhalten des Ausgabeordners:

- Ticket-Kennungen werden zuerst aus den Test-Tags und andernfalls aus dem vollständigen Titel anhand des Ticket-Musters (Standard `[A-Z][A-Z0-9]+-\d+`) gelesen. Tests ohne Ticket werden unter `no-ticket/` veröffentlicht.
- Jeder Ticket-Ordner enthält eine Nachweisübersicht (`summary.html`) sowie einen Unterordner pro bestandenem Test mit `evidence.json`, geordneten PNG-Screenshots (`01-...png`, `99-final.png`) und `video.mp4` (Standard: 1280x720, 12 Bilder pro Sekunde, H.264 CRF 30).
- Fehlgeschlagene Tests landen ausschließlich unter `<ticket>/_failed/` und werden weder mit bestandenen Nachweisen gemischt noch in den Ticket-ZIP-Download aufgenommen.
- Schlägt ein Test fehl, der zuvor bestandene Nachweise hatte, werden dessen ältere Nachweise nach `<ticket>/_previous/` verschoben.
- `takeproof generate` repariert niemals Selektoren, versucht keinen alternativen Selektor und verbirgt keine Fehler.

## Aufzeichnungsgrenzen und ehrliche Berichte

Takeproof berichtet exakt das Beobachtete und weist auf alle Grenzen hin:

- **Screenshot-Erkennung:** Takeproof sammelt den automatischen abschließenden Vollseiten-Screenshot, Bilder aus `testInfo.attach(...)` sowie PNG-Dateien innerhalb von `testInfo.outputPath(...)`. Bilder, die außerhalb des Test-Ausgabeordners gespeichert werden, können nicht erkannt werden.
- **Eigene Browser-Kontexte:** Erstellt ein Test einen eigenen Kontext mit `browser.newContext()`, nimmt Playwright für diesen Kontext kein Video automatisch auf. Takeproof weist in der Konsole und in `summary.html` ausdrücklich darauf hin.
- **Wiederholung und Zusicherungen:** Tests, die erst nach einer Wiederholung bestanden haben, sowie Tests ohne erfasste Zusicherungen werden in der Konsole und in `summary.html` deutlich mit Warnungen ausgewiesen.
- **Übersprungene Tests und erwarteter Fehler:** Als übersprungen gewertete Tests und Tests mit dem Ergebnis erwarteter Fehler werden in der Übersicht und Konsole gezählt und erzeugen keine Ordner mit bestandenen Nachweisen.
- **Fehlerdiagnose:** Jeder Fehler wird klassifiziert (`not-found`, `ambiguous`, `not-visible`, `disabled`, `covered`, `unstable`, `assertion`, `navigation`, `session`, `timeout`, `browser`, `code` oder `unknown`) und mit verständlicher Erklärung, empfohlenem nächsten Schritt sowie der ursprünglichen Playwright-Meldung ausgegeben. Nicht zuzuordnende Fehler werden als `unknown` gemeldet und niemals geraten.

## Angemeldete Sitzungen

Takeproof fragt, liest und speichert niemals Passwörter. Stattdessen melden Sie sich manuell in einem sichtbaren Browserfenster an, und Takeproof speichert den resultierenden Browserzustand (Cookies, `localStorage`, `IndexedDB` und `sessionStorage`) als benannte Sitzung:

```bash
takeproof session login --tests ./tests --name admin --url https://app.example.com/login
takeproof session list
takeproof session check admin --tests ./tests
takeproof generate --tests ./tests --output ./evidence --session admin
takeproof session delete admin
```

Wichtige Sicherheits- und Lebenszyklusregeln:

- Sitzungsdateien werden außerhalb jedes Zielprojekts mit Zugriffsrechten nur für den aktuellen Benutzer gespeichert und laufen automatisch ab (Standard: 12 Stunden).
- Jede Person mit Zugriff auf eine Sitzungsdatei kann bis zum Ablauf oder Widerruf der Sitzung als dieses angemeldete Konto handeln. Löschen Sie Sitzungen nach Gebrauch und kopieren Sie sie niemals in ein Repository.
- `session list` zeigt ausschließlich Metadaten (Name, Projekt, Origin, Erstellung und Ablauf) und gibt niemals Token oder Cookies aus.
- Bei Ausführung mit `--session` prüft Takeproof die Sitzung vorab, vergewissert sich, dass der Origin der Sitzung zum Ziel-Origin passt, überspringt Playwright-Anmeldeabhängigkeiten und diagnostiziert Weiterleitungen zur Anmelde-URL als `session`.

## Lokale Weboberfläche

Starten Sie die lokale Weboberfläche, um Projekte auszuwählen, Sitzungen zu verwalten, Tests zu filtern und auszuführen, Nachweis-Galerien und Videos anzusehen, Diagnosen zu prüfen, Reparaturvorschläge zu bewerten und Einstellungen im Browser zu bearbeiten:

```bash
takeproof web
takeproof web --port 4300 --no-open
```

Hinweise zu Sicherheit und Betrieb:

- Der Server lauscht ausschließlich auf `127.0.0.1` und gibt im Terminal eine URL mit Einmal-Token aus. Beim Öffnen wird dieses Token einmalig gegen ein `HttpOnly`-, `SameSite=Strict`-Cookie eingetauscht.
- Die Oberfläche sendet keine Netzwerkanfragen außerhalb von `127.0.0.1`.
- Es kann jeweils nur eine Ausführung oder Reparatur gleichzeitig aktiv sein. Ein Neuladen des Browsers stellt den laufenden Fortschritt wieder her; ein Abbruch beendet den Lauf ohne Teilveröffentlichung.
- Das heruntergeladene Nachweis-ZIP enthält nur bestandene Nachweise und `summary.html` ohne `_failed` und `_previous`.

## Selektoren reparieren

Die Selektor-Reparatur ist strikt optional und von `generate` getrennt. Um Element-Fingerabdrücke von Tests zu speichern, die im ersten Versuch bestehen, führen Sie `generate` mit `--learn` aus. Schlägt ein Selektor später mit `not-found` oder `ambiguous` fehl, untersucht `repair` Kandidaten, prüft sie im Arbeitsspeicher und erstellt einen Vorschlag:

```bash
takeproof generate --tests ./tests --output ./evidence --learn
takeproof repair --tests ./tests --ticket TMA-101
takeproof repair --list
takeproof repair --apply <proposal-id>
takeproof repair --discard <proposal-id>
```

Sicherheitsregeln von `repair`:

- Kandidaten werden im Arbeitsspeicher geprüft, ohne Dateien zu verändern, und müssen 3 aufeinanderfolgende vollständige Testläufe bestehen.
- Kandidaten mit riskanten Namen (etwa Löschen, Bezahlen, Absenden, Unterschreiben oder Abbrechen) sowie Kandidaten mit niedriger Konfidenz erfordern vor dem Versuch eine ausdrückliche Bestätigung.
- Eine Reparatur ändert ausschließlich einen literalen Lokator-Ausdruck auf einer Seitenwurzel; sie ändert niemals Zusicherungen, Testdaten, Zeitlimits oder die Schrittfolge und warnt deutlich, wenn derselbe Lokator auch in einer Zusicherung verwendet wird.
- Jeder Vorschlag wird einzeln freigegeben; es gibt keine Schaltfläche „Alle annehmen“. Nach dem Anwenden führt Takeproof alle betroffenen Tests aus und stellt die ursprüngliche Datei automatisch wieder her, falls ein betroffener Test fehlschlägt.
- Wird kein passendes Element gefunden, weist Takeproof darauf hin, dass dies auf eine tatsächliche Änderung oder einen Fehler in der Anwendung hindeuten kann.

## Sprachen und Einstellungen

Takeproof unterstützt sechs Sprachen für Befehlszeile, Weboberfläche und Nachweisübersichten: Englisch (`en`), Spanisch (`es`), Französisch (`fr`), Deutsch (`de`), Italienisch (`it`) und europäisches Portugiesisch (`pt`).

Die Sprachwahl folgt dieser Reihenfolge: `--lang`, gespeicherte Einstellungen, Betriebs- oder Browsersprache und schließlich `en`. Mit `--evidence-lang` legen Sie die Sprache von `summary.html` unabhängig fest. Optionsnamen, `--json`-Ausgaben, Rückgabecodes (`0` bestanden, `1` Testfehler oder Reparatur nicht möglich, `2` Nutzungs-, Konfigurations- oder Sitzungsfehler, `3` interner Fehler, `130` abgebrochen) sowie ursprüngliche Playwright-Meldungen werden nicht übersetzt:

```bash
takeproof generate --tests ./tests --output ./evidence --lang en --evidence-lang en
takeproof generate --tests ./tests --output ./evidence --ffmpeg /path/to/ffmpeg --json
```

Die gespeicherten Einstellungen (bearbeitbar in der Weboberfläche oder in der Benutzer-Einstellungsdatei) umfassen Oberflächensprache, Sprache der Nachweisübersicht, Ticket-Muster, Verlangsamung (Standard `300` ms), Viewport-Größe (`1280x720`), Video-CRF (`30`), maximale Videogröße, benutzerdefinierten `ffmpeg`-Pfad, Standard-Browser-Kanal, lokalen Server-Port (`4300`, wirksam ab Neustart) und Sitzungsdauer (`12` Stunden). Befehlszeilenoptionen haben für den jeweiligen Aufruf stets Vorrang vor den gespeicherten Einstellungen.
