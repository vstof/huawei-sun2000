# Huawei SUN2000 pour Gladys Assistant

Intégration externe qui supervise un onduleur solaire **Huawei SUN2000**
directement depuis votre réseau local, sans cloud.

## Ce que l'intégration fait

- Lit la **production** : puissance AC, puissance d'entrée DC, crête du jour,
  énergie du jour, énergie totale.
- Lit les **lignes PV** (1 à 4) : tension et courant de chaque ligne.
- Lit le **réseau** : tensions (A-B / B-C / C-A), courants de phase, puissance
  réactive, facteur de puissance, fréquence.
- Lit l'état de l'onduleur : état (veille, démarrage, connecté, arrêté...),
  présence d'un **code d'anomalie**, température interne, rendement.
- Si un **compteur Smart Power Sensor (DTSU666)** est installé : puissance
  échangée avec le réseau (soutirée > 0, injectée < 0), énergies soutirée et
  injectée cumulées.
- **Commande marche / arrêt** de l'onduleur via un interrupteur, avec retour
  d'état dérivé du registre d'état.
- Actualise les valeurs toutes les minutes (intervalle configurable de 60 s à 1 h).

L'intégration est en **lecture seule à une exception près** : l'interrupteur
« Marche / Arrêt de l'onduleur ». Aucun autre réglage (codes réseau, bridage de
puissance, horaires...) n'est modifiable depuis Gladys — c'est volontaire, ces
registres sont du ressort de l'installateur.

### ⚠️ L'arrêt à distance peut être irréversible

L'écriture de la commande d'arrêt (registre 40201) est la même que celle de
l'intégration Home Assistant — mais soyez averti : sur **certains firmwares**
(constaté sur SUN2000-30KTL-M3, discussion wlcrs/huawei_solar #576), l'arrêt à
distance fonctionne mais la **remise en route à distance échoue ensuite**, même
depuis FusionSolar. La seule méthode fiable pour redémarrer est alors
l'application mobile **SUN2000**, connectée au **Wi-Fi direct de l'onduleur**.

En pratique : n'utilisez l'arrêt à distance que si vous savez redémarrer
l'onduleur physiquement à proximité (accès au Wi-Fi direct, compte
installateur). La commande de démarrage, elle, est sans effet sur un onduleur
déjà en service.

## Prérequis

1. **Activer le Modbus TCP** dans l'application FusionSolar (compte installateur
   ou propriétaire) : *Configuration de communication* → *Dongle / Onduleur* →
   activer le protocole **TCP/IP**, port **502**, adresse esclave **0**.
   Selon les versions d'application, ce réglage se trouve dans *Système →
   Paramètres de communication → Configuration réseau*.
2. **Raccorder le dongle à votre Wi-Fi** (le même réseau que Gladys) : dans
   FusionSolar, *Configuration de communication* → *Wi-Fi*, sélectionner votre
   réseau. Le dongle doit avoir une adresse IP fixe ou un bail DHCP stable.
3. **Connaître l'adresse IP** de l'onduleur (voir plus bas).

> Modèles concernés : SUN2000 avec dongle Smart (SDongleA-05) ou SmartLogger.
> Sur les modèles récents (M1, MG2, MAP0...), le port 502 est disponible dès
> que le protocole TCP/IP est activé. Certains firmwares de dongle répondent
> sur l'adresse esclave **1** au lieu de **0** : le champ existe dans la
> configuration pour ça.

### Cas particulier : le Wi-Fi intégré de l'onduleur (sans dongle)

Certains onduleurs plus anciens servent le Modbus TCP **directement**, par leur
module Wi-Fi intégré, sur le **port 6607** (port 502 sur des firmwares plus
anciens) — c'est d'ailleurs ce que l'application FusionSolar utilise. Trois
points dans ce cas :

1. L'accès doit être ouvert : dans FusionSolar (compte **installateur**,
   « Commissionnement de l'appareil »), *Réglages → Paramètres de connexion
   du routeur* → activer **« Local O&M » / « Maintenance locale »** (ce
   réglage est parfois capricieux : réessayez plusieurs fois).
2. Essayez l'**adresse esclave 0 puis 1** dans la configuration : selon le
   firmware, l'un ou l'autre répond.
