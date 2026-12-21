---
id: approvals
title: Freigaben
summary: Einige Aktionen warten auf Ihre Freigabe, bevor Waka sie ausführt. Sie geben im Chat frei oder lehnen ab, und geplante Läufe geben nie von selbst frei.
source: c55d9fb1fde5
---

## Überblick

Bei bestimmten Aktionen wartet Waka auf Ihre Freigabe. Lehnen Sie ab, bleibt die Aktion aus. Diese Regeln lassen sich nicht umgehen.

Diese Aktionen warten auf Freigabe:

- Jede Slack-Direktnachricht, die Waka für Sie sendet, auch Antworten an Kollegen und Nachrichten an Sie selbst. Prüfen Sie Empfänger und Vorschau.
- Bei Änderungen am [Kommunikationsstil oder den Anweisungen](personalization-and-brand-kit.md) im Chat muss der anfragende Admin zustimmen.
- Verbundene Apps fragen vor dem Senden, Weiterleiten, Posten, Rundsenden, Einladen von Personen, Teilen von Zugriff, Anfordern von Zahlungen, Ausstellen von Steuerbelegen wie brasilianischen NF-e- oder NFS-e-Rechnungen oder vor zerstörerischen Aktionen. Auch Kalenderänderungen mit Teilnehmenden oder aktivierten Benachrichtigungen fragen nach.
- Das Trennen eines verbundenen Drittanbieter-Kontos im Chat. Die Freigabe nennt den Dienst, den Kontonamen und ob es ein persönliches oder ein Teamkonto ist.
- Auf einem eigenen MCP-Server jedes Tool, das der Server nicht als schreibgeschützt kennzeichnet.
- Das Erstellen geplanter Aufgaben. Ausgenommen ist ein einmaliger persönlicher Folgetermin in diesem Chat innerhalb von 7 Tagen ohne eigenes AIsa-Budget, wenn Sie weniger als 5 aktive Einzelaufgaben haben.
- Änderungen an Anweisung, Zeitplan, Sichtbarkeit oder Slack-Kanal im Chat, das Fortsetzen einer Aufgabe oder das Erhöhen oder Aktivieren des AIsa-Budgets. Pausieren, Umbenennen und Budgetsenkungen gehen ohne Freigabe.
- Das endgültige Abbrechen einer geplanten Aufgabe. Die Freigabe nennt die Aufgabe und ihren nächsten Lauf.
- Das Aktualisieren eines öffentlichen Docs. Waka zeigt das Doc und die Version. Der Link zeigt sofort die neue Version.
- Das Löschen jedes [Online-Docs](online-docs.md). Waka nennt den Titel und warnt, falls der öffentliche Link sofort ungültig wird.
- Kostenpflichtige Daten über 0,30 US-Dollar pro Anfrage (Standard) oder über dem Chat- oder Aufgabenbudget. Die Karte warnt, wenn die Kosten die Schätzung übersteigen können. Geben Sie einen Stapel frei, legen Sie ein Chatbudget für sieben Tage fest oder lehnen Sie ab. Änderungen am Chatbudget erfordern immer eine Freigabe.

Standardmäßig pausiert Waka nach 15 Minuten Arbeit. Wählen Sie **Freigeben**, um fortzufahren, oder **Stoppen**. Der Hinweis erscheint in der Antwortsprache des Teams oder, falls keine festgelegt ist, in Ihrer Kontosprache. Ausgabenlimits sind optional. Geplante Aufgaben stoppen ohne Rückfrage.

Waka bietet Tasten oder nummerierte Optionen an. Passen mehrere Konten, wählen Sie vor der Freigabe eines aus. Prüfen Sie Name und Kontotyp. Ein Wechsel oder erneutes Verbinden erfordert eine neue Freigabe.

## Verfügbarkeit und Voraussetzungen

In allen Chat-Apps kann nur die anfragende Person zustimmen oder ablehnen. Schaltflächen und Status folgen der Chat-Sprache. Bei einer offenen Anfrage genügt ein Wort wie ja, ok, abbrechen, 同意, 取消, sim oder não. Bei mehreren wählen Sie die passende Karte.

