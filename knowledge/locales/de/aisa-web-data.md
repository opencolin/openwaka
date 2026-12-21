---
id: aisa-web-data
title: Aktuelle Webdaten und kostenpflichtige AIsa-Aufrufe
summary: Waka sucht selbst im Web und nutzt kostenpflichtige AIsa-Aufrufe für Live-Daten zu Unternehmen, Preisen, Social Media und Finanzen und zum Erstellen von Bildern und Videos, mit Preis vorab.
source: eb031a8bb28f
---

## Überblick

Waka kann selbst im öffentlichen Web suchen und öffentliche Seiten lesen. Für tiefere oder strukturierte Informationen nutzt er AIsa, einen eingebauten Katalog kostenpflichtiger Live-Datendienste: Nachrichten, Wetter, Produkte, Preise und Marktplätze, Unternehmen und Personen, SEO, Finanzen und Aktien sowie Social Media. AIsa bietet außerdem kostenpflichtige Dienste zum Erstellen von Inhalten, etwa Bilder und kurze Videos. Waka zitiert Quellen genau und sagt, was er nicht prüfen konnte.

Bei mehreren Abfragen zeigt Waka für jede einzelne, was der Dienst gefunden hat und wo sich das Ergebnis nicht bestätigen lässt. Ein leeres Ergebnis bedeutet, dass der Dienst die Abfrage abgeschlossen und keine Treffer gefunden hat. Schlagen einzelne Abfragen fehl, bleiben die übrigen Ergebnisse verfügbar. Waka gibt an, welche Abfragen Sie nach einer Korrektur der Eingabe, nach Wiederherstellung des Zugriffs, mit neuem Guthaben oder nach Ablauf einer vorübergehenden Anfragebegrenzung wiederholen können. Liefert der Dienst widersprüchliche Antworten zu einer Abfrage oder fehlt ihr Status, zählt der Angebotspreis zum Budget. Die tatsächlichen Kosten bleiben unbestätigt. Waka sperrt einen erneuten kostenpflichtigen Versuch im selben Chat oder im selben geplanten Lauf mit Budget.

## Verfügbarkeit und Voraussetzungen

AIsa ist eingebaut: Niemand muss ein Konto verbinden. Es funktioniert nur, wenn für die Installation ein AIsa-Schlüssel eingerichtet ist. Ohne ihn kann Waka weiterhin im Web suchen und einen öffentlichen Link lesen, den Sie senden, aber die Daten- und Erstellungsdienste von AIsa nicht nutzen.

Einen Datendienst finden, lesen, was er braucht, und eine Kostenschätzung einholen ist kostenlos. Eine Abfrage auszuführen kostet pro Aufruf. Wo die Abrechnung aktiviert ist, werden die Kosten vom gemeinsamen Guthaben des Teams abgezogen.

## Verwendung

Stellen Sie Ihre Frage in einfachen Worten, zum Beispiel „Was sind aktuell die meistverkauften Stehpulte bei Amazon?“. Waka findet einen passenden Datendienst, prüft seine genauen Eingaben, holt eine Kostenschätzung für die geplanten Aufrufe ein und führt sie dann aus. Waka wählt den kleinsten Aufruf, der die Frage beantworten kann.

Kleine Abfragen laufen, ohne Sie zu unterbrechen. Waka bittet vorher um Ihre Freigabe, wenn ein neuer Stapel die Gesamtsumme Ihrer Anfrage über das automatische Limit (standardmäßig 0,30 US-Dollar) heben würde. Diese Summe schließt frühere Stapel derselben Anfrage ein. Die Karte zeigt die geschätzte Summe für den neuen Stapel und eine Vorschau auf bis zu fünf Abfragen mit Angaben wie Domains oder Beispiel-Stichwörtern. Bei größeren Stapeln zeigt sie außerdem, wie viele weitere Abfragen Sie freigeben würden. Nur das Mitglied, das gefragt hat, kann freigeben.

