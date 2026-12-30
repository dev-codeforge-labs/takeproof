# Takeproof Glossary

This glossary fixes one formal, neutral term per product concept across all six supported languages (`en`, `es`, `fr`, `de`, `it`, `pt`). European Portuguese spelling and conventions are used for `pt` (see `DECISIONS.md` D7).

## Editorial rules

- Use a formal, neutral tone in all user-facing messages, web interface strings, summaries, and user guides.
- Never describe evidence, a repair, or a test as "correct" or "guaranteed" (or any localized equivalent). State what was checked and observed.
- Do not translate CLI command names, option flags (`--tests`, `--output`, `--session`, etc.), JSON keys, exit codes, or original Playwright error messages.
- Native-speaker review status: as recorded in `docs/specs/DECISIONS.md` (D17), no native speaker has yet reviewed the six language catalogues or the six user guides.

## Agreed terms

| Concept          | `en`             | `es`               | `fr`                 | `de`                               | `it`                    | `pt`                                        |
| ---------------- | ---------------- | ------------------ | -------------------- | ---------------------------------- | ----------------------- | ------------------------------------------- |
| Evidence         | Evidence         | Evidencias         | Preuves              | Nachweise                          | Evidenze                | Evidências                                  |
| Delivery folder  | Delivery folder  | Carpeta de entrega | Dossier de livraison | Ausgabeordner                      | Cartella di consegna    | Pasta de entrega                            |
| Session          | Session          | Sesión             | Session              | Sitzung                            | Sessione                | Sessão                                      |
| Fingerprint      | Fingerprint      | Huella             | Empreinte            | Fingerabdruck (pl. Fingerabdrücke) | Impronta (pl. Impronte) | Impressão digital (pl. Impressões digitais) |
| Proposal         | Proposal         | Propuesta          | Proposition          | Vorschlag                          | Proposta                | Proposta                                    |
| Diagnosis        | Diagnosis        | Diagnóstico        | Diagnostic           | Diagnose                           | Diagnosi                | Diagnóstico                                 |
| Retry            | Retry            | Reintento          | Nouvel essai         | Wiederholung                       | Ritentativo             | Nova tentativa                              |
| Skipped          | Skipped          | Omitida            | Ignoré               | Übersprungen                       | Saltato                 | Ignorado                                    |
| Expected failure | Expected failure | Fallo esperado     | Échec attendu        | Erwarteter Fehler                  | Fallimento atteso       | Falha esperada                              |
| Repair           | Repair           | Reparación         | Réparation           | Reparatur                          | Riparazione             | Reparação                                   |
| Summary          | Summary          | Resumen            | Résumé               | Übersicht                          | Riepilogo               | Resumo                                      |
| Settings         | Settings         | Ajustes            | Paramètres           | Einstellungen                      | Impostazioni            | Definições                                  |
| Ticket           | Ticket           | Ticket             | Ticket               | Ticket                             | Ticket                  | Ticket                                      |

## Allowed identical-to-English catalogue entries

Every non-English catalogue entry must be translated and distinct from the English string, except for proper nouns and exact native words or standard technical loanwords enforced by `packages/i18n/src/glossary.test.ts`:

- **All non-English locales (`es`, `fr`, `de`, `it`, `pt`)**: `ui.app.title` (`"Takeproof"`), `ui.tests.ticketFilter` (`"Ticket"`).
- **French (`fr`)**: `ui.failures.alternatives` (`"Alternatives"`), `ui.nav.session` (`"Session"`), `ui.nav.tests` (`"Tests"`), `ui.session.statusValid` (`"Active"`), `ui.session.title` (`"Sessions"`), `ui.tests.title` (`"Tests"`).
- **German (`de`)**: `summary.screenshots` (`"Screenshots"`), `summary.totalTests` (`"Tests: {count}"`), `summary.videos` (`"Videos"`), `ui.nav.tests` (`"Tests"`), `ui.session.origin` (`"Origin"`), `ui.tests.title` (`"Tests"`).
