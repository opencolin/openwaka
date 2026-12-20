---
id: who-can-use-waka
title: Wer Waka nutzen kann
summary: Wer in welcher App mit Waka sprechen kann und wann Slack Connect externe Teilnehmer zulässt.
source: 007b706949c4
---

## Überblick

Waka prüft Absender und Team, bevor er eine Anfrage ausführt. Der Zugriff ist auf Mitglieder beschränkt, es sei denn, ein Admin aktiviert externe Anfragen für einen verifizierten Slack-Connect-Kanal.

Mitglieder haben getrennte Unterhaltungen und können in Direktchats ihre persönlichen Dateien und Konten nutzen.

## Verfügbarkeit und Voraussetzungen

Wer mit Waka sprechen kann, nach Chat-App:

- Web-Chat: alle, die in der Konsole angemeldet und Mitglied des Teams sind. Jede Person hat pro Team ihre eigene Unterhaltung.
- WhatsApp: Teammitglieder, die ihr WhatsApp-Konto auf der Seite Chat-Apps verknüpft haben. Eine Nummer, die nicht verknüpft ist, erhält eine Antwort mit einem Link zur Einrichtung, und es läuft keine Anfrage.
- Telegram: Teammitglieder, die ihr Telegram-Konto unter Chat-Apps verknüpft haben. Ein nicht verknüpftes Konto erhält den Hinweis, es zuerst unter Chat-Apps zu verknüpfen.
- iMessage: Teammitglieder, die ihre Telefonnummer unter Chat-Apps verknüpft und das Team mit JA bestätigt haben. Eine nicht verknüpfte Nummer erhält einmal am Tag eine Antwort mit einem Link zur Einrichtung, und es läuft keine Anfrage. Wo der Admin die iMessage-Nummer weitergibt, erhält eine Nummer, die er nicht hinzugefügt hat, gar keine Antwort. In einer iMessage-Gruppe, in der ein verknüpftes Mitglied Waka nutzt, können auch nicht verknüpfte Personen Waka fragen, mit den unten genannten Grenzen.
- Slack: Personen im Slack-Workspace, den Ihr Team-Admin verbunden hat. Stimmt die verifizierte Slack-E-Mail-Adresse einer Person mit einem Konto im Team überein, nutzt sie dieses Konto. Jedes andere vollwertige Mitglied des Workspaces wird mit der ersten Direktnachricht oder @-Erwähnung Nur-Slack-Mitglied des Teams.

WhatsApp, Telegram und iMessage müssen für Ihre Installation eingerichtet und Slack muss von einem Team-Admin verbunden sein, bevor sie jemand nutzen kann.

## Verwendung

- Um einem Kollegen Zugriff zu geben, lädt ein Team-Admin ihn per E-Mail ein oder teilt den Einladungslink des Teams auf der Seite Mitglieder. In einem verbundenen Slack-Workspace können vollwertige Mitglieder des Workspaces Waka einfach per Direktnachricht oder @-Erwähnung ansprechen.
- Antwortet Waka, dass Sie Ihr Konto verknüpfen müssen, öffnen Sie Chat-Apps in der Web-Konsole und verknüpfen Sie dort WhatsApp, Telegram oder iMessage.
- Nutzen Sie nur Slack und möchten Ihr persönliches Gedächtnis und Ihre privaten Konten haben, melden Sie sich in der Konsole mit derselben verifizierten E-Mail-Adresse wie in Ihrem Slack-Profil an und treten Sie dem Team bei. Waka erkennt Sie dann in Slack als dieses Konto.

## Grenzen