- Im Web-Chat finden Sie **Freigeben** und **Ablehnen** am Ende der Antwort. Auch Nummer, Beschriftung oder ein kurzes Ja oder Nein gelten. Nach der Wahl oder einer neuen Nachricht sind die Tasten gesperrt. Nach Verbindungsabbruch erscheinen sie bei der nächsten Prüfung offener Anfragen wieder.
- In WhatsApp tippen Sie auf eine Schaltfläche in Ihrer Sprache oder senden die Nummer der Option oder ein kurzes Ja oder Nein.
- iMessage zeigt immer eine nummerierte Liste ohne Schaltflächen.
- In Telegram antworten Sie nur über Ihr verknüpftes Konto im privaten Chat, per Schaltfläche unter der Nachricht oder per Wort. Alte Schaltflächen gelten nur für die alte Anfrage.
- In Slack entscheidet nur die anfragende Person, auch bei zugelassenen externen Teilnehmern. Erwähnen Sie bei einer getippten Entscheidung nur Waka. Wenn Sie bei einem Ja oder Nein weitere Personen erwähnen, bleibt die Anfrage offen. In [Slack Connect](channel-slack.md) gehen Antworten und neue Beiträge standardmäßig zur Prüfung per Direktnachricht an ein Mitglied, außer im Automatikmodus. Nur dieses Mitglied kann die Vorschau innerhalb von 24 Stunden bestätigen oder ablehnen. Die Freigabe sendet Entwurf und Dateien in den in der Vorschau genannten Thread oder Kanal und macht neue Docs für alle mit dem Link öffentlich. Geänderte Docs erfordern eine neue Prüfung. **Ablehnen** verwirft den Entwurf und unveränderte neue Docs.

## Verwendung

Lesen Sie die Anfrage und entscheiden Sie. Bei Ablehnung fährt Waka ohne die Aktion fort.

Ihre neue Anfrage zieht Ihre offene Freigabe zurück. In einem gemeinsamen Slack-Thread bleibt sie bei Nachrichten anderer offen. Wer Waka erwähnt, erhält privat den Hinweis, es nach Ihrer Antwort erneut zu versuchen. In einem Slack-Thread, dem Waka folgt, reicht „Kürze die E-Mail“ ohne @Waka. Nutzen Sie zur Freigabe die Schaltfläche oder schreiben Sie „@Waka ja“. Ein einfaches „Ja“, eine Erwähnung einer anderen Person oder Gruppe und `!mute` lassen die Karte offen. Weder `!stop` noch `!mute` erteilen eine Freigabe.

Ohne Antwort oder neue Nachricht bleibt die Anfrage offen. Es gibt kein Zeitlimit.

## Grenzen

- Geplante Aufgaben stoppen bei Rückfragen oder nötiger Freigabe. Fordern Sie die Aktion im Chat an. Bezahlte AIsa-Abfragen im vorab genehmigten Aufgabenbudget sind ausgenommen.
- Ein geplanter Lauf kann seine eigene persönliche Aufgabe weiterhin ohne Freigabe abbrechen oder eine einmalige Aufgabe nach hinten verschieben (bis zu 3 Mal innerhalb von 7 Tagen, ohne ausdrückliches AIsa-Budget).
- Waka lehnt rohe codierte Nachrichten, Header oder Zugangsdaten in Freigabevorschauen ab. Geben Sie Empfänger und Inhalt ausdrücklich an.
- Bei 2 bis 20 Aktionen pro Konto sehen Sie je eine Zeile, bei E-Mails Empfänger, Betreff und Vorschau. In Web und Slack ankreuzen, in Telegram Nummern antippen, in WhatsApp und iMessage mit Nummern, ALL oder NONE antworten. Nur die Auswahl wird gesendet. Waka meldet Ausfälle und übersprungene Einträge. Läuft die Anmeldung ab, stoppt der Versand. Änderungen brauchen eine neue Freigabe. Bei Einzel- und Sammelversand sehen Sie den ganzen Text, sofern er passt. Ist ein Auszug gekennzeichnet, fragen Sie vor der Freigabe bei Bedarf nach dem vollständigen Text.
- Ihre bestehenden Zugriffsrechte gelten auch nach der Freigabe.

## Häufige Irrtümer

- Entwürfe speichern und Dateien schreiben geht ohne Freigabe. Der Versand eines Entwurfs erfordert eine Freigabe.
- „Ein Kollege kann meine Anfrage freigeben.“ Nur die Person, die gefragt hat, kann sie beantworten.
- „Ich kann Waka sagen, dass er die Freigabe überspringen soll.“ Die Regeln sind fest. Eine Bitte im Chat schaltet sie nicht ab.
- „Meine geplante Aufgabe wartet, bis ich freigebe.“ Sie wird stattdessen abgelehnt. Fordern Sie die Aktion im Chat an.
