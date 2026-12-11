# COGNITIF CONNEXION FOOT V2
# Cahier d'architecture technique — Exercise Configuration

**Version :** 1.0  
**Date :** 01 décembre 2026  
**Statut :** Phase 0 validée · Phases 1 / 1.1 / **2** livrées (backend only) · Phase 3+ non commencée  
**Périmètre :** Cognitif Connexion Foot V2 exclusivement

---

## Bandeau Phase 0 — Validation technique

| Élément | Décision |
|---|---|
| Verdict | Cahier v1.0 **techniquement validé** contre [`EXERCISE_CONFIGURATION_AUDIT.md`](./EXERCISE_CONFIGURATION_AUDIT.md) et les modèles SQLAlchemy existants |
| Source de vérité schémas / profils | **Code Pydantic backend** (registry + resolver), versionné via `schema_version` |
| `cognitive_tests.configuration` | Publication / seed optionnel du schéma **public** (sans secrets scoring), synchronisé depuis le code — pas vérité métier éditable ad hoc |
| `session_exercises.configuration` | Snapshot résolu, immuable hors `draft` |
| Snapshot attempt | Dans `test_results.result_data.execution` en premier ressort — **pas** de nouvelle colonne `test_attempts` au démarrage |
| Tables | **Aucune nouvelle table** pour Phase 1–5 si JSONB existants suffisent |
| Migrations Alembic | **Non requises** pour peupler/consommer les JSONB existants |
| Document supersédé | [`frontend/docs/exercise-configuration/EXERCISE_CONFIGURATION_ARCHITECTURE.md`](../../frontend/docs/exercise-configuration/EXERCISE_CONFIGURATION_ARCHITECTURE.md) — proposition audit-only historique |
| Phase 1 | Livré — [`EXERCISE_CONFIGURATION_PHASE_1_REPORT.md`](./EXERCISE_CONFIGURATION_PHASE_1_REPORT.md) |
| Phase 1.1 | Hardening H1/H2/H3/M1 — [`EXERCISE_CONFIGURATION_PHASE_1_1_REPORT.md`](./EXERCISE_CONFIGURATION_PHASE_1_1_REPORT.md) |
| Phase 2 | Session Snapshot backend — [`EXERCISE_CONFIGURATION_PHASE_2_REPORT.md`](./EXERCISE_CONFIGURATION_PHASE_2_REPORT.md) |
| Suite | **STOP** — attendre GO explicite avant Phase 3 (Runtime Injection) |

---

# 1. Objectif du projet

## 1.1 Contexte

Cognitif Connexion Foot V2 dispose actuellement de huit exercices cognitifs opérationnels.

Le système possède déjà :
- Un catalogue d'exercices.
- Un runner de séance.
- Des moteurs d'exécution frontend et backend.
- Des mécanismes de scoring.
- Deux moteurs de challenges sécurisés par HMAC.
- Des colonnes JSONB dédiées à la configuration.
- Une structure de stockage des résultats bruts.

Cependant, les paramètres des exercices sont principalement définis dans le code source. Les colonnes de configuration existantes ne sont pas encore exploitées par le runtime.

L'objectif est de transformer cette architecture en un système configurable, extensible, versionné et reproductible.

## 1.2 Objectifs fonctionnels

Le système doit permettre :

1. Au coach de choisir un exercice indépendamment des autres exercices de la séance.
2. De choisir un profil easy, medium ou hard pour chaque exercice.
3. De modifier tous les paramètres que l'exercice expose comme configurables.
4. De conserver les limites techniques et les règles métier sous contrôle du système.
5. De sauvegarder la configuration réellement utilisée.
6. De reproduire les stimuli aléatoires lorsque les informations nécessaires sont disponibles.
7. De conserver les résultats bruts.
8. De préparer une difficulté adaptative facultative.
9. De préserver l'interprétabilité des anciennes tentatives.
10. De permettre l'intégration de nouveaux exercices sans réécrire le système de configuration.

## 1.3 Objectifs non fonctionnels

- Maintenabilité.
- Extensibilité.
- Sécurité.
- Reproductibilité.
- Compatibilité avec l'historique.
- Faible couplage entre les exercices.
- Validation côté serveur.
- Absence de microservices supplémentaires.