3. L'onduleur n'accepte **qu'une seule connexion Modbus à la fois** :
   l'intégration garde une connexion persistante (comme l'intégration Home
   Assistant), mais débranchez tout autre outil qui lirait l'onduleur.

### Trouver l'adresse IP de l'onduleur

- Dans l'application **FusionSolar** : *Maintenance* → *Informations
  d'appareil* / *Journal de communication*, l'IP du dongle y figure.
- Dans l'interface de votre box/routeur : onglet appareils DHCP (cherchez un
  appareil « Huawei », « SUN2000 » ou sans nom connu).
- Par un scan du réseau : `nmap -sn 192.168.1.0/24`, puis `nmap -p 502` sur les
  suspects — l'onduleur est celui qui a le port 502 ouvert.

## Installation

L'intégration est un **conteneur Docker** installé par Gladys lui-même.

### Option 1 — Installer depuis GitHub (recommandée pour distribuer)

Gladys **lit le manifeste dans le dépôt**, puis télécharge l'image annoncée
par `docker_image` — construite et publiée automatiquement sur **ghcr.io** (le
registre de GitHub, pas Docker Hub) par le workflow `release.yml`, en
multi-architecture (amd64 + arm64 pour les Raspberry Pi).

Prérequis (une fois) : le workflow a tourné sur GitHub, et le package image
est passé en **public** (GitHub → votre profil → Packages → le package →
Package settings → **Change visibility → Public** — privé par défaut).

1. Allez dans **Intégrations** → bouton **« Installer une intégration »**.
2. Dépliez **Mode développeur** et choisissez l'onglet **GitHub**.
3. Collez l'URL du dépôt, puis cliquez sur **Installer** : Gladys télécharge
   l'image depuis ghcr.io.
4. Passez à l'étape « Configurer » plus bas.

### Option 2 — Construire l'image sur la machine Gladys (mode développeur, pas de registre)

Avec Node sur la machine :

```bash
git clone <ce-dépôt> huawei-sun2000 && cd huawei-sun2000
npm run build:image     # = docker build, avec le manifeste gravé dans l'image
```

Sans Node (Raspberry Pi par exemple), avec `jq` (`sudo apt install jq`) :

```bash
git clone <ce-dépôt> huawei-sun2000 && cd huawei-sun2000
docker build --label "io.gladysassistant.manifest=$(jq -c . gladys-assistant-integration.json)" \
  -t ghcr.io/vstof/gladys-huawei-sun2000:1.13.0 .
```

> Le script `build:image` ajoute l'étiquette `io.gladysassistant.manifest` :
> c'est là que Gladys lit le manifeste pour une installation par nom d'image.
> Sans elle, l'installation échoue avec `MANIFEST_NOT_FOUND`.

### 2bis. Installer l'image construite dans Gladys

