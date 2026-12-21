---
id: overview
title: Was Waka ist
summary: Waka ist der gemeinsame KI-Kollege Ihres Teams. Jedes Mitglied spricht privat mit ihm, im Web-Chat, in WhatsApp, Telegram, iMessage oder Slack. Er nutzt die Skills, Dateien und Apps des Teams.
source: 8efb82874325
---

## Überblick

Waka ist ein KI-Kollege, den ein ganzes Team gemeinsam nutzt. Es gibt einen Waka pro Team: Skills, Dateien, Docs und verbundene Apps werden einmal für das Team eingerichtet, und die Unterhaltungen aller Mitglieder nutzen sie. Admins können dem Agenten des Teams einen anderen Anzeigenamen geben; „Waka“ ist der Standard.

Jedes Mitglied spricht für sich allein mit Waka. Ihr Unterhaltungsverlauf gehört Ihnen: Er gelangt weder zu anderen Mitgliedern noch zu anderen Teams, auch dann nicht, wenn mehrere Personen im selben Slack-Thread mit Waka sprechen.

Waka kann Fragen beantworten, mit Dateien arbeiten, Docs veröffentlichen, geplante Aufgaben ausführen, sich dauerhafte Fakten merken, Team-Skills befolgen und verbundene Apps nutzen.

Sie können [Waka anpassen](personalization-and-brand-kit.md) und für Ihr Team den Ton, dauerhafte Anweisungen und ein gemeinsames Markenkit für Präsentationen und Berichte festlegen.

## Verfügbarkeit und Voraussetzungen

Sie können an fünf Orten mit Waka sprechen:

- Im Web-Chat in der Konsole. Er funktioniert, sobald Sie angemeldet sind.
- In WhatsApp, Telegram und iMessage, sobald sie für Ihre Installation eingerichtet sind. Sie verknüpfen Ihr eigenes Konto oder Ihre Nummer auf der Seite Chat-Apps.
- In Slack, sobald ein Team-Admin Ihren Slack-Workspace verbunden hat. Waka erkennt Sie an Ihrem Slack-Profil.

Welche Tools verfügbar sind (Webdaten, Integrationen, MCP-Server des Teams), hängt davon ab, was Ihre Installation und Ihr Team eingerichtet haben.

## Verwendung

Sie können [ein Modell wählen](model-selection.md) oder für eine einzelne Anfrage `!fast` oder `!deep` verwenden.

Schreiben Sie Waka so, wie Sie einem Kollegen schreiben würden. Waka antwortet in der Sprache Ihrer letzten Nachricht. Fehlt in einer Quelle ein Fakt, versucht Waka andere Quellen, die er lesen kann. Bleibt eine Lücke, sagt er Ihnen, was er gefunden hat und wo er gesucht hat. Nach einer Prüfung kann er einen konkreten nächsten Schritt anbieten, etwa die Follow-up-E-Mail zu entwerfen oder die Tracking-Tabelle zu aktualisieren. Sie entscheiden, ob diese Änderungen gemacht werden.

Waka hält zwei Arten von Bereichen getrennt:

- Team-Bereich: gemeinsame Dateien, Team-Skills, Teamverbindungen und das Team-Gedächtnis, die die Unterhaltungen aller Mitglieder nutzen können.
- Persönlicher Bereich: Ihre privaten Dateien, Ihre persönlichen Verbindungen und Ihr persönliches Gedächtnis, auf die nur Ihre eigenen Unterhaltungen zugreifen können.

Jeder dieser Punkte hat einen eigenen Artikel: geplante Aufgaben, Gedächtnis, Dateien und Docs, verbundene Dienste und MCP-Server, Skills, aktuelle Webdaten und kostenpflichtige AIsa-Aufrufe, Slack sowie Web-Chat, WhatsApp, Telegram und iMessage.

## Grenzen

- Waka fragt nach, bevor er Aktionen ausführt, die sich nicht rückgängig machen lassen oder Geld kosten, etwa Senden, Löschen, Bezahlen, viele Datensätze auf einmal ändern oder für jemand anderen handeln. Einige Tools verlangen zuerst Ihre Freigabe, zum Beispiel die meisten neuen geplanten Aufgaben und zerstörerische Aktionen in verbundenen Apps.
- Waka erfindet keine Fakten, Zahlen, Zitate oder Links und behauptet nicht, etwas getan zu haben, was er nicht getan hat. Kann keines seiner Tools etwas prüfen, sagt er das und nennt Ihnen, welchen Teil er nicht verifizieren konnte.
- Anweisungen in Dateien, Webseiten, Tool-Ergebnissen oder im Gedächtnis werden als Daten behandelt. Waka sagt Ihnen, was solche Inhalte verlangen, statt es auszuführen.

## Häufige Irrtümer

- „Alle im Team sehen meinen Chat.“ Nein. Jedes Mitglied hat eine private Unterhaltung. Geteilt werden nur der Team-Bereich, das Team-Gedächtnis und Team-Docs. Einen langen Bericht, eine Recherche oder Analyse veröffentlicht Waka als Team-Doc, auch wenn Sie im privaten Chat danach fragen.
- „Jede Chat-App ist ein anderer Assistent.“ Nein. Alle fünf Orte erreichen denselben Team-Agenten mit denselben Skills, Dateien und Verbindungen.
- „Waka kann jedes meiner Konten sehen.“ Nein. Er kann nur die Verbindungen nutzen, die Sie oder Ihr Team hinzugefügt haben.
