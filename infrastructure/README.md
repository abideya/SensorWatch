# CloudOps Manager – Architecture AWS

Application web conteneurisée (**Next.js** + **NestJS** + **PostgreSQL**) déployée dans la région `us-east-1`, sur deux zones de disponibilité (AZ). Les objectifs sont la sécurité, la scalabilité et la haute disponibilité (HA).

> Ce document décrit l'architecture du schéma `cloudops-infra-complete.drawio`. Les éléments marqués **(à confirmer)** sont des propositions que le schéma ne précise pas.
>
> Cette architecture n'utilise **pas AWS Lambda** : la logique applicative s'exécute dans des conteneurs Docker sur EC2.

## 1. Vue d'ensemble

```mermaid
flowchart LR
    U[Admin / DevOps / Viewer] -->|DNS| R53[Route 53]
    U -->|HTTPS| IGW[Internet Gateway]
    IGW --> ALB[Application Load Balancer]
    WAF[AWS WAF] -.filtre.-> ALB
    ACM[Certificate Manager] -.certificat TLS.-> ALB
    ALB --> ASG[EC2 Auto Scaling, 2 AZ<br/>Next.js :3000 / NestJS :3001]
    ASG -->|5432| RDS[(RDS PostgreSQL<br/>Primary)]
    RDS -->|réplication synchrone| STB[(Standby)]
    ASG --> VPCE[Endpoint S3] --> S3[(S3)]
    ASG -->|sortant| NAT[NAT Gateways]
    NAT -.-> ECR[ECR]
    NAT -.-> SM[Secrets Manager]
    NAT -.-> CW[CloudWatch]
    CW -->|alarmes| SNS[SNS] -->|e-mail| T[Admin / DevOps]
```

## 2. Réseau

| Sous-réseau | AZ A | AZ B | Contenu | Accès |
|---|---|---|---|---|
| Public | `10.0.101.0/24` | `10.0.102.0/24` | ALB, NAT Gateways | Route vers l'Internet Gateway |
| Privé APP | `10.0.1.0/24` | `10.0.2.0/24` | Instances EC2 | Sortie par NAT, aucune entrée directe |
| Privé DB | `10.0.11.0/24` | `10.0.12.0/24` | RDS Primary et Standby | Depuis la couche APP uniquement |

Le VPC utilise le bloc `10.0.0.0/16`. La séparation en trois niveaux limite l'exposition : seule la couche publique est joignable depuis Internet.

### Security Groups (à confirmer)

| Security Group | Entrée autorisée | Source |
|---|---|---|
| ALB | 443 (et 80 pour la redirection) | Internet |
| Application | 3000, 3001 | SG de l'ALB |
| Base de données | 5432 | SG de l'application |

## 3. Choix des services

### Entrée et protection

| Service | Rôle | Pourquoi ce choix |
|---|---|---|
| **Route 53** | Résout le nom de domaine vers l'ALB | DNS managé, enregistrements Alias vers les ressources AWS |
| **Internet Gateway** | Relie le VPC à Internet | Nécessaire à l'ALB public et aux NAT |
| **AWS WAF** | Filtre les requêtes HTTP avant l'application | Règles contre les injections SQL, le XSS et les abus de débit |
| **Certificate Manager (ACM)** | Fournit le certificat TLS de l'ALB | Renouvellement automatique des certificats validés |
| **Application Load Balancer** | Répartit le trafic entre les instances saines | Routage HTTP, health checks, multi-AZ |

### Calcul

| Service | Rôle | Pourquoi ce choix |
|---|---|---|
| **EC2 + Docker** | Exécute Next.js (port 3000) et NestJS (port 3001) | Contrôle du système et environnement reproductible |
| **Auto Scaling Group** | Ajoute, retire et remplace les instances | Absorbe la charge et survit à la perte d'une instance ou d'une AZ |
| **Amazon ECR** | Stocke les images Docker | Registre privé intégré à IAM |

**Pourquoi pas Lambda ?** Next.js et NestJS sont ici des serveurs HTTP qui tournent en continu. EC2 permet de les déployer tels quels. En contrepartie, il faut maintenir le système d'exploitation et payer les instances même sans trafic. ECS Fargate serait une alternative sans gestion de serveurs.

### Données

| Service | Rôle | Pourquoi ce choix |
|---|---|---|
| **RDS PostgreSQL 16 Multi-AZ** | Base de données relationnelle, chiffrée avec KMS | Sauvegardes managées et failover automatique |
| **S3** (privé, chiffré) | Exports et fichiers | Stockage durable, sans limite pratique de capacité |
| **VPC Endpoint S3** (Gateway) | Accès privé à S3 | Évite de passer par le NAT, sans coût d'endpoint |

Le **Standby** ne sert pas aux lectures : il prend le relais en cas de panne du Primary.

### Sécurité, accès et supervision

| Service | Rôle | Pourquoi ce choix |
|---|---|---|
| **Secrets Manager** | Stocke `JWT_SECRET` et les identifiants de la base | Aucun secret dans le code ni dans les images |
| **IAM Identity Center** | Accès centralisé de l'équipe au compte AWS | Identifiants temporaires et permissions par profil |
| **CloudTrail** | Journalise les actions sur les API AWS | Audit : qui a fait quoi, et quand |
| **CloudWatch** | Centralise logs, métriques et alarmes | Supervision native d'AWS |
| **SNS** | Envoie les alertes par e-mail | Diffusion à plusieurs abonnés (Admin, DevOps) |
| **NAT Gateway** (une par AZ) | Sortie Internet des instances privées | Chaque AZ garde sa propre sortie en cas de panne de l'autre |

