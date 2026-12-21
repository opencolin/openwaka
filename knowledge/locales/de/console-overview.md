---
id: console-overview
title: Die Waka-Konsole
summary: Ein Rundgang durch die Waka-Web-Konsole: jede Seite der Seitenleiste und der Einstellungen, in welcher Sprache Waka antwortet und welche Einstellungen nur Team-Admins ändern können.
source: be03b2c64c02
---

## Überblick

In der Web-Konsole chatten Sie im Browser mit Waka und richten alles drumherum ein. Die Seitenleiste enthält die Seiten für die tägliche Arbeit. Das Zahnrad neben Ihrem Namen unten öffnet die Einstellungen mit den Seiten für das Team, seine Mitglieder, die Abrechnung und Ihr Profil. Zurück zu Waka führt zu den Hauptseiten zurück.

Hauptseiten:

- Chat: Ihre private Web-Unterhaltung mit Waka für das aktuelle Team.
- Chat-Apps: Verknüpfen Sie Ihr eigenes WhatsApp-, Telegram- oder iMessage-Konto und sehen Sie die Slack-Verbindung des Teams.
- Geplante Aufgaben: Ihre Aufgaben und die Aufgaben des Teams, als Liste oder Kalender. Erstellen Sie eine Aufgabe mit Neue Aufgabe, oder Sie können eine bestehende Aufgabe bearbeiten, duplizieren, pausieren, fortsetzen oder abbrechen.
- Integrationen: Verbinden Sie externe Dienste als private oder Teamkonten und sehen Sie die eigenen MCP-Server des Teams.
- Docs: die Online-Docs, die Ihr Team mit Waka veröffentlicht hat. Suchen, filtern, öffnen, herunterladen oder teilen Sie sie.
- Skills: Durchsuchen Sie die integrierten Skills und die Team-Skills und laden Sie sie herunter.

Einstellungsseiten:

- Team: der Name und das Avatar-Bild des Teams, der Name, den Waka in Chats verwendet, seine Antwortsprache und die Zeitzone des Teams. Hier können Sie [Kommunikationsstil und Anweisungen festlegen oder ein Markenkit einrichten](personalization-and-brand-kit.md).
- Mitglieder: alle im Team, mit ihrer Rolle, ihrem Beitrittsdatum und der Angabe, ob sie WhatsApp, Telegram oder iMessage verknüpft haben.
- Abrechnung: das Guthaben und der Tarif des Teams. Die Seite erscheint nur, wenn die Abrechnung für Ihre Installation aktiviert ist.
- Profil: Ihr Name, Ihre E-Mail-Adresse, Ihre Sprache (Englisch, vereinfachtes Chinesisch, brasilianisches Portugiesisch oder Deutsch) und Zeitzone, die Teams, denen Sie angehören, Team verlassen, Konto löschen und Abmelden.

Ein neues Team beginnt auf der Einrichtungsseite mit den ersten Schritten: eine Chat-App verknüpfen, ein Tool verbinden und Waka eine Aufgabe erledigen lassen, daraus eine Routine machen und Kolleginnen und Kollegen einladen. Einrichtung abschließen öffnet den Chat. Bis Sie eine Chat-App verknüpfen, zeigt eine Karte „Waka einrichten“ unten in der Seitenleiste, wie viele Schritte erledigt sind, und öffnet die Einrichtung erneut; das × blendet sie für dieses Team in Ihrem Browser aus. Siehe [Erste Schritte](getting-started.md). Für den Tool-Schritt brauchen Sie ein aktives privates Konto oder Teamkonto, das Sie nutzen dürfen, oder einen aktivierten eigenen MCP-Server. Abgelaufene Konten und laufende Anmeldungen zählen nicht. Schließen Sie bei einem eigenen OAuth-Server die Autorisierung unter Integrationen ab, damit der Werkzeugschritt zählt.

## Verfügbarkeit und Voraussetzungen

Alle in einem Team können jede Seite öffnen. Der Unterschied liegt darin, was sie ändern können. Mitglieder, die nur über Slack dabei sind, können sich nicht in der Konsole anmelden. Einige Seiten hängen davon ab, was Ihre Installation eingerichtet hat: Chat-Apps zeigt WhatsApp, Telegram, iMessage oder Slack als nicht eingerichtet an, bis die Installation sie konfiguriert. Integrationen braucht den Verbindungskatalog für externe Dienste, und Abrechnung gibt es nur, wenn die Abrechnung aktiv ist.

