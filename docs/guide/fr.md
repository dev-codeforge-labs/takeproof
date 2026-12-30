# Guide d'utilisation de Takeproof

## Présentation

Takeproof exécute les suites de tests Playwright existantes sur votre poste et produit des preuves prêtes à être jointes à un ticket : captures d'écran, vidéos MP4 H.264 compactes, diagnostic des échecs en langage clair et résumés HTML autonomes qui s'ouvrent directement depuis le disque sans requête réseau externe.

Takeproof fonctionne localement depuis la ligne de commande ou via une interface web locale écoutant exclusivement sur `127.0.0.1`. Il ne modifie jamais les fichiers du projet cible lors de la génération de preuves, ne demande ni ne stocke jamais de mot de passe et n'applique aucune réparation de sélecteur sans approbation humaine explicite du changement exact.

## Installation

Prérequis :

- Node.js `22.22.3+`, `24.15.0+` ou `26+`.
- Un projet Playwright existant (`@playwright/test` `1.50.0` ou ultérieur pour les preuves et le diagnostic ; `1.60.0` ou ultérieur avec `locator.normalize()` pour la réparation de sélecteurs) disposant de ses propres dépendances et navigateurs installés.

Installez l'archive empaquetée globalement puis vérifiez la commande :

```bash
npm install -g ./dist/takeproof-0.1.0.tgz
takeproof --version
takeproof --help
```

Takeproof déclare `ffmpeg-static` comme dépendance facultative pour la compression MP4 H.264. Derrière un proxy d'entreprise ou hors ligne, installez sans les dépendances facultatives puis placez un binaire `ffmpeg` compatible H.264 dans `PATH`, indiquez `--ffmpeg` ou renseignez le chemin dans Paramètres :

```bash
npm install -g --omit=optional ./dist/takeproof-0.1.0.tgz
```

Si aucun binaire `ffmpeg` compatible H.264 n'est disponible, Takeproof s'exécute normalement et livre les vidéos enregistrées au format `.webm` avec l'avertissement explicite `webm-fallback`.

## Génération des preuves

Takeproof recherche `playwright.config.*` en remontant depuis `--tests` (ou utilise `--config`) et résout `@playwright/test` depuis le projet cible. Il lance les tests avec un fichier de configuration temporaire placé à côté de l'original, le supprime à la fin ou en cas d'annulation, et garde le dossier de travail Playwright séparé du projet cible comme du dossier de livraison.

Listez les tests correspondants sans ouvrir de navigateur, générez les preuves pour toute la suite ou filtrez par ticket et taille maximale de vidéo :

```bash
takeproof list --tests ./tests
takeproof generate --tests ./tests --output ./evidence
takeproof generate --tests ./tests --output ./evidence --ticket TMA-101 --max-size 10
```

Fonctionnement du dossier de livraison :

- Les identifiants de ticket sont extraits d'abord des étiquettes du test, sinon du titre complet selon le motif de ticket (`[A-Z][A-Z0-9]+-\d+` par défaut). Les tests sans ticket sont publiés sous `no-ticket/`.
- Chaque dossier de ticket contient `summary.html` et un sous-dossier par test réussi comprenant `evidence.json`, les captures PNG ordonnées (`01-...png`, `99-final.png`) et `video.mp4` (1280x720, 12 images par seconde, H.264 CRF 30 par défaut).
- Les tests en échec sont placés uniquement sous `<ticket>/_failed/` et ne sont jamais mélangés aux preuves réussies ni inclus dans l'archive ZIP du ticket.
- Si un test qui disposait auparavant de preuves réussies échoue lors d'une exécution ultérieure, ses anciennes preuves sont déplacées vers `<ticket>/_previous/`.
- `takeproof generate` ne répare jamais de sélecteurs, n'effectue jamais de nouvel essai avec un autre sélecteur et ne masque jamais un échec.

## Limites de capture et rapport transparent

Takeproof rapporte uniquement ce qui a été observé et signale explicitement ses limites :

- **Détection des captures :** Takeproof collecte la capture finale automatique de pleine page, les images jointes via `testInfo.attach(...)` et les fichiers PNG écrits dans `testInfo.outputPath(...)`. Les images enregistrées à des emplacements arbitraires hors du dossier de sortie du test ne peuvent pas être détectées.
- **Contextes de navigateur propres :** Si un test crée son propre contexte avec `browser.newContext()`, Playwright n'enregistre pas automatiquement de vidéo pour ce contexte. Takeproof le signale explicitement dans la console et dans `summary.html`.
- **Nouvel essai et assertions :** Les tests ayant réussi uniquement après un nouvel essai ainsi que les tests sans aucune assertion enregistrée sont signalés par des avertissements dans la console et dans `summary.html`.
- **Tests ignorés et échec attendu :** Les tests au statut ignoré et ceux marqués en échec attendu sont comptabilisés dans le résumé et la console, et ne produisent aucun dossier de preuve réussie.
- **Diagnostic des échecs :** Chaque échec est classé (`not-found`, `ambiguous`, `not-visible`, `disabled`, `covered`, `unstable`, `assertion`, `navigation`, `session`, `timeout`, `browser`, `code` ou `unknown`) avec une explication claire, une prochaine étape suggérée et le message original de Playwright. Les échecs non reconnus sont signalés comme `unknown` sans deviner la cause.

## Sessions authentifiées