---

# 2. Périmètre technique

## 2.1 Stack existante

| Composant | Technologie |
|---|---|
| Backend | FastAPI |
| Langage backend | Python |
| ORM | SQLAlchemy 2.x Async |
| Validation backend | Pydantic v2 |
| Base de données | PostgreSQL / Neon |
| Frontend | Next.js 16 |
| UI | React 19 |
| Langage frontend | TypeScript |
| Tests backend | Pytest |
| Tests frontend | Vitest |
| Tests E2E | Playwright |
| Architecture | Modular Monolith |

## 2.2 Architecture générale

Le projet conserve son architecture Modular Monolith.

Aucun microservice supplémentaire n'est nécessaire.

Le domaine Exercise Configuration doit être intégré au backend existant, avec des responsabilités distinctes.

Le frontend conserve les responsabilités suivantes :
- Présentation des profils.
- Formulaires de configuration.
- Affichage des contraintes.
- Transmission des choix du coach.
- Injection de la configuration résolue dans les moteurs d'exécution.

Le backend demeure la source de vérité concernant :
- Les paramètres autorisés.
- Les profils de difficulté.
- La validation.
- La résolution de configuration.
- Les snapshots.
- Les seeds serveur.
- La validation des résultats.

---

# 3. Décisions métier définitives

| Décision | Règle |
|---|---|
| Difficulté | Indépendante par exercice |
| Profils | Easy, Medium, Hard |
| Personnalisation | Tous les paramètres exposés comme configurables |
| Configurations entièrement libres | Fonctionnalité future |
| Adaptation | Facultative et spécifique à l'exercice |
| Randomisation | Contrôlée et reproductible |
| Résultats | Métriques brutes |
| Scoring | Contrôlé exclusivement par le système |
| Modification de configuration | Draft uniquement |
| Première implémentation | Visual Tracking |
| Football Visual Scanning | Classification des contenus avant création de niveaux basés sur les séquences |
| Digit Memory | Conservation du protocole actuel stop-on-fail |
| Intégrité observation | Renforcement progressif |

## 3.1 Règle fondamentale

La difficulté d'un exercice ne doit jamais dépendre de la difficulté sélectionnée pour un autre exercice.

Chaque configuration est résolue indépendamment à partir de son propre identifiant d'exercice.

## 3.2 Modification après création

- Draft : modification autorisée.
- In progress : configuration verrouillée.
- Completed : configuration définitive.
- Cancelled : historique conservé.

*(FAIT runtime actuel : le remplacement de la liste d'exercices est déjà refusé hors `draft` dans `session_service.py` — le verrouillage de configuration s'alignera sur cette règle.)*

---

# 4. Architecture fonctionnelle cible

Le système est organisé autour de sept responsabilités.

## 4.1 Exercise Registry

Responsable de l'identité et des capacités de chaque exercice.

Informations :
- Slug.
- Nom.
- Version de l'exercice.
- Mode d'exécution.
- Schéma de configuration.
- Profils disponibles.
- Capacités de randomisation.
- Capacités d'adaptation.
- Version du scoring.

Le registre ne doit pas contenir l'intégralité de la logique d'exécution.

## 4.2 Configuration Schema

Décrit les paramètres configurables.

Chaque paramètre doit déclarer :

| Propriété | Description |
|---|---|
| key | Identifiant stable |
| type | Integer, number, boolean, string, enum |
| default | Valeur de référence |
| minimum | Limite minimale éventuelle |
| maximum | Limite maximale éventuelle |
| configurable | Modification autorisée par le coach |
| difficulty_impact | Impact sur la difficulté |
| unit | Unité de mesure |
| description | Explication fonctionnelle |

Le schéma doit également permettre de définir :
- Des dépendances entre paramètres.
- Des contraintes croisées.
- Des valeurs autorisées.
- Des règles de validation spécifiques à l'exercice.

Le backend est responsable de la validation définitive.

## 4.3 Difficulty Profiles

Chaque exercice déclare ses propres profils.

Les profils ne sont pas universels.

Exemple conceptuel :