- Slack-Gäste (mit einem oder mehreren Kanälen) können Waka nicht nutzen, es sei denn, ihre verifizierte Slack-E-Mail-Adresse stimmt mit einem Konto im Team überein. Dann nutzen sie dieses Konto. Andere Gäste erfahren von Waka, dass sie ein verifiziertes Waka-Teamkonto mit derselben E-Mail-Adresse benötigen.
- Externe Teilnehmer müssen Waka in einem aktivierten Kanal mit @ erwähnen. Das gibt ihnen keine Team-Mitgliedschaft. Bots und gelöschte Konten können keine Anfragen stellen.
- Waka erklärt Zugriffsbeschränkungen standardmäßig privat. Teams mit aktivierten öffentlichen Hinweisen sehen die erste Ablehnung im Thread. In den nächsten 10 Minuten sieht nur der Absender jeden weiteren Hinweis in diesem Thread.
- Geteilte Kanäle nutzen standardmäßig nur das Kanal-Gedächtnis. [Slack-Connect-Berechtigungen](channel-slack.md) können auch das Lesen und Aktualisieren des Team-Gedächtnisses erlauben.
- Das persönliche Gedächtnis wird nur in Eins-zu-eins-Chats genutzt: Web-Chat, verknüpftes WhatsApp, Telegram oder iMessage und Slack-Direktnachrichten (für Personen mit vollwertigem Konto). In Kanälen nutzt Waka das Team- und Kanal-Gedächtnis, soweit der Kanal es zulässt. In einer iMessage-Gruppe nutzt Waka das eigene Gedächtnis der Gruppe und zusätzlich das Team-Gedächtnis, sobald der Gruppe vertraut wird.
- KI-Antworten in WhatsApp sind nach Region begrenzt. Standardmäßig erhalten nur Nummern aus der EU, Island, Liechtenstein, Norwegen, Brasilien und der Türkei Antworten. Andere Nummern können sich verknüpfen, erhalten aber den Hinweis „Für diese Nummer nicht verfügbar“. Der Admin der Installation kann die Prüfung abschalten oder ein Team ausnehmen, damit seine verknüpften Mitglieder aus jeder Region chatten können.
- WhatsApp und Telegram sind nur private Chats: Waka nimmt nicht an WhatsApp- oder Telegram-Gruppen teil. In iMessage (Linq) kann Waka an Gruppenchats teilnehmen, wenn es direkt angesprochen oder beantwortet wird: jede Gruppe nutzt eine eigene geteilte Sitzung ohne persönliches Gedächtnis, persönliche Konten oder Gruppenfreigaben; jede Gruppe beginnt im Nur-Gruppen-Modus ohne Team-Gedächtnis, Teamdateien oder Teamkonten, und ein verknüpftes Mitglied schaltet Teamressourcen ein oder aus (`Waka, trust this group`, `Waka, untrust this group`, `Waka, confirm group`, `Waka, group status`); nicht verknüpfte Personen können nur im Nur-Gruppen-Modus fragen, ohne Teamdaten und ohne kostenpflichtige Live-Webdaten, und Notizen aus dem Nur-Gruppen-Modus bleiben getrennt von Notizen aus der Zeit, in der der Gruppe vertraut wird; Anfragen mit persönlichen Daten werden in den Eins-zu-eins-iMessage-Chat der anfragenden Person weitergeleitet.
- Ein WhatsApp-Konto, ein Telegram-Konto oder eine iMessage-Nummer gehört immer nur einem Teammitglied. Ein Wechsel zu einem anderen Mitglied erfordert eine Bestätigung im verknüpften Chat.

## Häufige Irrtümer

- „Jede Person, die die WhatsApp-Nummer, den Telegram-Bot oder die iMessage-Nummer findet, kann unseren Waka nutzen.“ Nein. In einem Eins-zu-eins-Chat erhalten nicht verknüpfte Konten eine Einrichtungsanleitung, keine Antworten. In einer iMessage-Gruppe, in der ein verknüpftes Mitglied Waka nutzt, können andere Teilnehmende Waka fragen, erhalten aber keine Teamdaten.
- Der Beitritt zu einem Slack-Kanal gibt Gästen keinen Zugriff auf Waka.
- „Nur-Slack-Mitglieder sind dasselbe wie vollwertige Mitglieder.“ Sie können in Slack chatten und das Team- und Kanal-Gedächtnis nutzen, aber sie können sich nicht in der Konsole anmelden, haben kein persönliches Gedächtnis und können keine Admins sein, bis sie mit einem passenden verifizierten Konto beitreten.
- Wenn Sie externe Anfragen aktivieren, nutzt Waka gemeinsames Team-Wissen in Antworten, die externe Teilnehmer sehen. Prüfen Sie vorher den Teilnehmerkreis des Kanals.