Das Team-Menü oben in der Seitenleiste zeigt das aktuelle Team. Damit wechseln Sie das Team, erstellen ein neues Team, wo Ihre Installation mehrere Teams erlaubt, oder verwalten Ihr Konto und Ihre Teams. Ihr Konto-Menü unten zeigt das Guthaben Ihres Teams (wenn die Abrechnung aktiv ist), Profil, die Konsolensprache und Abmelden.

## Verwendung

Was Mitglieder tun können und was Admins vorbehalten ist:

- Chat-Apps: Alle verknüpfen und trennen nur ihre eigenen Konten. Nur Admins verbinden oder trennen den Slack-Workspace des Teams.
- Geplante Aufgaben: Alle verwalten ihre eigenen persönlichen Aufgaben und können eine Team-Aufgabe pausieren. Andere Änderungen an einer Team-Aufgabe brauchen die Person, die sie erstellt hat, oder einen Admin.
- Integrationen: Alle können private Konten hinzufügen, die nur sie selbst nutzen können. Nur Admins fügen Teamkonten und eigene MCP-Server hinzu oder verwalten sie.
- Docs: Die Person, die ein Doc erstellt hat, oder ein Admin kann es umbenennen, löschen oder ändern, wer es sehen kann.
- Skills: Nur Admins können Team-Skills hinzufügen, importieren, bearbeiten, ein- oder ausschalten oder löschen sowie integrierte Skills ein- oder ausschalten.
- Unter Team kann jedes Mitglied sein [persönliches Modell](model-selection.md) wählen. Nur Admins ändern gemeinsame Einstellungen, übertragen die Admin-Rolle oder löschen das Team.
- Mitglieder: Alle sehen die Liste. Nur Admins laden Personen ein, verwalten Einladungen und den Einladungslink, ändern Rollen und entfernen Personen.
- Abrechnung: Alle sehen das Guthaben und den aktuellen Tarif, und Mitglieder können einen Admin um mehr Guthaben bitten. Nur Admins ändern den Tarif, laden Guthaben auf, richten automatisches Aufladen ein und sehen Rechnungen. Unter Nutzung sehen Sie Ihren Verbrauch. Admins sehen die Teamnutzung nach Mitglied, geplanter Aufgabe und Kanal.
- Profil: immer Ihr eigenes. Jede Person bearbeitet nur ihr eigenes Profil.

## Grenzen

- Der Web-Chat nimmt Text und angehängte Dateien mit jeweils bis zu 25 MB an. Sprachaufnahmen werden nur in WhatsApp transkribiert.
- Alles, was Sie sehen, gilt für das aktuelle Team. Wenn Sie das Team wechseln, wechseln auch der angezeigte Chat, die Aufgaben, Docs, Skills, Mitglieder und die Abrechnung.
- Die Konsole kann WhatsApp, Telegram, iMessage oder die Slack-App nicht selbst einrichten. Das erledigt, wer Ihre Installation betreibt. Ist eine App nicht eingerichtet, sehen Mitglieder „Noch nicht verfügbar. Fragen Sie Ihren Admin“.
- Das Löschen eines Teams auf der Seite Team oder das Löschen Ihres Kontos unter Profil erfolgt sofort und endgültig und verlangt eine zweite Verifizierung. Verifizierungsmethoden, Regeln für alleinige Admins und Sperren durch die Abrechnung finden Sie unter [Daten und Datenschutz](data-and-privacy.md).

## Häufige Irrtümer

- „Admins sehen eine andere Konsole.“ Admins sehen dieselben Seiten, mit zusätzlichen Bedienelementen wie Personen einladen, Team-Einstellungen und Tarifänderungen.
- „Die Seite Docs enthält alle meine Dateien.“ Sie listet veröffentlichte Docs auf. Dateien, die Waka für Sie oder das Team aufbewahrt, erreichen Sie über Waka im Chat.
- „Wenn ich die Sprache der Konsole ändere, ändern sich die Antworten von Waka.“ Das ändert die Sprache der Konsole. Im Chat antwortet Waka in der Sprache Ihrer letzten Nachricht. Die Antwortsprache des Teams (oder Ihre eigene Spracheinstellung, falls das Team keine hat) gilt für Ergebnisse geplanter Aufgaben, die festen Slack-Nachrichten von Waka und Nachrichten ohne erkennbare Sprache, etwa nur ein Link, eine Datei oder ein Emoji.