- Easy : sollicitation cognitive plus faible.
- Medium : difficulté de référence.
- Hard : sollicitation cognitive plus élevée.

Les paramètres et leurs valeurs doivent être définis à partir de la mécanique réelle de chaque exercice.

Le profil Medium devra initialement préserver les comportements actuels autant que possible.

Toute différence entre les anciennes constantes et les nouvelles valeurs devra être documentée et testée.

## 4.4 Configuration Resolver

Le Configuration Resolver construit la configuration effective.

Entrées :
- Identifiant de l'exercice.
- Profil choisi.
- Paramètres modifiés par le coach.
- Version du schéma.

Traitement :
1. Récupération du schéma.
2. Récupération du profil.
3. Chargement des valeurs du profil.
4. Application des modifications autorisées.
5. Validation des types.
6. Validation des limites.
7. Validation des contraintes croisées.
8. Production d'une configuration résolue.

Sortie :
Une configuration complète, validée et prête à être enregistrée.

Le resolver doit être déterministe : les mêmes entrées et la même version doivent produire la même configuration.

## 4.5 Session Configuration Snapshot

Chaque exercice sélectionné dans une séance possède son propre snapshot.

Ce snapshot doit conserver :
- L'identifiant de l'exercice.
- Le profil choisi.
- Les paramètres résolus.
- La version du schéma.
- La version de l'exercice.
- La date de résolution.
- Une empreinte de configuration.

Une modification ultérieure des valeurs par défaut ne doit jamais modifier une ancienne séance.

## 4.6 Exercise Runtime

Le runtime reçoit la configuration résolue.

Il ne doit plus dépendre directement des constantes de difficulté hardcodées.

Il doit gérer :
- Le démarrage.
- Les stimuli.
- Les interactions.
- Les animations.
- Le chronométrage.
- La progression.
- Les réponses.
- La fin de l'exercice.

Chaque exercice conserve son moteur spécifique.

Le système commun fournit uniquement les contrats et les mécanismes transversaux.

## 4.7 Scoring & Results

Le scoring reste spécifique à chaque exercice.

Le système doit conserver :
- Les mesures brutes.
- Les réponses.
- Les erreurs.
- Les temps.
- Les compteurs.
- La version du scoring.
- La configuration effectivement utilisée.

Aucune normalisation générale ne doit être introduite dans cette première version.

---

# 5. Modèle de données

## 5.1 Principe

Ne pas créer de nouvelles tables au démarrage.

Réutiliser les structures PostgreSQL existantes après vérification des modèles SQLAlchemy et des migrations.

Tables concernées :

- cognitive_tests
- session_exercises
- test_attempts
- test_results

## 5.2 cognitive_tests.configuration

Responsabilité : conserver les définitions de référence **publiées** (miroir du code, pas source de vérité éditable).

Structure conceptuelle :

    {
      "schema_version": 1,
      "exercise_version": "1.0.0",
      "profiles": {
        "easy": {},
        "medium": {},
        "hard": {}
      },
      "parameters": {},
      "constraints": {}
    }

Les profils et paramètres doivent être validés côté backend.

Le schéma publié au frontend ne doit pas exposer les mécanismes internes du scoring ou les secrets.

## 5.3 session_exercises.configuration

Responsabilité : snapshot de la configuration choisie par le coach.

Structure conceptuelle :

    {
      "schema_version": 1,
      "exercise_version": "1.0.0",
      "difficulty": "medium",
      "parameters": {},
      "configuration_hash": "...",
      "resolved_at": "..."
    }

Cette configuration est figée lorsque la séance quitte l'état draft.

Le hash est calculé côté serveur à partir d'une représentation canonique de la configuration.

## 5.4 test_attempts

L'audit actuel indique que cette table ne possède pas de snapshot de configuration.

La première option consiste à conserver le contexte d'exécution dans test_results.result_data.

Une colonne JSONB supplémentaire dans test_attempts ne sera envisagée que si les besoins de requête, d'indexation ou de cycle de vie le justifient.

**Décision Phase 0 :** rester sur `result_data` ; pas de migration `test_attempts` au démarrage.

## 5.5 test_results.result_data

