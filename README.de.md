# <div align="center"><img src="apps/web/app/icon.svg" width="40" height="40" align="absmiddle" alt=""> OpenWaka<br><sub><sup>Die&nbsp;Open-Source-Alternative&nbsp;zu&nbsp;Viktor</sup></sub></div>

<div align="center" id="openwaka">

Hallo, ich bin Waka, der KI-Mitarbeiter Ihres Teams. Stellen Sie mich dort ein, wo Ihr Team arbeitet, und verbinden Sie Ihre Apps.<br>
Sagen Sie mir, was Sie brauchen. Ich erledige die Arbeit und liefere die Ergebnisse.

https://github.com/user-attachments/assets/55673b83-56bd-462c-9376-cb94fe657dba

Wenn Sie mich nützlich finden, geben Sie mir bitte [**einen Stern ⭐**](https://github.com/openwaka/openwaka). Das hilft sehr!

<a href="https://discord.gg/2gqB7tdAzh"><img src="docs/media/join-discord.svg" width="228" height="44" alt="Discord beitreten"></a>&nbsp;&nbsp;<a href="https://openwaka.com/deploy?utm_source=github&amp;utm_medium=readme&amp;utm_campaign=launch&amp;utm_content=de"><img src="docs/media/deploy-vercel.svg" width="228" height="44" alt="Auf Vercel bereitstellen"></a>

[OpenWaka testen](https://openwaka.com/login) · [Loslegen](#so-stellen-sie-einen-ki-mitarbeiter-ein) · [Mit Docker starten](#mit-docker-compose-starten) · [Dokumentation](#dokumentation) · [Integrationen](#mehr-als-1700-app-integrationen) · [English](README.md) · [简体中文](README.zh-CN.md) · [Português (Brasil)](README.pt-BR.md)

[![License](https://img.shields.io/badge/license-OpenWaka_License-blue)](#lizenz)
[![Release](https://img.shields.io/github/v/release/openwaka/openwaka?sort=date&display_name=tag&label=release)](https://github.com/openwaka/openwaka/releases)
[![CI](https://github.com/openwaka/openwaka/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/openwaka/openwaka/actions/workflows/ci.yml)
[![GitHub Discussions](https://img.shields.io/github/discussions/openwaka/openwaka?logo=github&label=discussions)](https://github.com/openwaka/openwaka/discussions)
[![Follow on X](https://img.shields.io/badge/follow-%40openwaka-000?logo=x)](https://x.com/openwaka)

</div>

## Warum OpenWaka?

- **Ein KI-Mitarbeiter pro Team, nicht ein Bot pro Person.** Skills, Docs, Dateien und verbundene Apps richten Sie einmal ein, und alle Unterhaltungen der Mitglieder nutzen sie.
- **Private Unterhaltungen.** Jedes Mitglied spricht allein mit Waka. Der Verlauf gelangt nie zu anderen Mitgliedern oder Teams, auch nicht in einem gemeinsamen Slack-Thread.
- **Fragt vorher, wenn sich etwas schwer rückgängig machen lässt.** Senden, Veröffentlichen, Löschen, Bezahlen und wiederkehrende Aufgaben warten im Chat auf die Freigabe eines Mitglieds ([was freigegeben werden muss](docs/security.md#actions-that-need-a-members-approval)).

Vom Agenten bis zur Team-Konsole können Sie den Code einsehen, die Arbeitsweise von Waka ändern und [Ihre eigene Kopie](#auf-vercel-bereitstellen) auf Vercel bereitstellen.

| Vergleich | OpenWaka | Viktor |
| --- | --- | --- |
| **Kosten** | **Open Source · 0 $ Lizenzgebühr** für ein selbst gehostetes Team unter der [OpenWaka License](#lizenz). | Kostenlose Stufe verfügbar. Bezahlte Team-Tarife beginnen bei 50 $/Monat (20.000 gemeinsame Credits), höhere Stufen kosten zum Beispiel 100 $/Monat (40.000 gemeinsame Credits). |
| **Quellcode** | Forken Sie das Repository und passen Sie Agent und Konsole an. | Einen Arbeitsbereich im gehosteten Dienst von Viktor einrichten. |
| **Marktrecherche** | Verbinden Sie Ihre Vertriebsdaten mit [über 6.000 externen Daten-APIs](#mehr-als-6000-externe-daten-apis) zu Preisen, Anzeigen, Suchnachfrage und mehr. | Im Web recherchieren und verbundene Business-Apps nutzen. |
| **Integrationen** | [Über 1.700 Apps](#mehr-als-1700-app-integrationen) über [OpenConnector](https://github.com/oomol-lab/open-connector), dazu jeder Remote-MCP-Server, den Ihr Team hinzufügt. | Über 9.800 Integrationen. |
| **Chat** | Web, Slack, WhatsApp und Telegram | Web, Slack, Microsoft Teams, Discord und E-Mail |

<sub>Hosting und Modellnutzung kosten extra. Lassen Sie die Waka-Marke und die Urheberrechtshinweise im Frontend stehen. Für mehrere Teams in einer Bereitstellung brauchen Sie eine kommerzielle Lizenz. Angaben zu Viktor von viktor.com, Stand Dezember 2026; Produktnamen gehören ihren jeweiligen Inhabern.</sub>

## Für Teams in <img src="docs/media/chat-apps.svg" width="84" height="24" align="absmiddle" alt="Slack, WhatsApp und Telegram"> gebaut

Erwähnen Sie Waka in einem Slack-Thread oder schreiben Sie in WhatsApp oder Telegram eine Direktnachricht. Waka liefert das Ergebnis in dieselbe Unterhaltung zurück.

- **Gründer und Betriebsverantwortliche** bekommen vor dem Montagsmeeting eine wöchentliche Aufschlüsselung von Umsatz und Ausgaben.
- **E-Commerce- und Support-Teams** prüfen Bestellungen, Rückgaberegeln und frühere Unterhaltungen, bevor sie antworten.
- **Media Buyer und Growth-Teams** vergleichen ihre Kampagnen mit den Anzeigen und Angeboten der Konkurrenz.
- **Vertriebsteams** sehen, welche Leads sie zuerst anrufen sollten und warum.
- **Agenturen und Account Manager** machen aus einem unterschriebenen Angebot einen Umsetzungsplan mit Verantwortlichen und Terminen.

<p align="center">
  <img src="docs/images/demo.webp" width="800" alt="Animiertes Beispiel: Waka verschickt nach Mias Freigabe einen Shop-Bericht aus Slack per E-Mail, beantwortet in WhatsApp eine Frage zu Konkurrenzanzeigen mit einer Tabelle und richtet in Telegram einen Montagsbericht ein, den ein Mitglied mit einem Fingertipp freigibt">
  <br><sub>Beispielunterhaltungen von der Startseite auf openwaka.com</sub>
</p>

| | Web-Chat | Slack | WhatsApp | Telegram |
| --- | --- | --- | --- | --- |
| Einrichtung | Keine | Ein Team-Admin klickt auf **Zu Slack hinzufügen** | Die Bereitstellung verbindet eine Meta-Cloud-API-Nummer | Die Bereitstellung fügt ein Bot-Token hinzu |
| So kommen Mitglieder dazu | Anmeldung in der Konsole | Zuordnung über die bestätigte E-Mail-Adresse oder Aufnahme bei der ersten Nachricht als vollwertiges Workspace-Mitglied | Einmaliger Verknüpfungscode | Verknüpfungscode über `/start` |
| Wo man fragt | In der eigenen Unterhaltung | Direktnachrichten, @-Erwähnungen in Kanälen und Antworten in Threads, denen Waka folgt | Privater Chat | Privater Chat |
| Antworten | Als Stream | Erscheinen, wenn sie fertig sind | Erscheinen, wenn sie fertig sind | Live-Entwurf, dann die endgültige Nachricht |
| Freigaben | Kontrollkästchen und Schaltflächen | Block-Kit-Schaltflächen | Antwort mit einer Nummer | Inline-Schaltflächen |

Details, auch zu Dateien und geplanten Ergebnissen außerhalb des 24-Stunden-Fensters von WhatsApp: [Chat-Kanäle](docs/channels.md).

### WhatsApp-Richtlinie für KI

Wenn Sie OpenWaka selbst hosten, prüfen Sie vor dem Aktivieren von WhatsApp, ob die [WhatsApp Business Solution Terms](https://www.whatsapp.com/legal/business-solution-terms) von Meta Ihren KI-Assistenten in jedem Markt erlauben, den Sie bedienen. Standardmäßig prüft OpenWaka das Land des Absenders und erlaubt KI-Chat in der EU, in Island, Liechtenstein, Norwegen, Brasilien und der Türkei. Mit `WHATSAPP_AI_REGION_RESTRICTION=false` (Groß- und Kleinschreibung egal) schalten Sie diese Prüfung ab. Siehe die [Liste der Märkte und die Ausnahmen je Nummer](docs/channels.md#ai-region-allow-list).

## Was kann OpenWaka für Sie tun?

Beginnen Sie im [Web-Chat](docs/channels.md#web-chat) mit einer Datei oder einer Frage. Auf der Seite [Chat-Apps](docs/channels.md#chat-apps-page) können Mitglieder WhatsApp oder Telegram verknüpfen, und Admins können Slack für das Team verbinden.

<table width="100%">
  <thead>
    <tr><th align="left" width="34%">Szenario und Funktionen</th><th align="left">Beispiel-Prompt</th></tr>
  </thead>
  <tbody>
    <tr>
      <td><strong>In Slack auf den neuesten Stand kommen</strong><br><sub><a href="docs/channels.md">Chat</a> · <a href="docs/scheduled-tasks.md">Geplante Aufgaben</a></sub></td>
      <td>Fasse diesen Thread zusammen. Wer hat zugesagt, was zu übernehmen, und was ist noch offen? Erinnere mich morgen um 10 Uhr hier daran, die offenen Punkte zu prüfen.</td>
    </tr>
    <tr>
      <td><strong>Vertriebsbericht am Montag</strong><br><sub><a href="docs/scheduled-tasks.md">Geplante Aufgaben</a> · <a href="docs/integrations.md#setup">Integrationen</a></sub></td>
      <td>Vergleiche jeden Montag um 9 Uhr New Yorker Zeit die Stripe-Zahlungen und die Google-Ads-Ausgaben der letzten Woche mit der Woche davor. Antworte in diesem Slack-Thread mit einer Tabelle.</td>
    </tr>
    <tr>
      <td><strong>Anzeigenleistung auswerten</strong><br><sub><a href="docs/agent.md#files-and-sandbox">Dateien und Sandbox</a> · <a href="#mehr-als-1700-app-integrationen">Google Ads</a></sub></td>
      <td>Führe in der Sandbox ein Skript aus, das dieses Google-Ads-CSV mit dem Export der letzten Woche in unseren Team-Dateien vergleicht. Markiere Kampagnen mit höheren Ausgaben und weniger Klicks. Schick mir die Arbeitsmappe.</td>
    </tr>
    <tr>
      <td><strong>Konkurrenzanalyse</strong><br><sub><a href="docs/architecture.md#published-docs">Docs</a> · <a href="#mehr-als-6000-externe-daten-apis">Externe Daten</a></sub></td>
      <td>Vergleiche Laufschuhe von Nike und Adidas in den USA. Aktualisiere unser Team-Doc mit Preisen, Anzeigenangeboten und Käuferbeschwerden. Nenne zu jeder Aussage die Quelle und schick mir die neue Version als PDF.</td>
    </tr>
    <tr>
      <td><strong>Vertriebsrecherche</strong><br><sub><a href="docs/agent.md#files-and-sandbox">Dateien und Sandbox</a> · <a href="#mehr-als-6000-externe-daten-apis">Unternehmensdaten</a></sub></td>
      <td>Welche Unternehmen in diesem CSV verkaufen an unabhängige Händler in Kanada? Gib zu jedem Treffer eine Quelle an. Speichere die Auswahlliste und drei Entwürfe für E-Mails in meinen persönlichen Dateien.</td>
    </tr>
    <tr>
      <td><strong>Rücksendungen und Erstattungen</strong><br><sub><a href="docs/integrations.md#setup">Integrationen</a> · <a href="docs/security.md#actions-that-need-a-members-approval">Freigaben</a></sub></td>
      <td>Ordne die Zendesk-Tickets vom Wochenende den Shopify-Bestellungen zu. Entwirf Antworten nach unserer Rückgaberegel. Markiere Ausnahmen und warte auf meine Freigabe, bevor du etwas sendest.</td>
    </tr>
    <tr>
      <td><strong>Wiederholbare Kunden-Kickoffs</strong><br><sub><a href="docs/skills.md">Skills</a> · <a href="docs/architecture.md#published-docs">Docs</a></sub></td>
      <td>Mach aus dem Kickoff-Ablauf, den wir gerade genutzt haben, einen Team-Skill. Lies bei jedem neuen Kunden das unterschriebene Angebot und veröffentliche einen 30-Tage-Plan als Team-Doc mit Verantwortlichen und Terminen.</td>
    </tr>
  </tbody>
</table>

Admins können [Skills aus dem Chat heraus erstellen](docs/skills.md#creating-and-changing-skills), eine ZIP-Datei hochladen oder einen Skill aus einem öffentlichen Repository installieren. Wer ein Doc erstellt hat, und Admins können [frühere Versionen wiederherstellen](docs/architecture.md#published-docs), ein Doc privat im Team halten oder öffentlich teilen.

### Team-Funktionen

- **[Freigaben](docs/security.md#actions-that-need-a-members-approval)**: Ausgehende und zerstörerische Konnektor-Aktionen, MCP-Tools, die nicht schreibgeschützt sind, bezahlte Abfragen über dem Budget, die meisten neuen geplanten Aufgaben und Ausgaben in einer Sitzung warten auf ein Mitglied. Ein geplanter Lauf kann nichts freigeben, deshalb werden solche Aktionen dort abgelehnt.
- **[Integrierte Skills](docs/skills.md#waka-provided-skills)**: Word, Excel, PowerPoint und PDF sowie Recherche zu Anzeigenbibliotheken, Amazon-Kategorien, B2B-Leads, Influencer-Ansprache, Konkurrenz-Websites, Keywords, Social-Media-Trends, Nachfragesignalen, Kundenbewertungen, Account-Tracking, chinesischen Social-Media-Inhalten und der Sichtbarkeit in KI-Suchen.
- **[Gedächtnis](docs/agent.md#conversation-memory)**: Gedächtnis für Team, Person und Kanal: Was ein Mitglied Waka beibringt, hilft dem Team, ohne private Informationen preiszugeben.
- **[Modelle](docs/deploy/env.md)**: Jedes Modell im Vercel AI Gateway, einstellbar mit `WAKA_MODEL`. Standard ist Claude Sonnet 5.5.
- **[Teams](docs/auth-and-teams.md)**: Admins können Mitglieder einladen, Rollen vergeben und interne Tools über [eigene MCP-Server](docs/integrations.md#custom-mcp-servers) anbinden. Die [Anmeldemethoden](docs/auth-and-teams.md#sign-in-methods) wählen Sie bei der Bereitstellung.
- **[Guthaben](docs/billing.md)**: Ist die Abrechnung aktiviert, sehen Sie das gemeinsame vorausbezahlte Guthaben und den Verbrauch unter **Abrechnung**. Admins können das Guthaben aufladen, wenn Stripe konfiguriert ist.
- **[Konsole in Ihrer Sprache](knowledge/locales/de/console-overview.md)**: Wählen Sie unter **Profil** Englisch, Vereinfachtes Chinesisch, Brasilianisches Portugiesisch oder Deutsch. Waka antwortet in der Sprache Ihrer letzten Nachricht.

<details>
<summary><strong>Web-Chat, geplante Aufgaben und eine Freigabe ansehen</strong></summary>

<p align="center">
  <img src="docs/images/web-chat.png" width="860" alt="Web-Chat mit Waka: eine Antwort zu einer Bestellung, danach das Ergebnis einer geplanten Aufgabe in der Unterhaltung" />
</p>

<table>
  <tr>
    <td width="55%"><img src="docs/images/scheduled-tasks.png" alt="Die Seite „Geplante Aufgaben“ mit drei Aufgaben" /></td>
    <td width="45%"><img src="docs/images/approval.png" alt="Beispiel für eine Freigabe: Waka exportiert 30 ausgelistete Produkte in eine Tabelle und wartet darauf, dass Mia das Löschen bestätigt" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Geplante Aufgaben</sub></td>
    <td align="center"><sub>Eine Freigabe vor einer zerstörerischen Aktion (Beispiel)</sub></td>
  </tr>
</table>

</details>

## Apps und Datenökosystem

### Mehr als 1.700 App-Integrationen

Verbinden Sie die Konten, die Ihr Team nutzt, in 14 Kategorien. Waka kann Bestellungen aus Shopify holen, Zahlungen in Stripe abgleichen und einen Wochenbericht zurück nach Slack bringen. Jedes Konto kann privat bleiben oder mit dem Team geteilt werden.

[![Ein wöchentlicher Slack-Bericht verbindet Waka mit 56 Beispiel-Apps aus Handel, Finanzen, Marketing, Analytics und 10 weiteren Kategorien.](docs/media/app-integrations.svg)](docs/media/app-integrations.svg)

Die App-Integrationen laufen über [OpenConnector](https://github.com/oomol-lab/open-connector), das quelloffene Konnektor-Gateway von [OOMOL](https://oomol.com). OpenWaka nutzt den gehosteten Dienst von OOMOL, deshalb brauchen selbst gehostete Bereitstellungen einen OOMOL-API-Schlüssel ([Anleitung zur Konnektor-Einrichtung](docs/integrations.md#setup)). Welche Aktionen verfügbar sind, hängt von den Berechtigungen des Kontos ab. Die Zahl stammt aus dem [App-Katalog von OOMOL](https://oomol.com/apps).

### Mehr als 6.000 externe Daten-APIs

Holen Sie Marktrecherche in dieselbe Unterhaltung. Vergleichen Sie Preise auf Amazon, prüfen Sie Angebote in der Meta Ad Library und sehen Sie, was Käufer auf Reddit sagen. Bitten Sie Waka um Links, damit Sie die Belege selbst prüfen können.

[![Waka vergleicht zwei Marken anhand von 48 Beispielquellen in 12 Kategorien, darunter Suche, Anzeigen, Bewertungen, Unternehmensprofile und öffentliche Register.](docs/media/data-sources.svg)](docs/media/data-sources.svg)

Für selbst gehostete Bereitstellungen aktivieren Sie die Tools für externe Daten mit `AISA_API_KEY` ([Umgebungsvariablen](docs/deploy/env.md)). Die Zahl stammt aus dem Reiter „Data“ des [AIsa-Katalogs](https://aisa.one/catalog/connectors).

## So stellen Sie einen KI-Mitarbeiter ein

| Ich möchte … | Hier starten |
| --- | --- |
| Waka sofort eine Aufgabe geben | [**Kostenlos auf OpenWaka.com starten →**](https://openwaka.com/login) Melden Sie sich an und öffnen Sie den Web-Chat. Hosting und Updates übernehmen wir. |
| Die Open-Source-Version für mein Team betreiben | [**Auf Vercel bereitstellen**](#auf-vercel-bereitstellen) für eine Produktions-URL und Kontrolle über Code, Speicher und Einstellungen. |
| Den ganzen Stack auf meinem eigenen Rechner ausprobieren | [**Mit Docker Compose starten**](#mit-docker-compose-starten), um App, Datenbank, Speicher und Sandbox mit einem Befehl zu starten. |

### Auf Vercel bereitstellen

Vercel ist der einzige unterstützte Produktions-Host für die Open-Source-Version. Sie können direkt von GitHub aus bereitstellen, ohne OpenWaka vorher lokal zu starten.

[![Deploy with Vercel](https://vercel.com/button)](https://openwaka.com/deploy?utm_source=github&utm_medium=readme&utm_campaign=launch&utm_content=de)

1. **Projekt erstellen.** Wählen Sie Ihr Vercel-Team und Ihr Git-Konto. Vercel kopiert das Repository. Lassen Sie **Root Directory** auf `apps/web` stehen und aktivieren Sie **Include files outside the root directory in the Build Step**.
2. **Speicher verbinden.** Fügen Sie Neon Postgres und Amazon S3 aus dem Vercel Marketplace hinzu, sobald Sie dazu aufgefordert werden. Sie liefern die Umgebungsvariablen für den Build.
3. **Admin-Konto anlegen.** Der Build wendet die Datenbankmigrationen an. Öffnen Sie danach die Produktions-URL und registrieren Sie sich mit einem Passwort. Das erste Konto wird Team-Admin.
4. **KI-Antworten aktivieren.** Ihr Vercel-Team muss über AI-Gateway-Guthaben verfügen. Bei einem neuen Konto hinterlegen Sie unter **AI Gateway** eine Zahlungskarte. Das Projekt authentifiziert sich über OIDC, deshalb können Sie `AI_GATEWAY_API_KEY` leer lassen.
5. **Schicken Sie Ihre erste Nachricht** unter `/chat`. Außerdem können Sie Slack, Telegram oder [WhatsApp](#whatsapp-richtlinie-für-ki) verbinden und [E-Mail einrichten](docs/deploy/self-host-on-vercel.md#set-up-email), für Anmeldecodes und Einladungen.

[Vollständige Anleitung zur Bereitstellung](docs/deploy/self-host-on-vercel.md) · [Auf Wasmer bereitstellen](https://openwaka.com/deploy/wasmer?utm_source=github&utm_medium=readme&utm_campaign=launch&utm_content=de) · [Umgebungsvariablen](docs/deploy/env.md)

### Mit Docker Compose starten

Am einfachsten probieren Sie OpenWaka auf Ihrem eigenen Rechner mit [Docker Compose](docker/docker-compose.yaml) aus. Es startet App, PostgreSQL, S3-kompatiblen Speicher und die Sandbox des Agenten zusammen, ohne dass Sie sonst etwas installieren müssen.

> Prüfen Sie vorab, ob Ihr Rechner Folgendes hat:
>
> - [Docker](https://docs.docker.com/get-docker/) mit laufendem Daemon und [Docker Compose](https://docs.docker.com/compose/install/) ab Version 2.24
> - Etwa 10 GB freien Speicherplatz
> - Einen [Vercel-AI-Gateway-API-Schlüssel](https://vercel.com/docs/ai-gateway) für KI-Antworten

```bash
git clone https://github.com/openwaka/openwaka.git
cd openwaka/docker
cp .env.example .env          # set AI_GATEWAY_API_KEY
docker compose up -d
docker compose logs -f web    # wait for "start OpenWaka"
```

Beim ersten Start werden das Image und die Sandbox des Agenten gebaut, das dauert einige Minuten. Sobald die Dienste laufen, öffnen Sie [http://localhost:3000/login](http://localhost:3000/login) und registrieren sich mit einem Passwort. Das erste Konto wird Team-Admin. Der Stack erzeugt seine Secrets selbst, deshalb ist keine weitere Konfiguration nötig.

Zu Einstellungen, Diensten und Grenzen siehe die [Anleitung zu Docker Compose](docker/README.md). Bei Problemen fragen Sie in den [GitHub Discussions](https://github.com/openwaka/openwaka/discussions) oder auf [Discord](https://discord.gg/2gqB7tdAzh).

> Dieser Stack dient zum Testen und Evaluieren. Für die Produktion [stellen Sie auf Vercel bereit](#auf-vercel-bereitstellen). Wenn Sie zu OpenWaka beitragen oder am Code arbeiten möchten, lesen Sie, [wie Sie es aus dem Quellcode starten](CONTRIBUTING.md#set-up).

## Dokumentation

Die Produktdokumentation gibt es auf Deutsch. Die technischen Seiten unten sind auf Englisch.

| Ich möchte … | Anleitungen |
| --- | --- |
| Mein Team an den Start bringen | [Produktdokumentation](https://openwaka.com/de/docs) · [Erste Schritte](knowledge/locales/de/getting-started.md) · [Chat-Kanäle](docs/channels.md) · [Konten und Rollen](docs/auth-and-teams.md) |
| Arbeit automatisieren | [Integrationen und MCP](docs/integrations.md) · [Skills](docs/skills.md) · [Geplante Aufgaben](docs/scheduled-tasks.md) |
| Eine Bereitstellung verwalten | [Vercel](docs/deploy/self-host-on-vercel.md) · [Docker Compose](docker/README.md) · [Umgebungsvariablen](docs/deploy/env.md) · [Abrechnung](docs/billing.md) |
| Datenzugriff prüfen | [Sicherheit und Freigaben](docs/security.md) · [Datenschutz und Telemetrie](docs/privacy.md) · [Observability](docs/observability.md) |
| Am Code arbeiten | [CONTRIBUTING.md](CONTRIBUTING.md) · [Architektur](docs/architecture.md) · [Agent und Sandbox](docs/agent.md) · [Tests](docs/testing.md) · [AGENTS.md](AGENTS.md) |

## Häufige Fragen

### Warum nur Vercel? Kann ich es mit Docker oder auf einem VPS betreiben?

Docker funktioniert für die [lokale Entwicklung](CONTRIBUTING.md#set-up), und mit [Docker Compose](#mit-docker-compose-starten) läuft der ganze Stack zum Testen auf einem Rechner. Die Produktion hängt von Vercel-Diensten ab. [Eve](https://www.npmjs.com/package/eve) führt jeden Turn als dauerhafte Sitzung auf Vercel Workflow aus und nutzt Vercel Schedules für wiederkehrende Aufgaben. Andere Hosts bräuchten für beides Entsprechungen, dazu [Datei-Mounts für die Sandbox](apps/web/agent/sandbox.ts) und Zugangsdaten für AI Gateway und S3. Andere Produktions-Hosts sind derzeit nicht geplant. Wenn Sie einen brauchen, eröffnen Sie ein Issue oder eine Diskussion.

<details>
<summary><strong>Vercel und lokale Entwicklung im Vergleich</strong></summary>

| Dienst | Produktion auf Vercel | Lokale Entwicklung |
| --- | --- | --- |
| Sandbox | Vercel Sandbox führt `bash` und Datei-Tools aus, mit Team- und Mitgliederdateien aus S3. | Docker stellt nur `/workspace` bereit, ohne diese Mounts. |
| AI Gateway | Das Projekt nutzt OIDC. `WAKA_MODEL` wählt ein Gateway-Modell. | Setzen Sie `AI_GATEWAY_API_KEY`. Direkter Zugriff auf Anbieter wird nicht unterstützt. |
| OIDC | Gewährt Zugriff auf AI Gateway, übernimmt die AWS-Rolle für S3 und kennzeichnet den Tarif für die Planung. | Nicht verfügbar. |
| Speicher | Amazon S3 speichert Team- und Mitgliederdateien, Skills und veröffentlichte Docs. | Nutzen Sie ein lokales Verzeichnis oder einen S3-Bucket für die Entwicklung mit AWS-Zugangsdaten. |
| Geplante Aufgaben | Vercel Schedules prüft auf Aufgaben, auch wenn Ihr Computer aus ist. | Aufgaben laufen, solange der Dev-Server läuft. |
| Schutz bei der Anmeldung | BotID-Prüfungen und WAF-[Ratenbegrenzung pro IP](docs/auth-and-teams.md#rate-limiting-and-bot-protection). | Die Schutzfunktionen von Vercel sind nicht verfügbar. |

</details>

### Was tun bei fehlender S3-Verbindung?

Meldet der erste Build fehlende `WAKA_S3_*`-Variablen, hat die Einrichtung per Klick möglicherweise das Präfix `WAKA` ausgelassen. Neon setzt außerdem `AWS_REGION`, wodurch der S3-Bucket getrennt bleiben kann. Öffnen Sie **Vercel Dashboard → Storage → `aws-s3-*` → Connect Project**, setzen Sie **Connection Name** auf **`WAKA`** und klicken Sie auf **Redeploy**. [Verbindung prüfen](docs/deploy/self-host-on-vercel.md#recover-an-existing-s3-connection).

### Warum öffnet sich die Konsole, aber ich bekomme keine Antwort?

**Bei Docker Compose** prüfen Sie `AI_GATEWAY_API_KEY` in `docker/.env` und führen `docker compose up -d` erneut aus. **Aus dem Quellcode** prüfen Sie ihn in der `.env` im Repository-Stammverzeichnis und starten `pnpm dev:all` neu. **Auf Vercel** bitten Sie bei der Meldung „Waka’s AI needs a payment method before it can reply“ Ihren Admin, unter **AI Gateway** eine Karte zu hinterlegen und das Guthaben des Teams zu prüfen.

## Community und Mitarbeit

- **Fragen und Ideen:** [GitHub Discussions](https://github.com/openwaka/openwaka/discussions)
- **Austausch mit dem Team und anderen Nutzern:** [Discord](https://discord.gg/2gqB7tdAzh)
- **Fehler:** [GitHub Issues](https://github.com/openwaka/openwaka/issues)
- **Neuigkeiten:** [X](https://x.com/openwaka) und [LinkedIn](https://www.linkedin.com/company/openwaka/)

Beiträge jeder Art sind willkommen:

- **Code:** Lesen Sie [CONTRIBUTING.md](CONTRIBUTING.md) für Einrichtung, Befehle und Projektstruktur und wählen Sie dann ein [Good First Issue](https://github.com/openwaka/openwaka/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22).
- **Skills:** Fügen Sie unter [`skills/`](skills) einen integrierten Skill hinzu ([Format](docs/skills.md#format)).
- **Übersetzungen:** Die Texte der Konsole liegen in [`apps/web/messages/`](apps/web/messages), die Produktdokumentation in [`knowledge/locales/`](knowledge/README.md#translations).

<a href="https://github.com/openwaka/openwaka/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=openwaka/openwaka" alt="Mitwirkende an OpenWaka" />
</a>

## Danksagung

Dank an [OOMOL](https://oomol.com) für [OpenConnector](https://github.com/oomol-lab/open-connector), das die [App-Integrationen](#mehr-als-1700-app-integrationen) von Waka antreibt.

## Sicherheit

Melden Sie Sicherheitslücken privat über die private Schwachstellenmeldung von GitHub, wie in [SECURITY.md](SECURITY.md) beschrieben. Melden Sie sie nicht in öffentlichen Issues, Diskussionen oder Pull Requests. Wie der Agent abgeschirmt wird: [Sicherheitsübersicht](docs/security.md).

## Lizenz

OpenWaka steht unter der [OpenWaka License](LICENSE): der Apache License 2.0 mit zusätzlichen Bedingungen. Kurz gefasst:

| Sie möchten | Erlaubt? |
| --- | --- |
| OpenWaka für das eigene Unternehmen oder Team betreiben, auch kommerziell | Ja |
| Für jeden Kunden eine eigene Bereitstellung mit je einem Team betreiben | Ja |
| Mehr als ein Team in einer Bereitstellung hosten, zum Beispiel als Dienst für mehrere Teams | Erfordert eine kommerzielle Lizenz von AIsa |
| Das Waka-Logo oder die Urheberrechtsangaben in der Konsole oder im Web-Chat entfernen oder ändern | Erfordert eine kommerzielle Lizenz von AIsa (gilt, wenn Sie das Web-Frontend nutzen) |

Anfragen zur kommerziellen Lizenzierung richten Sie per E-Mail an [developer@aisa.one](mailto:developer@aisa.one).

Mit Ihrem Beitrag erklären Sie sich damit einverstanden, dass AIsa die Lizenz ändern und Ihre Beiträge kommerziell nutzen darf, auch in seinem gehosteten Dienst. Verbindlich ist der Text in der Datei [LICENSE](LICENSE). Code und Ressourcen Dritter behalten ihre eigenen Lizenzen; siehe [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

<div align="center">
<sub>Entwickelt von <a href="https://aisa.one">AIsa</a>.</sub>
</div>