Wählen Sie **Freigeben** nur für diesen Stapel, **Bis US$1 freigeben** (oder den angezeigten Betrag) für ein Gesamtbudget oder **Ablehnen**. Sie können auch einen bestimmten Betrag bis 100 US-Dollar nennen, etwa „Nutze für diese Recherche ein Budget von 3 Dollar.“ Bestätigen Sie den Betrag auf der Karte.

Das Budget gilt sieben Tage lang nur für Sie in dieser Unterhaltung oder diesem Slack-Thread. Es schließt frühere Ausgaben und ausstehende Abfragen ein. Innerhalb dieses Budgets gelten die Standardlimits nicht mehr. Würden die nächsten Abfragen das verbleibende Budget übersteigen, zeigt Waka den bereits verbrauchten Betrag an und fragt erneut. Eine Änderung des Budgets behält frühere Abbuchungen bei. Geplante Aufgaben haben eigene Budgets.

## Grenzen

- Waka kann nur Aufrufe ausführen, die er in derselben Anfrage veranschlagt hat, mit genau denselben Eingaben. Schlägt eine neue Preisanfrage für dieselbe Abfrage fehl, muss Waka vor der Ausführung erneut einen Preis einholen.
- Ein Stapel enthält höchstens 20 Aufrufe.
- Gibt es für eine Abfrage keine Preisobergrenze, warnt die Freigabekarte vor möglichen Mehrkosten, auch bei einer Schätzung von null.
- Geplante Aufgaben können Freigaben nicht sofort beantworten. Standardmäßig wird eine Abfrage, die den Lauf über 0,30 US-Dollar bringen würde, in einem geplanten Lauf abgelehnt, es sei denn, Sie geben beim Erstellen oder Bearbeiten der Aufgabe vorab ein AIsa-Datenbudget pro Lauf frei. Ein Budget von 0,00 US-Dollar für die Aufgabe blockiert kostenpflichtige oder unbegrenzte Abfragen.
- Ist die Abrechnung aktiv, lehnt Waka eine Abfrage ab, deren Kostenschätzung höher ist als das verbleibende Guthaben des Teams, und sagt Ihnen, dass das Team nicht genug Guthaben hat. Erreicht das Guthaben null, kann Waka keine Anfragen mehr annehmen, bis Guthaben aufgeladen wird. Admins erhalten einen Link zur Seite Abrechnung, andere Mitglieder werden gebeten, sich an einen Admin zu wenden.
- Läuft ein kostenpflichtiger Aufruf in ein Zeitlimit, kann er trotzdem gelaufen und abgebucht worden sein. Im Chat und in geplanten Läufen mit Budget blockiert Waka eine Wiederholung desselben Aufrufs mit Zeitüberschreitung und pausiert weitere kostenpflichtige Aufrufe nach zwei unbegrenzten Stapeln mit Zeitüberschreitung im selben Lauf.
- Lehnt ein Dienst eine Abfrage oder eine Preisanfrage ab, kann Waka den Grund nennen, sofern der Dienst eine Erklärung liefert, die Waka weitergeben darf. Andernfalls teilt Waka Ihnen mit, was sich nicht prüfen ließ.

## Häufige Irrtümer

- „Jede Webabfrage ist ein kostenpflichtiger AIsa-Aufruf.“ Normale Websuchen und das Lesen eines öffentlichen Links nutzen AIsa nicht. Daten- und Erstellungsaufrufe von AIsa schon.
- „Waka kann die Freigabe überspringen, wenn ich es sage.“ Freigaben über den Limits sind für die Person, die gefragt hat, immer nötig.
- „Eine Kostenschätzung ist ein fester Preis.“ Sie ist nur ein Schätzwert.
- „AIsa braucht ein verbundenes Konto.“ Es braucht nur den Schlüssel der Installation, keine Verbindung pro Mitglied.