Contient :
- Les métriques brutes.
- La configuration effective.
- La seed.
- La version du générateur.
- La version du scoring.
- Les informations d'intégrité.
- Les éventuelles adaptations.

Structure conceptuelle :

    {
      "metrics": {},
      "execution": {
        "schema_version": 1,
        "exercise_version": "1.0.0",
        "scoring_version": "1.0.0",
        "configuration": {},
        "randomization": {
          "algorithm": "seeded-generator",
          "algorithm_version": 1,
          "seed": "..."
        }
      }
    }

Ne jamais considérer cet exemple comme un schéma directement déployable sans validation des modèles actuels.

---

# 6. Versionnement

Trois versions distinctes doivent être gérées.

| Version | Responsabilité |
|---|---|
| schema_version | Structure des paramètres |
| exercise_version | Mécanique de l'exercice |
| scoring_version | Calcul des résultats |

La version du générateur aléatoire est également conservée séparément.

Une modification visuelle sans impact sur la mécanique ne doit pas nécessairement changer la version de l'exercice.

En revanche, une modification des stimuli, de la génération ou des règles de réponse doit être évaluée et versionnée.

Les anciennes tentatives doivent rester lisibles après évolution du code.

Une migration de configuration ne doit jamais réécrire silencieusement les snapshots historiques.

---

# 7. Controlled Randomization

## 7.1 Objectif

Les mêmes paramètres, la même seed et les mêmes versions du générateur doivent permettre de reproduire les stimuli.

## 7.2 Génération

La seed est générée côté serveur.

Elle ne doit pas être fournie librement par le navigateur.

Le backend transmet les informations nécessaires au moteur concerné, selon son mode d'exécution.

## 7.3 Exercices concernés

| Exercice | Situation actuelle | Évolution |
|---|---|---|
| Visual Tracking | Math.random | Introduire RNG seedé |
| Visual Memory | Math.random | Introduire RNG seedé |
| Reaction Time | Math.random | Introduire RNG seedé |
| Peripheral Vision | Math.random | Introduire RNG seedé |
| Football Visual Scanning | Pack fixe | Versionner le contenu et les index |
| Sequential Visual Search | Seed session | Conserver et versionner le générateur |
| Digit Memory | Seed serveur + HMAC | Préserver le mécanisme existant |
| Dual Target Tracking | Seed serveur | Préserver la génération serveur et documenter le mouvement client |

## 7.4 Reproductibilité

Une seed seule ne garantit pas la reproductibilité.

Conserver également :
- Version du générateur.
- Version de l'exercice.
- Version du dataset si applicable.
- Paramètres de génération.
- Identifiants des stimuli.
- Snapshot des stimuli lorsque nécessaire.

Pour les exercices reposant sur un contenu externe, conserver une référence stable ou une copie versionnée autorisée du contenu utilisé.

## 7.5 Sécurité

Ne jamais exposer un secret HMAC au frontend.

La seed n'est pas un mécanisme d'authentification.

Les mécanismes de challenges HMAC existants restent contrôlés côté serveur.

---

# 8. Contrats API

Les routes exactes devront respecter les conventions actuelles du projet.

## 8.1 Catalogue et schéma

Prévoir un endpoint permettant au coach autorisé de récupérer les exercices et leurs paramètres configurables.

Informations retournées :
- Slug.
- Nom.
- Profils disponibles.
- Schéma publié.
- Paramètres modifiables.
- Limites.
- Valeurs par défaut.

Ne pas exposer de secrets ni de règles internes sensibles.

## 8.2 Prévisualisation de configuration

Un endpoint de résolution et validation peut être prévu.

Entrée :

    {
      "exercise_id": "...",
      "difficulty": "medium",
      "parameters": {}
    }

Sortie :
- Configuration résolue.
- Paramètres acceptés.
- Erreurs de validation éventuelles.
- Hash de configuration.

La prévisualisation ne doit pas créer de tentative ni démarrer un exercice.

## 8.3 Création de séance

Faire évoluer les contrats actuels de création et remplacement des exercices.

Au lieu de transmettre uniquement une liste d'identifiants, transmettre une configuration par exercice.