## 4. Liaisons entre les services

| Source | Destination | Protocole / port | Objet |
|---|---|---|---|
| Utilisateur | Route 53 | DNS | Résolution du domaine |
| Utilisateur | ALB (via Internet Gateway) | HTTPS 443 | Accès à l'application |
| WAF | ALB | Association | Filtrage des requêtes |
| ACM | ALB | Association | Terminaison TLS |
| ALB | Auto Scaling Group | HTTP 3000 / 3001 **(à confirmer)** | Distribution des requêtes |
| EC2 | RDS Primary | TCP 5432 | Lecture et écriture |
| RDS Primary | RDS Standby | Réplication synchrone | Haute disponibilité |
| EC2 | S3 (via l'endpoint) | HTTPS | Exports et fichiers |
| EC2 | NAT, puis Internet Gateway | HTTPS | Trafic sortant |
| EC2 | ECR, Secrets Manager, CloudWatch | HTTPS | Images, secrets, télémétrie |
| CloudWatch | SNS | Action d'alarme | Déclenchement des alertes |
| SNS | Admin, DevOps | E-mail | Notification |

Les couches d'images ECR sont stockées dans S3 : leur téléchargement peut passer par l'endpoint S3, tandis que les appels à l'API ECR passent par le NAT.

## 5. Workflows

### 5.1 Requête utilisateur

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant D as Route 53
    participant A as ALB + WAF
    participant F as Next.js :3000
    participant B as NestJS :3001
    participant DB as RDS PostgreSQL
    U->>D: Résolution du domaine
    D-->>U: Adresse de l'ALB
    U->>A: HTTPS
    A->>F: Pages (route par défaut)
    F-->>U: Interface web
    U->>A: Appel /api/*
    A->>B: Transfert à l'API
    B->>DB: Requête SQL (5432)
    DB-->>B: Résultat
    B-->>U: Réponse JSON (via l'ALB)
```

La règle de routage `/api/*` vers le port 3001 est **à confirmer** : elle n'apparaît pas sur le schéma.

### 5.2 Authentification (à confirmer)

1. L'utilisateur envoie ses identifiants à l'API NestJS.
2. L'API les vérifie dans PostgreSQL.
3. Elle signe un jeton **JWT** avec `JWT_SECRET`, lu dans Secrets Manager.
4. Le client joint ce jeton aux requêtes suivantes.
5. L'API vérifie la signature et le rôle (Admin, DevOps ou Viewer).

**IAM Identity Center** concerne l'accès de l'équipe à AWS. Il est distinct de cette connexion à l'application.

### 5.3 Export de fichiers

1. L'utilisateur demande un export.
2. NestJS lit les données dans RDS.
3. Il génère le fichier et le dépose dans S3 via l'endpoint privé.
4. Il renvoie une URL présignée à durée limitée **(à confirmer)**.

### 5.4 Déploiement (à confirmer)

1. Construire les images Docker.
2. Les publier dans ECR.
3. Lancer un *instance refresh* de l'Auto Scaling Group.
4. Chaque nouvelle instance lit ses secrets, télécharge les images et démarre les conteneurs.
5. L'ALB lui envoie du trafic une fois ses health checks réussis.

### 5.5 Supervision et alertes

1. Les instances et les services envoient métriques et logs à CloudWatch. Les logs et la mémoire des instances EC2 nécessitent l'agent CloudWatch ou une configuration équivalente.
2. Une alarme se déclenche au dépassement d'un seuil.
3. CloudWatch publie dans SNS.
4. SNS envoie un e-mail à l'Admin et au DevOps.

Alarmes suggérées : erreurs 5XX de l'ALB, cibles non saines, CPU des instances, stockage et connexions RDS.

## 6. Sécurité, scalabilité et haute disponibilité

| Panne ou risque | Réponse |
|---|---|
| Instance défaillante | Remplacement par l'Auto Scaling Group (health checks ELB activés) |
| Perte d'une AZ | L'ALB utilise l'autre AZ ; RDS bascule si le Primary est touché |
| Pic de trafic | Ajout d'instances selon une politique de scaling **(à confirmer)** |
| Attaque web | Filtrage par WAF |
| Vol de secrets | Secrets centralisés, accès par rôle IAM |
| Accès direct aux serveurs ou à la base | Sous-réseaux privés et Security Groups |

La haute disponibilité suppose au moins **deux instances**, une par AZ. La base de données ne monte pas automatiquement en charge avec l'Auto Scaling Group.

## 7. Points à compléter

- Définir les tailles minimale, souhaitée et maximale de l'Auto Scaling Group.
- Ajouter au schéma les liaisons de Route 53, ACM, ECR, Secrets Manager, CloudTrail et IAM Identity Center.
- Conserver les journaux CloudTrail dans un bucket S3 dédié.
- Donner aux instances un rôle IAM limité au strict nécessaire.
- Définir la rétention des sauvegardes RDS et tester le failover.
- Surveiller les coûts : NAT Gateways, ALB, WAF et RDS Multi-AZ sont facturés même à faible trafic.