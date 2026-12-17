---
id: approvals
title: Freigaben
summary: Einige Aktionen warten auf Ihre Freigabe, bevor Waka sie ausführt. Sie geben im Chat frei oder lehnen ab, und geplante Läufe geben nie von selbst frei.
source: 298d31fe02f0
---

## Überblick

Vor bestimmten Aktionen hält Waka an und bittet Sie um Freigabe. Die Aktion beginnt erst, wenn Sie antworten, und sie läuft nie, wenn Sie ablehnen. Waka entscheidet nach festen Regeln, wann er fragt, und lässt sich daher nicht davon abbringen.

Diese Aktionen warten auf Freigabe:

- Verbundene Apps fragen vor dem Senden, Weiterleiten, Posten, Rundsenden, Einladen von Personen, Teilen von Zugriff, Anfordern von Zahlungen, Ausstellen von Steuerbelegen wie brasilianischen NF-e- oder NFS-e-Rechnungen oder vor zerstörerischen Aktionen. Auch Kalenderänderungen mit Teilnehmenden oder aktivierten Benachrichtigungen fragen nach.
- Das Trennen eines verbundenen Drittanbieter-Kontos im Chat. Die Freigabe nennt den Dienst, den Kontonamen und ob es ein persönliches oder ein Teamkonto ist.
- Auf einem eigenen MCP-Server jedes Tool, das der Server nicht als schreibgeschützt kennzeichnet.
- Das Erstellen einer geplanten Aufgabe. Die Ausnahme ist ein kurzes Nachfassen für diesen Chat: eine persönliche einmalige Aufgabe, die innerhalb von 7 Tagen fällig ist und kein eigenes AIsa-Datenbudget hat, solange Sie weniger als 5 aktive einmalige Aufgaben haben.
- Das Ändern einer geplanten Aufgabe im Chat, um ihre Anweisung, ihren Zeitplan oder ihre Sichtbarkeit zu ändern, sie fortzusetzen oder ihr AIsa-Budget zu erhöhen oder zu aktivieren (Pausieren, Umbenennen oder Senken des Budgets braucht keine Freigabe).
- Das endgültige Abbrechen einer geplanten Aufgabe. Die Freigabe nennt die Aufgabe und ihren nächsten Lauf.
- Das Ändern eines öffentlich geteilten Online-Docs (zeigt das Doc und die Version; der öffentliche Link wird sofort aktualisiert).
- Kostenpflichtige Daten über 0,30 US-Dollar pro Anfrage (Standard) oder über einem freigegebenen Chat- oder Aufgabenbudget. Geben Sie einen Stapel frei, legen Sie ein Unterhaltungsbudget für sieben Tage fest oder lehnen Sie ab. Budgetänderungen im Chat erfordern immer eine Freigabe.

Eine lange Unterhaltung kann auch anhalten und fragen, ob sie fortfahren soll, sobald ihre Nutzung eine Grenze erreicht, die Ihre Installation festlegt (5 US-Dollar, sofern nicht geändert). Jedes Mal, wenn Sie fortfahren, kommt die nächste Pause beim doppelten Betrag.

Wenn Waka im Chat möchte, dass Sie zwischen konkreten Optionen wählen (zum Beispiel persönliches oder Teamkonto), kann er eine Auswahlkarte mit anklickbaren Optionen oder einer nummerierten Liste zeigen und auf Ihre Wahl warten.

## Verfügbarkeit und Voraussetzungen

Freigaben funktionieren in jeder Chat-App. Nur die Person, die die Anfrage gestellt hat, kann sie freigeben oder ablehnen. Schaltflächen und Statusbezeichnungen folgen Ihrer Chat-Sprache. Haben Sie nur eine offene Freigabe, können Sie auch mit einem einzelnen Bestätigungs- oder Abbruchwort in Ihrer Sprache antworten (etwa ja, ok, abbrechen, 同意, 取消, sim oder não). Sind mehrere Freigaben gleichzeitig offen, tippen Sie auf die Schaltfläche der Karte, die Sie beantworten möchten.