Exemple conceptuel :

    {
      "exercises": [
        {
          "cognitive_test_id": "...",
          "difficulty": "medium",
          "parameters": {}
        },
        {
          "cognitive_test_id": "...",
          "difficulty": "hard",
          "parameters": {}
        }
      ]
    }

**Compatibilité Phase 2 :** accepter temporairement `exercise_ids: UUID[]` (équivalent medium + defaults actuels) **et** le nouveau payload `exercises[...]` pour ne pas casser l’UI coach avant Phase 6.

Le backend :
1. Vérifie les permissions.
2. Vérifie les exercices.
3. Résout les configurations.
4. Valide chaque configuration.
5. Enregistre les snapshots.
6. Conserve l'ordre.

La résolution d'un exercice ne doit jamais dépendre de la configuration d'un autre.

## 8.4 Progression joueur

Le joueur reçoit la configuration nécessaire à l'exécution, sans recevoir les secrets du serveur.

Les paramètres doivent être ceux du snapshot de la séance, jamais ceux des valeurs par défaut actuelles du catalogue.

## 8.5 Challenges serveur

Pour digit-memory et dual-target-tracking :

- Le serveur charge le snapshot.
- Le serveur applique la configuration.
- Le serveur génère ou valide le challenge.
- Le client ne peut pas imposer une configuration différente.

## 8.6 Soumission observation

Pour les six exercices client-observed :

- Le client transmet les observations et métriques.
- Le backend vérifie la configuration de référence.
- Le backend valide le schéma de métriques par exercice.
- Le backend vérifie l'appartenance et le contexte de la tentative.
- Le backend refuse les paramètres incompatibles.

Un hash de configuration permet de vérifier la cohérence d'une configuration, mais ne prouve pas l'authenticité des événements générés dans le navigateur.

---

# 9. Frontend

## 9.1 Interface coach

Pour chaque exercice sélectionné :

1. Présentation de l'exercice.
2. Sélecteur easy / medium / hard.
3. Affichage des paramètres configurables.
4. Modification des valeurs.
5. Affichage des limites.
6. Validation.
7. Résumé de la configuration choisie.

Les paramètres doivent être affichés dynamiquement à partir du schéma publié.

Éviter de créer un formulaire générique qui ne comprend pas les spécificités des types de paramètres.

Prévoir des composants UI adaptés :
- Number input.
- Slider.
- Toggle.
- Select.
- Duration input.

## 9.2 Runtime

Les moteurs existants doivent recevoir une configuration explicite.

Éviter :
- Les constantes hardcodées concurrentes.
- Les valeurs par défaut dupliquées entre frontend et backend.
- Les fallbacks silencieux.
- Les paramètres non validés.

Le moteur doit échouer de manière contrôlée si une configuration incompatible est reçue.

## 9.3 Compatibilité

Les anciennes séances et tentatives sans snapshot doivent rester consultables.

Une stratégie de compatibilité doit être documentée.

Ne jamais interpréter automatiquement une ancienne tentative comme si elle avait utilisé le nouveau profil Medium sans preuve.

---

# 10. Difficulté adaptative

## 10.1 Principe

Le système doit être prêt à supporter une difficulté adaptative facultative.

La première version privilégie un mode fixe.

## 10.2 Contrat conceptuel

Une politique adaptative doit définir :

- Conditions de déclenchement.
- Indicateurs utilisés.
- Paramètres autorisés à évoluer.
- Limites d'adaptation.
- Fréquence des modifications.
- Règle de retour à une difficulté précédente.

## 10.3 Historique

Chaque adaptation doit conserver :
- Configuration initiale.
- Configuration avant changement.
- Configuration après changement.
- Moment du changement.
- Motif.
- Version de la politique.

## 10.4 Digit Memory

Conserver le protocole existant :
- Progression par niveau.
- Arrêt au premier échec.

Ne pas confondre cette progression interne avec une nouvelle adaptation automatique des profils.

---

# 11. Scoring et résultats bruts

## 11.1 Règle générale

Les métriques brutes restent la source de référence.

Le coach ne peut pas modifier les coefficients de scoring.

## 11.2 Validation par exercice