1. Allez dans **Intégrations** → bouton **« Installer une intégration »** (GitHub).
2. Dépliez le lien **Mode développeur**.
3. Collez le nom d'image : `ghcr.io/vstof/gladys-huawei-sun2000:1.13.0`
   (le manifeste est lu automatiquement dans les étiquettes de l'image).
4. Cliquez sur **Installer**.

> Gladys doit avoir accès au socket Docker (`/var/run/docker.sock`), c'est le cas
> avec le `docker-compose.yml` officiel.

### Configurer

1. Saisissez l'**adresse IP** de l'onduleur. Port **502**, esclave **0** :
   les valeurs standard, à ne changer que sur instruction de votre installateur.
2. Cliquez sur **« Tester la connexion »** : le modèle, le numéro de série et
   la puissance nominale s'affichent si tout est correct.
3. Allez dans **Découverte**, créez l'appareil **« Onduleur Huawei SUN2000 »**,
   puis placez-le dans une pièce.

Les fonctionnalités absentes de votre installation (lignes 3-4 sur un modèle
deux entrées, compteur réseau sans Smart Power Sensor, tensions B-C et C-A sur
un modèle monophasé) restent silencieuses : aucune valeur n'est fabriquée.

## Le tableau de bord énergie

Les fonctionnalités « Production du jour » et « Production totale » utilisent
la catégorie *capteur de production d'énergie* de Gladys : elles alimentent le
tableau de bord **Énergie → Production**. Les fonctionnalités du compteur
(énergie soutirée / injectée) utilisent la catégorie *capteur de réseau* :
elles alimentent le suivi **réseau** du même tableau de bord.

## Widgets du tableau de bord

L'intégration fournit **trois widgets** à poser sur un tableau de bord
Gladys : *Tableau de bord → Éditer → Ajouter un widget → Huawei SUN2000*.
Gladys ne permet pas d'onglets *dans* un widget ni plus d'un graphique
principal par widget : c'est pourquoi la production tient dans un seul
widget dont les boutons changent la vue affichée.

### « Huawei SUN2000 » — aperçu en temps réel

- **Production actuelle** : tuile vivante reliée à la mesure « Puissance
  produite (AC) » — elle s'anime à chaque rafraîchissement du poll.
- **Ligne 1 / 2 aujourd'hui** : une tuile avec la production du jour de
  chaque ligne PV (ligne 1 / ligne 2), estimée à partir de la puissance
  mesurée (U x I), en remplacement de l'ancienne jauge de puissance nominale.
  Une ligne non relevée affiche « — ».
- **Aujourd'hui** (production du jour) et **Production totale** (index de
  vie de l'onduleur) : tuiles vivantes, animées avec les relevés.
- **Rendement** et **Tension réseau** (présents seulement quand les
  registres les portent — le rendement tombe à 0 la nuit) ;
- **Graphique en barres des 7 derniers jours**.
- **Statut** : état de l'onduleur (Connecté, Veille, Arrêté...) et échange
  réseau (Soutirage X kW / Injection X kW / Équilibré) si un Smart Power
  Sensor est installé.

> Pas de bouton démarrer/arrêté ici : un bouton ne peut pas afficher
> l'état actuel de l'onduleur, ce qui rendait le contrôle déroutant. L'état
> est visible dans la ligne de statut, et la commande marche/arrêt reste
> sur la page de l'appareil (et dans les scénarios) où son état est affiché.

### « Huawei SUN2000 — Production » — un widget, trois vues

Le bouton **Vue : Jour / Mois / Année** passe à la vue suivante à chaque appui
(Jour → Mois → Année → Jour) : pas de formulaire, pas de bouton Envoyer.
Chaque période est tracée à la granularité plus fine :

- **Jour** : la production du jour sélectionné **heure par heure**
  (24 barres) ;
- **Mois** : la production du mois sélectionné **jour par jour** (une barre
  par jour enregistré) ;
- **Année** : la production de l'année sélectionnée **mois par mois** (une
  barre par mois enregistré).

Un seul grand titre affiche la période affichée **avec son total** (par
exemple « mars 2026 · 145,2 kWh »). Il remplace la petite tuile de valeur et
le titre du graphique : la carte garde toute sa place pour le graphique.
Les jours et mois jamais relevés par l'intégration sont absents des barres —
aucune valeur n'est inventée.

**Précédent** et **Suivant** sont côte à côte (Suivant à droite de Précédent) :
chacun recule ou avance d'une période, quelle que soit la position courante.
Chaque changement de vue revient à la période courante de cette vue. La
navigation s'arrête à la première période enregistrée (message explicite
au-delà) et ne peut pas dépasser la période courante ; après un redémarrage
du module, la vue revient à la période courante.

### « Huawei SUN2000 — Lignes PV » — production par rangée

Si votre installation a **plusieurs rangées de panneaux** (strings), ce
widget montre :

- une **tuile vivante par rangée** (puissance instantanée mesurée,
  `Ligne N puissance` — U × I relevés dans les registres 32016+) ;
- deux vues commutées par boutons-onglets : **Heure par heure** (le détail
  horaire du jour sélectionné, une série par rangée, 24 barres — défaut) et
  **7 jours** (l'énergie estimée de chaque rangée). **Précédent** et
  **Suivant** sont côte à côte et reculent / avancent d'un jour (d'une
  semaine en vue 7 jours).

Les graphiques sont tracés à partir de l'historique enregistré : ils restent
visibles la nuit et juste après un redémarrage — seules les tuiles de
puissance instantanée disparaissent lorsqu'aucune rangée ne produit.