Takeproof ne demande, ne lit et ne stocke jamais de mot de passe. Vous vous connectez manuellement dans une fenêtre de navigateur visible et Takeproof enregistre l'état résultant (cookies, `localStorage`, `IndexedDB` et `sessionStorage`) sous une session nommée :

```bash
takeproof session login --tests ./tests --name admin --url https://app.example.com/login
takeproof session list
takeproof session check admin --tests ./tests
takeproof generate --tests ./tests --output ./evidence --session admin
takeproof session delete admin
```

Règles essentielles de sécurité et de cycle de vie :

- Les fichiers de session sont stockés hors de tout projet cible avec des permissions limitées à l'utilisateur courant du système et expirent automatiquement (12 heures par défaut).
- Toute personne ayant accès à un fichier de session peut agir avec ce compte connecté jusqu'à l'expiration ou la révocation de la session. Supprimez les sessions après usage et ne les copiez jamais dans un dépôt.
- `session list` affiche uniquement les métadonnées (nom, projet, origine, création et expiration) et n'affiche jamais de jetons ni de cookies.
- Avec `--session`, Takeproof vérifie la session avant le démarrage, contrôle que l'origine correspond à l'origine cible, ignore les projets de dépendance de connexion Playwright et diagnostique un retour sur l'URL de connexion comme `session`.

## Interface web locale

Démarrez l'interface web locale pour choisir un projet, gérer les sessions, filtrer et lancer des tests, consulter les galeries de preuves et les vidéos, examiner le diagnostic des échecs, passer en revue les propositions de réparation et modifier les paramètres dans votre navigateur :

```bash
takeproof web
takeproof web --port 4300 --no-open
```

Notes de sécurité et de fonctionnement :

- Le serveur écoute uniquement sur `127.0.0.1` et affiche dans le terminal une URL dotée d'un jeton à usage unique. L'ouverture de cette URL échange le jeton une seule fois contre un cookie `HttpOnly` et `SameSite=Strict`.
- L'interface n'effectue aucune requête réseau en dehors de `127.0.0.1`.
- Une seule exécution ou réparation peut être active à la fois. Recharger la page rétablit la progression en direct et l'annulation arrête l'exécution sans publier de preuves partielles.
- Le téléchargement ZIP contient uniquement les preuves réussies et `summary.html`, en excluant `_failed` et `_previous`.

## Réparation de sélecteurs

La réparation de sélecteurs est strictement volontaire et distincte de `generate`. Pour enregistrer les empreintes des éléments lors des tests réussis dès la première tentative, lancez avec `--learn`. Lorsqu'un sélecteur échoue ensuite avec `not-found` ou `ambiguous`, lancez `repair` pour examiner les candidats, les essayer en mémoire et évaluer les propositions :

```bash
takeproof generate --tests ./tests --output ./evidence --learn
takeproof repair --tests ./tests --ticket TMA-101
takeproof repair --list
takeproof repair --apply <proposal-id>
takeproof repair --discard <proposal-id>
```

Règles de sécurité appliquées par `repair` :

- Les candidats sont essayés en mémoire sans modifier aucun fichier et doivent réussir 3 exécutions complètes consécutives du test.
- Les noms de candidats évoquant des actions sensibles (supprimer, payer, envoyer, signer, annuler) et les candidats de faible confiance nécessitent une confirmation explicite avant l'essai.
- La réparation modifie uniquement une expression de localisateur littérale rattachée à la page ; elle ne touche jamais aux assertions, aux données de test, aux délais d'attente ni à l'ordre des étapes, et affiche un avertissement visible si le même localisateur est également utilisé dans une assertion.
- Chaque proposition est approuvée individuellement ; il n'existe aucun bouton « tout accepter ». Après application d'une proposition, Takeproof exécute tous les tests affectés et restaure automatiquement le fichier d'origine si l'un d'eux échoue.
- Si aucun élément correspondant n'est trouvé, Takeproof indique qu'il peut s'agir d'un changement réel ou d'une anomalie de l'application.

## Langues et paramètres

Takeproof prend en charge six langues pour la ligne de commande, l'interface web et les résumés de preuves : anglais (`en`), espagnol (`es`), français (`fr`), allemand (`de`), italien (`it`) et portugais européen (`pt`).

Le choix de la langue suit cet ordre : `--lang`, Paramètres enregistrés, langue du système ou du navigateur, puis `en`. Utilisez `--evidence-lang` pour choisir séparément la langue de `summary.html`. Les noms d'options, la sortie `--json`, les codes de sortie (`0` réussi, `1` échec de test ou réparation impossible, `2` erreur d'utilisation, de configuration ou de session, `3` erreur interne, `130` annulé) et les messages originaux de Playwright ne sont pas traduits :

```bash
takeproof generate --tests ./tests --output ./evidence --lang en --evidence-lang en
takeproof generate --tests ./tests --output ./evidence --ffmpeg /path/to/ffmpeg --json
```

Les Paramètres enregistrés (modifiables dans l'interface web ou dans le fichier de paramètres utilisateur) comprennent la langue de l'interface, la langue du résumé des preuves, le motif de ticket, le ralenti (`300` ms par défaut), les dimensions de la fenêtre d'affichage (`1280x720`), le CRF vidéo (`30`), la taille maximale de la vidéo, le chemin personnalisé vers `ffmpeg`, le canal de navigateur par défaut, le port du serveur local (`4300`, pris en compte au redémarrage) et la durée de vie de la session (`12` heures). Les options de la ligne de commande l'emportent toujours sur les Paramètres enregistrés pour l'exécution en cours.