Les métriques observation doivent évoluer vers des schémas stricts par slug.

Rejeter :
- Les clés inconnues.
- Les types incorrects.
- Les valeurs hors limites.
- Les métriques incompatibles avec le contexte.
- Les configurations qui ne correspondent pas au snapshot.

## 11.3 Historique

Chaque résultat doit permettre de retrouver :
- L'exercice.
- Sa version.
- Le profil.
- Les paramètres.
- La seed.
- Le générateur.
- La version du scoring.
- Les métriques brutes.

Le système ne doit pas recalculer les anciennes tentatives avec les nouvelles règles par défaut.

---

# 12. Sécurité et intégrité

Risques à traiter :

| Risque | Mesure |
|---|---|
| Paramètres hors limites | Validation Pydantic stricte |
| Paramètres inconnus | Rejet des clés non autorisées |
| Modification après lancement | Verrouillage des snapshots |
| Configuration différente côté client | Vérification du hash et du contexte |
| Faux résultats observation | Validation stricte par slug |
| Secret exposé | Secrets conservés côté serveur |
| Dérive frontend/backend | Contrats et tests de cohérence |
| Historique modifié | Snapshots immuables |

Le durcissement des exercices client-observed doit être progressif.

Une vérification de configuration n'est pas une preuve cryptographique que le joueur a réellement effectué l'exercice.

---

# 13. Plan d'implémentation

## Phase 0 — Architecture et préparation

Objectif :
Valider les modèles, contrats et dépendances.

Livrables :
- Architecture validée.
- Cartographie des fichiers.
- Contrats techniques.
- Plan des migrations éventuelles (**aucune** migration Alembic au démarrage).

Aucune modification de code applicatif pendant la phase de conception.

**Statut Phase 0 :** terminée (ce document).

## Phase 1 — Configuration Core

Objectif :
Construire les fondations backend.

Travaux :
- Exercise Registry enrichi.
- Schémas Pydantic par exercice.
- Paramètres et limites.
- Profils easy/medium/hard.
- Configuration Resolver.
- Tests unitaires.

Critères :
- Chaque exercice possède un schéma valide.
- Les paramètres inconnus sont rejetés.
- Les limites sont respectées.
- Les profils sont déterministes.

## Phase 2 — Session Snapshot

Objectif :
Activer la configuration par exercice dans les séances.

Travaux :
- Étendre les schémas API.
- Étendre le service de création.
- Résoudre les configurations.
- Enregistrer session_exercises.configuration.
- Exposer les snapshots dans la progression.
- Verrouiller les configurations au démarrage.

Critères :
- Deux exercices d'une même séance peuvent avoir des profils différents.
- Les snapshots restent indépendants.
- Les séances historiques restent lisibles.

## Phase 3 — Runtime Injection

Objectif :
Remplacer les constantes hardcodées par la configuration résolue.

Commencer exclusivement par Visual Tracking.

Travaux :
- Injection de la configuration.
- Adaptation des paramètres.
- Suppression des duplications de valeurs.
- Préservation du comportement Medium.
- Tests de régression.

Critères :
- Les trois profils fonctionnent.
- Les paramètres personnalisés sont appliqués.
- Les anciennes fonctionnalités continuent de fonctionner.
- Aucun changement involontaire du scoring.

## Phase 4 — Controlled Randomization

Objectif :
Introduire une génération reproductible.

Ordre proposé :
1. Visual Tracking.
2. Visual Memory.
3. Reaction Time.
4. Peripheral Vision.

Travaux :
- RNG seedé.
- Seed serveur.
- Version de générateur.
- Tests de reproductibilité.
- Conservation du contexte de génération.

Critères :
Même configuration, même seed et mêmes versions donnent les mêmes stimuli.

## Phase 5 — Attempt Snapshot

Objectif :
Garantir l'interprétabilité des tentatives.

Travaux :
- Snapshot d'exécution.
- Configuration effective.
- Seed.
- Version de générateur.
- Version de scoring.
- Compatibilité avec les anciens result_data.

Critères :
Une ancienne tentative reste interprétable même après évolution des profils.

## Phase 6 — Coach Configuration UI