- Web-Chat: Die Anfrage erscheint am Ende der Antwort von Waka mit lokalisierten Schaltflächen, zum Beispiel Freigeben und Ablehnen. Sie können auch die Nummer oder Beschriftung der Option oder ein kurzes Bestätigungs- oder Abbruchwort tippen. Die Schaltflächen werden gesperrt, sobald Sie gewählt haben oder die Unterhaltung weitergegangen ist. Wenn die Verbindung abbricht, erscheinen die Schaltflächen wieder, sobald der Chat das nächste Mal nach der ausstehenden Anfrage sucht.
- WhatsApp: Die Anfrage kommt mit lokalisierten Antwortschaltflächen oder einer nummerierten Liste an. Tippen Sie auf eine Schaltfläche, antworten Sie mit der Nummer oder mit einem kurzen Bestätigungs- oder Abbruchwort.
- iMessage: wie bei WhatsApp, aber immer als nummerierte Liste, ohne Schaltflächen.
- Telegram: Die Anfrage hat lokalisierte Schaltflächen unter der Nachricht. Nur Ihr verknüpftes Konto in Ihrem privaten Chat mit Waka kann sie drücken oder mit einem kurzen Bestätigungs- oder Abbruchwort antworten, und eine Schaltfläche an einer alten Anfrage kann keine neue beantworten.
- In Slack kann nur die anfragende Person ihre Aktionen freigeben, bei aktivierter Funktion auch externe Teilnehmer. Wenn Antworten geprüft werden müssen, setzen Sie den ursprünglichen Thread über die Schaltflächen in der Direktnachricht fort. Nur das Mitglied, das die Vorschau erhält, kann sie veröffentlichen oder ablehnen. In [Slack Connect](channel-slack.md) gehen Antworten und geplante Beiträge standardmäßig zur Prüfung in die Direktnachricht, sofern sie nicht auf automatisch gestellt sind. Wird eine Vorschau freigegeben, gehen Entwurf und Dateien an den ursprünglichen Thread, und neue Docs werden für alle mit dem Link öffentlich. **Ablehnen** verwirft den Entwurf und die neuen Docs. Die Schaltflächen laufen nach 24 Stunden ab.

## Verwendung

Prüfen Sie, welche Aktion die Anfrage ausführen will, und geben Sie dann frei oder lehnen Sie ab. Lehnen Sie ab, erfährt Waka, dass die Aktion verweigert wurde, und macht ohne sie weiter.

Senden Sie Waka eine neue Nachricht, statt zu antworten, wird die offene Anfrage zurückgezogen und die Aktion läuft nicht. Waka liest stattdessen Ihre neue Nachricht. In einem Slack-Thread zählt nur eine Antwort, die Waka mit @ erwähnt, als neue Nachricht. Eine Antwort ohne @-Erwähnung in einem Thread, dem Waka folgt, lässt die Anfrage offen. Die Karte bleibt bestehen, und ihre Schaltflächen funktionieren weiterhin.

Eine Anfrage läuft nicht nach einer Zeit ab. Sie bleibt offen, bis Sie sie beantworten oder die Unterhaltung weiterführen.

## Grenzen

- Geplante Aufgaben laufen unbeaufsichtigt. Aktionen, die eine Freigabe brauchen, werden daher abgelehnt (außer kostenpflichtigen AIsa-Abfragen im vorab freigegebenen Budget der Aufgabe) und bitten Sie, sie im Chat auszuführen. Läufe, die eine Eingabe brauchen, stoppen auf dieselbe Weise.
- Ein geplanter Lauf kann seine eigene persönliche Aufgabe weiterhin ohne Freigabe abbrechen oder eine einmalige Aufgabe nach hinten verschieben (bis zu 3 Mal innerhalb von 7 Tagen, ohne ausdrückliches AIsa-Budget).
- Waka lehnt rohe codierte Nachrichten, Header oder Zugangsdaten in Freigabevorschauen ab. Geben Sie Empfänger und Inhalt ausdrücklich an.
- Bei 2 bis 20 ausgehenden Aktionen auf einem verbundenen Konto listet eine Freigabe jeden Eintrag in einer eigenen Zeile auf. Bei E-Mails können Sie vor dem Senden die Empfänger, Betreffzeilen und kurze Nachrichtenvorschauen prüfen. Haken Sie die zu sendenden Einträge im Web oder in Slack an oder tippen Sie in Telegram auf die nummerierten Schaltflächen. In WhatsApp und iMessage antworten Sie mit den Nummern, ALL oder NONE. Nur ausgewählte Einträge werden gesendet. Waka meldet übersprungene Einträge und Fehler. Eine Änderung der Liste erfordert eine neue Freigabe.
- Freigabe ist Zustimmung, keine Berechtigung. Eine freigegebene Aktion läuft weiterhin nur mit den Konten und Zugriffen, die Sie bereits haben.

## Häufige Irrtümer

- „Waka fragt vor jeder Änderung.“ Nur die oben aufgeführten Aktionen fragen nach. Andere Aktionen, etwa Dateien schreiben oder einen Entwurf in einem verbundenen Dienst speichern, laufen ohne Rückfrage.
- „Ein Kollege kann meine Anfrage freigeben.“ Nur die Person, die gefragt hat, kann sie beantworten.
- „Ich kann Waka sagen, dass er die Freigabe überspringen soll.“ Die Regeln sind fest. Eine Bitte im Chat schaltet sie nicht ab.
- „Meine geplante Aufgabe wartet, bis ich freigebe.“ Sie wird stattdessen abgelehnt. Fordern Sie die Aktion im Chat an.