⚠️ **C'est une estimation** : l'onduleur ne compte pas l'énergie par
rangée. Le module **intègre la puissance mesurée** entre deux relevés
(× durée écoulée) ; les périodes hors ligne ne sont pas comptées — un
estimé n'invente pas ce qui n'a pas été observé. La puissance DC totale,
elle, reste une mesure directe de l'onduleur.

### Pourquoi certaines mesures sont vides (tensions notamment)

Les valeurs nulles ne sont **jamais publiées** : mieux vaut une mesure
absente qu'un 0 V fabriqué. Cas rencontrés :

- **La nuit ou en veille** : sans irradiation, les lignes lisent 0 V —
  les tensions/courants/puissances des rangées sont vides. Normal ;
- **Modèle monophasé** : les tensions B-C et C-A n'existent pas
  physiquement — ces deux mesures resteront toujours vides. Normal ;
- **Bloc des lignes refusé par le firmware** : sur certains firmwares (notamment
  Wi-Fi intégré), le bloc 32016+8 n'est pas servi — toutes les mesures de
  rangée sont alors vides **même en pleine journée**. Vérifiable dans les
  logs d'intégration : `Block 32016+8 not available` ;
- **Pas de Smart Power Sensor** : les mesures de compteur restent vides.

Si les tensions de rangée sont vides **en pleine journée** pendant plusieurs
jours, c'est le troisième cas : envoyez-moi un extrait des logs.

### Ce que la navigation peut afficher (et depuis quand)

L'historique est celui que **cette intégration a observé** — l'onduleur ne
stocke rien de consultable en Modbus :

- le **détail horaire** est reconstruit à partir du delta du registre
  journalier à chaque relevé (toutes les minutes) : il commence à
  l'installation de cette version et est conservé **40 jours** ;
- l'énergie produite **avant le premier relevé d'un jour** (matin, ou
  redémarrage en cours de journée) n'est pas répartie par heure : ces heures
  restent vides — le total du jour, lui, est complet ;
- les **totaux par jour** sont conservés **~13 mois** (navigation du mois
  jusqu'à l'année précédente), les cumuls mensuels **25 mois** ;
- les jours où rien n'a été lu (module arrêté, onduleur injoignable)
  n'apparaissent pas — aucune valeur n'est inventée.

### Comment les statistiques sont calculées

L'onduleur ne fournit que l'énergie **du jour** (registre 32114, remis à
zéro chaque nuit) et l'énergie **totale** depuis sa mise en service. Le mois
et l'année sont donc **cumulés par l'intégration**, jour après jour, dans un
petit fichier JSON sous `/data` — le seul emplacement persistant du
conteneur. Le modèle est volontairement honnête :

- à la première lecture d'un nouveau jour, la journée précédente est
  **closée** avec sa dernière valeur connue et ajoutée aux cumuls du mois et
  de l'année ;
- dans une même journée, une lecture plus basse que la précédente est
  ignorée (le registre du jour ne peut que monter) ;