Objectif :
Permettre la configuration depuis l'interface coach.

Travaux :
- Sélecteur de difficulté.
- Formulaire dynamique.
- Paramètres spécifiques.
- Validation.
- Résumé.
- Sauvegarde dans la séance.

Critères :
Le coach peut configurer chaque exercice indépendamment.

## Phase 7 — Extension aux autres exercices

Ordre indicatif :
1. Visual Memory.
2. Reaction Time.
3. Peripheral Vision.
4. Sequential Visual Search.
5. Digit Memory.
6. Dual Target Tracking.
7. Football Visual Scanning après classification du contenu.

Critères :
Chaque moteur consomme sa configuration sans dépendre d'une autre implémentation.

## Phase 8 — Intégrité et durcissement

Travaux :
- Schémas stricts des métriques.
- Cohérence configuration/tentative.
- Contrôles de soumission.
- Évaluation de la validation serveur des exercices observation.

Critères :
Aucun exercice n'accepte de données arbitraires sans validation.

---

# 14. Stratégie de tests

## Backend

- Validation des profils.
- Validation des paramètres.
- Contraintes croisées.
- Résolution déterministe.
- Snapshot de séance.
- Verrouillage après démarrage.
- Validation des métriques par slug.
- Génération des seeds.
- Compatibilité historique.

## Frontend

- Affichage des paramètres.
- Changement de profil.
- Modification des paramètres.
- Gestion des valeurs invalides.
- Injection dans les moteurs.
- Régression des exercices existants.

## Randomization

- Même seed = mêmes stimuli.
- Seeds différentes = génération différente, lorsque le générateur le permet.
- Version différente = comportement explicitement versionné.
- Reproductibilité des données externes versionnées.

## E2E

Parcours cible :

Coach login
→ Création de séance
→ Sélection de plusieurs exercices
→ Choix d'un niveau indépendant pour chacun
→ Personnalisation
→ Lancement
→ Join joueur
→ Exécution
→ Soumission
→ Résultats
→ Vérification des snapshots.

---

# 15. Gestion des risques

| ID | Risque | Priorité | Mesure |
|---|---|---|---|
| R1 | Falsification observation | Haute | Validation progressive |
| R2 | Configuration non utilisée | Haute | Runtime injection obligatoire |
| R3 | RNG non reproductible | Haute | Seed serveur et versions |
| R4 | Duplication FE/BE | Moyenne | Contrats communs et tests |
| R5 | Scoring incohérent | Moyenne | Scoring versionné |
| R6 | Historique non interprétable | Haute | Snapshot immuable |
| R7 | Régression des exercices | Haute | Medium baseline + tests |
| R8 | Configuration invalide | Haute | Validation stricte |
| R9 | Complexité excessive | Moyenne | Modular Monolith, pas de microservices |

---

# 16. Hors périmètre de la première version

Ne pas développer maintenant :

- Création libre de profils par le coach.
- Éditeur avancé de protocoles cognitifs.
- Adaptation automatique généralisée.
- Normalisation statistique des scores.
- Classement inter-joueurs.
- Nouveaux exercices.
- Refonte complète du scoring.
- Migration vers des microservices.

Ces fonctionnalités pourront être étudiées après stabilisation du système de configuration.

---

# 17. Critères globaux de réussite

Exercise Configuration V2 sera considéré comme opérationnel lorsque :

1. Les huit exercices auront un schéma de configuration validé.
2. Les trois profils seront disponibles pour chaque exercice, lorsque leur mécanique le permet.
3. Le coach pourra personnaliser les paramètres exposés.
4. Chaque exercice sera configuré indépendamment.
5. Les snapshots de séance seront immuables après lancement.
6. Les moteurs utiliseront les configurations résolues.
7. Les générations aléatoires seront reproductibles lorsque cela est applicable.
8. Les résultats bruts conserveront leur contexte d'exécution.
9. Les anciennes tentatives resteront interprétables.
10. Les tests de régression seront verts.
11. Les parcours E2E seront validés sur V2 TEST.
12. Aucun changement ne sera effectué sur V1.

---

# 18. Règles de gouvernance du développement

Chaque sprint doit :
- Avoir un périmètre précis.
- Commencer par une inspection des fichiers concernés.
- Préserver les comportements non ciblés.
- Inclure des tests.
- Produire un rapport.
- Documenter les risques.
- S'arrêter en attente de validation.

Toute migration doit être explicitement justifiée et ciblée sur la base V2 TEST.

Aucun reset de base, migration destructive ou déploiement production ne doit être effectué sans validation explicite.

---

# 19. Addendum Phase 0 — Cartographie fichiers Phase 1

Phase 1 = **Configuration Core backend uniquement**. Pas d’UI coach, pas d’injection runtime, pas de modification de `CreateSessionRequest`.

## 19.1 Module à créer (cible)

| Chemin cible | Responsabilité |
|---|---|
| `backend/app/modules/exercise_configuration/` | Domaine configuration (nouveau) |
| `.../domain/` ou `.../application/registry.py` | Exercise Registry enrichi (slug, versions, capacités) |
| `.../application/schemas/` | Schémas Pydantic publics par slug |
| `.../application/profiles/` | Presets easy / medium / hard par exercice |
| `.../application/resolver.py` | Configuration Resolver déterministe + hash canonique |
| `.../application/public_schema.py` | Projection « schéma publié » (sans secrets scoring) |
| `backend/tests/modules/exercise_configuration/` | Tests unitaires Phase 1 |

## 19.2 Fichiers existants à lire / brancher (sans les modifier en Phase 1 sauf seed optionnel)

| Fichier | Rôle |
|---|---|
| [`backend/app/shared/infrastructure/database/seeds.py`](../../backend/app/shared/infrastructure/database/seeds.py) | Catalogue des 8 slugs |
| [`backend/app/modules/cognitive_tests/infrastructure/models.py`](../../backend/app/modules/cognitive_tests/infrastructure/models.py) | JSONB `configuration` |
| [`backend/app/modules/test_sessions/application/schemas.py`](../../backend/app/modules/test_sessions/application/schemas.py) | `CreateSessionRequest` — **ne pas modifier en Phase 1** |
| [`backend/app/modules/test_sessions/application/session_service.py`](../../backend/app/modules/test_sessions/application/session_service.py) | Verrouillage draft — référence pour Phase 2 |
| [`backend/app/modules/results/infrastructure/models.py`](../../backend/app/modules/results/infrastructure/models.py) | `result_data` — référence pour Phase 5 |
| [`frontend/lib/tests/registry.ts`](../../frontend/lib/tests/registry.ts) | Catalogue FE (alignement slugs) |
| [`frontend/lib/tests/visual-tracking/config.ts`](../../frontend/lib/tests/visual-tracking/config.ts) | Baseline Medium Visual Tracking |
| `frontend/lib/tests/*/config.ts` | Baselines Medium des autres exercices |
| [`frontend/lib/tests/scoring.ts`](../../frontend/lib/tests/scoring.ts) | Coefficients scoring (non exposés coach) |
| [`backend/app/modules/cognitive_engines/digit_memory.py`](../../backend/app/modules/cognitive_engines/digit_memory.py) | Challenge HMAC à préserver |
| [`backend/app/modules/cognitive_engines/dual_target.py`](../../backend/app/modules/cognitive_engines/dual_target.py) | Challenge seed serveur à préserver |
| [`docs/project-status/EXERCISE_CONFIGURATION_AUDIT.md`](./EXERCISE_CONFIGURATION_AUDIT.md) | Inventaire paramètres / risques |

## 19.3 Critères Phase 1 (rappel)

- Huit schémas valides (même si runtime injection = Phase 3+).
- Rejet des clés inconnues et respect des bornes.
- Résolution déterministe ; Medium = constantes actuelles documentées.
- Aucune migration Alembic.
- Aucun changement de comportement des exercices en production.

## 19.4 Flux cible (référence)

```text
Coach UI → CreateOrReplace Session → Configuration Resolver
  → session_exercises.configuration → Player progress API
  → Exercise Runtime → Complete → test_results.result_data.execution
```

---

**Statut final Phase 0 : architecture technique validée et persistée ; aucune implémentation applicative commencée. Attente GO Phase 1.**