- le fichier est écrit atomiquement et survit aux redémarrages ; un fichier
  corrompu repart à zéro sans faire tomber le module (un fichier de
  l'ancienne version est migré, son historique conservé).

Les widgets ne lisent jamais le Modbus directement : ils affichent le
dernier relevé du poll et les cumuls de `/data`. Si aucun relevé n'a encore
eu lieu (démarrage, onduleur éteint), les tuiles vivantes et la jauge sont
absentes et le widget reste lisible.

### Noms des appareils et des mesures

Les noms du device et de ses 30 mesures sont stockés **une seule fois** par
Gladys : il n'existe pas de mécanisme de traduction par utilisateur pour
eux. Depuis la 1.10.0 ils sont en **anglais** par défaut (« Huawei SUN2000
inverter », « AC power », « Daily yield »...). Votre appareil existant garde
ses libellés actuels : pour obtenir les nouveaux, **supprimez l'appareil**
(dans Découverte) puis recréez-le — l'intégration le redécouvre avec les
noms anglais. Si vous préférez les noms en français, passez `LOCALE` à
`'fr'` dans `src/i18n.js` (avec une image reconstruite) **avant** de
recréer l'appareil.

En revanche, tout ce que Gladys traduit nativement — écran de configuration,
résultats d'actions, message de statut de connexion et **textes des
widgets** — est fourni en deux langues et suit la langue de votre compte.

## Dépannage

| Symptôme | Cause probable |
|---|---|
| « Tester la connexion » échoue en timeout | Protocole TCP/IP non activé dans FusionSolar, ou mauvaise IP. Wi-Fi intégré (sans dongle) : « Local O&M » pas activé, ou mauvaise adresse esclave (essayez 0 puis 1) |
| « Tester la connexion » échoue en connection refused | Le port 502 n'est pas ouvert : vérifiez l'activation du protocole |
| Connexion OK mais valeurs absentes | Mauvaise adresse esclave : essayez `1` dans la configuration |
| Le compteur réseau ne publie rien | Aucun Smart Power Sensor installé, ou son statut n'est pas « normal » |
| Les lignes 3-4 n'apparaissent jamais | Votre modèle n'a que 2 entrées PV : normal |
| La commande marche/arrêt échoue : « l'onduleur a refusé la commande » | La plupart des firmwares récents exigent des **droits installateur** pour ces écritures (exception Modbus « illegal data address ») : passez par FusionSolar avec le compte installateur, ou activez la configuration « autoriser les commandes à distance » côté installateur |
| « Tester la connexion » ne répond plus le soir | L'onduleur est en veille sans irradiation : les registres restent lisibles, vérifiez plutôt le Wi-Fi du dongle |
| Plusieurs intégrations se disputent le port 502 | Le dongle ne sert qu'**un seul maître Modbus** : ne lisez pas les registres depuis deux outils à la fois |
## Notes

- Le dongle est un petit serveur embarqué : un intervalle de rafraîchissement
  **inférieur à la minute n'apporte rien** et fatigue la communication. Le
  défaut (60 s) convient à la grande majorité des usages.
- La connexion Modbus est **persistante** : une seule connexion TCP ouverte à
  la première lecture, conservée entre les cycles (fermée après 30 s
  d'inactivité, rétablie automatiquement). Certains firmwares — notamment le
  Wi-Fi intégré des onduleurs anciens (port 6607) — n'acceptent qu'une seule
  connexion et ignorent les clients qui se reconnectent à chaque trame.
  Après chaque connexion, le client **attend 1 seconde** avant la première
  trame : les modules Huawei avalent souvent la requête envoyée juste après
  le handshake TCP.
- Les énergies Huawei sont des compteurs en kWh (gain 100) : la production du
  jour repart à zéro à minuit heure locale de l'onduleur.
- La puissance réseau du compteur suit la convention Gladys
  (*soutiré > 0, injecté < 0*) : la valeur brute Huawei, de signe inverse, est
  inversée par l'intégration.
- L'état de l'onduleur est une **énumération** (Veille, Démarrage, Connecté au
  réseau, Puissance limitée, Hors réseau, Arrêté, Diagnostic...) : c'est ce que
  publie le registre 32089, il n'y a pas de valeur plus fine localement.
- L'interrupteur marche/arrêt suit le même schéma que l'intégration Home
  Assistant (wlcrs/huawei_solar) : heartbeat registre 49999 (valeur 1), puis
  valeur 0 écrite dans 40200 (startup) ou 40201 (shutdown) — les définitions
  Huawei précisent que la valeur des deux commandes est 0. L'état affiché est
  dérivé du registre 32089 : codes « Arrêté » → OFF, codes « Démarrage /
  Connecté » → ON ; en veille sans irradiation, rien n'est publié (l'état
  affiché ne change pas).

## Publier la production sur MQTT (optionnel)

Activez **Publication MQTT** dans la configuration pour envoyer la production
sur votre broker local à chaque relevé. La charge JSON retenue sur le topic
configuré (par défaut `gladys/solar/huawei`) est :

```json
{
  "source": "huawei-sun2000",
  "power": 1234.5,
  "total": 12345.67,
  "daily": 4.2,
  "ts": "2026-12-14T12:00:00.000Z"
}
```

`power` est la puissance de production AC en W, `total` l'index de production
cumulé en kWh et `daily` la production du jour en kWh. L'intégration compteur P1
(v1.2+) peut s'abonner à ce topic pour calculer l'autoconsommation solaire, le
taux d'autoconsommation et un graphique d'énergie empilé, sans scénario Gladys
ni second client Modbus. Une panne du broker est journalisée et ignorée : elle
n'interrompt jamais la lecture Modbus.
