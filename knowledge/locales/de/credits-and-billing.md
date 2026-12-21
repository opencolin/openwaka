---
id: credits-and-billing
title: Guthaben und Abrechnung
summary: Prüfen Sie Teamguthaben, Tarif und Verbrauch in der Abrechnung oder im Chat. Erfahren Sie, wer Details sieht, was Credits kostet und was bei null passiert.
source: 8b520c65d221
---

## Überblick

Ist die Abrechnung aktiviert, zahlt jedes Team aus einem gemeinsamen, vorausbezahlten Guthaben. Die Arbeit, die Waka für jede Person im Team erledigt, wird aus diesem Guthaben bezahlt, egal welche Chat-App sie nutzt.

Verbraucht wird das Guthaben durch:

- Die Arbeit des KI-Modells bei jeder Anfrage: jede Antwort, einschließlich der Schritte, die Waka dabei mit seinen Tools ausführt.
- Kostenpflichtige AIsa-Aufrufe (Daten, Bilder, Videos), zu den tatsächlichen Kosten.
- Läufe geplanter Aufgaben, persönlich und im Team, genauso wie eine Anfrage im Chat.

Eine Anfrage kostet mehr, wenn sie mehr Arbeit bedeutet, etwa bei langen Unterhaltungen, großen Dateien oder vielen Schritten. Nur das erste Team, das Sie erstellen, hat Anspruch auf ein Start-Guthaben. Es läuft nie ab und wird in vier Schritten freigeschaltet, standardmäßig insgesamt bis zu 25 US-Dollar:

- 2,50 US-Dollar zum Start.
- Weitere 10 US-Dollar, sobald das Team Slack verbindet.
- Weitere 2,50 US-Dollar, sobald ein Mitglied eine Chat-App verknüpft (WhatsApp, Telegram oder iMessage).
- Weitere 10 US-Dollar, sobald ein zweites Mitglied dem Team beitritt oder das Team einen kostenpflichtigen Tarif bucht.

Die Schritte können in beliebiger Reihenfolge freigeschaltet werden. Ein freigeschalteter Schritt bleibt erhalten, auch wenn Sie Slack oder die Chat-App später trennen oder das Mitglied das Team verlässt. Die Seite Abrechnung zeigt die noch offenen Schritte. Ihre Installation kann die Beträge ändern oder die Gutschrift abschalten. Spätere Teams starten mit null, auch wenn Sie das erste Team löschen oder Ihr Konto löschen und neu erstellen.

## Verfügbarkeit und Voraussetzungen

Auf openwaka.com ist die Abrechnung aktiv. Ist sie aus, wird die Nutzung des Arbeitsbereichs nicht gemessen. Sie müssen nichts aufladen. Die Seite Abrechnung und das Guthaben sind ausgeblendet. Andere Dienste können weiterhin Gebühren verlangen. Tarife, Aufladen und Rechnungen erfordern Onlinezahlungen (Stripe). Ohne Stripe sehen Sie den Kontostand und die Nutzung und der Betreiber fügt Guthaben hinzu.

So sehen Sie Ihr Guthaben:

- Das Kontomenü unten in der Seitenleiste zeigt das aktuelle Guthaben des Teams.
- Die Seite Abrechnung in den Einstellungen zeigt das Guthaben aufgeteilt in Übertragen, Tarif dieses Monats, Aufgeladen und Kostenlos, jeweils mit dem Zeitpunkt, an dem der Teil verfällt oder erneuert wird. Anhand der Nutzung der letzten 7 Tage schätzt sie, wann das Guthaben aufgebraucht ist.

Alle im Team können die Seite Abrechnung öffnen. Mitglieder sehen das Guthaben, den aktuellen Tarif mit seinem monatlichen Guthaben und dem Verlängerungs- oder Enddatum sowie die Schaltfläche Bei einem Admin anfragen. Admins wählen und ändern außerdem den Tarif, laden Guthaben auf, richten automatisches Aufladen ein und sehen Rechnungen.

## Verwendung

- Öffnen Sie in der Abrechnung neben Übersicht den Reiter Nutzung. Er zeigt den täglichen Verbrauch für 7, 30 oder 90 Tage oder den aktuellen Zyklus. Ohne laufenden Zyklus sehen Sie die letzten 30 Tage. Admins sehen die Teamnutzung nach Mitglied, geplanter Aufgabe und Kanal. Private Aufgaben anderer erscheinen zusammen ohne Titel. Mitglieder sehen nur ihre eigene Nutzung. Bei älteren Kosten kann der Aufgabenname fehlen.
- Fragen Sie Waka in jedem verifizierten internen Chat nach Guthaben, Tarif oder Verbrauch. Es gelten dieselben Zugriffsrechte. In gemeinsamen Chats bleiben alle privaten Aufgabennamen verborgen. In Slack Connect, Chats mit Gästen, ungeprüften Chats und geplanten Aufgaben ist die Abfrage nicht verfügbar. Bei null Credits öffnen Sie die Abrechnung.
- Tarife: Ein Team startet im Tarif Kostenlos. Ein Admin kann auf Team wechseln, das jeden Monat Guthaben hinzufügt. Die Seite Abrechnung listet die Tarifgrößen mit Preisen und monatlichem Guthaben auf. Die Preise gelten in US-Dollar, für Teams in Brasilien in brasilianischen Real.
- In einem Team im Tarif Kostenlos wird das Monatsguthaben, das Sie auf der Startseite oder der Seite Preise wählen, in der Abrechnung vorausgewählt, sofern es verfügbar ist. Ein Admin kann den lokalen Preis prüfen, die Auswahl ändern und das Upgrade bestätigen. Die Auswahl eines Monatsguthabens allein startet nie ein Abo.
- Beim Abschluss eines neuen Team-Abos kann ein Admin auf der Stripe-Zahlungsseite einen Aktionscode eingeben. Für Aufladungen und Tarifwechsel gelten keine Aktionscodes.
- Im Team-Test teilen sich alle das Guthaben des kleinsten Team-Tarifs. Eine Karte ist nicht erforderlich. Der Test verlängert sich nicht automatisch. Die Abrechnung zeigt das Restguthaben und das Enddatum. Auch bei einem früheren Upgrade gilt das ursprüngliche Ablaufdatum.
- Übertragung: Nicht genutztes Guthaben des Team-Tarifs wird einen Monat lang übertragen und verfällt dann.
- Waka verbraucht zuerst das Guthaben, das am frühesten abläuft, dann aufgeladenes und zuletzt kostenloses Guthaben.
- Größe ändern: Ein größerer Tarif beginnt sofort, anteilig für die verbleibenden Tage des Zyklus. Eine kleinere Größe beginnt mit der nächsten Verlängerung.
- Kündigen: Der Team-Tarif läuft bis zum Ende des Zeitraums weiter. Das Tarif-Guthaben und das übertragene Guthaben enden dann, aufgeladenes Guthaben bleibt. Die Änderung der Karte oder Zahlungsmethode und die Kündigung laufen über das Abrechnungsportal von Stripe.
- Mitglieder, bei denen es knapp wird, wählen Bei einem Admin anfragen. Waka sendet eine E-Mail an die Admins des Teams, die eine bestätigte E-Mail-Adresse haben. Jedes Mitglied kann alle 10 Minuten eine Anfrage senden.
- Um zwischen Verlängerungen Guthaben aufzuladen, lesen Sie Aufladen und automatisches Aufladen.

## Grenzen

- Bei null Credits pausiert Waka für das ganze Team. Neue Anfragen erhalten einen kurzen Hinweis statt einer Antwort: Admins erhalten einen Link zur Abrechnung, Mitglieder werden gebeten, einen Admin zu fragen. Eine Anfrage, die bereits läuft, stoppt bei ihrem nächsten Schritt.
- Liegt das Guthaben eines Teams bei 0,50 US-Dollar oder darunter und ist das automatische Aufladen per Karte aus, läuft für dieses Team nur eine Anfrage gleichzeitig. Eine zweite Anfrage, die gleichzeitig gestartet wird, bittet Sie, es erneut zu versuchen, sobald die laufende Anfrage beendet ist, oder Guthaben aufzuladen.
- Geplante Aufgaben, die fällig werden, während das Team kein Guthaben hat, werden übersprungen und nicht später ausgeführt. Die Person, die die Aufgabe erstellt hat, erhält eine Nachricht, dass sie nicht laufen konnte.
- Waka arbeitet wieder, sobald Guthaben aufgeladen wird.
- Solange eine Verlängerungsrechnung des Team-Tarifs unbezahlt ist, gewährt Waka nur eine begrenzte vorübergehende Kulanz (10 % des monatlichen Guthabens des Tarifs, höchstens 25 US-Dollar) für bis zu 7 Tage und zeigt auf der Seite Abrechnung ein Banner mit der Frist. Mit der Zahlung der Rechnung wird das übrige Tarif-Guthaben hinzugefügt und der volle Gültigkeitszeitraum wiederhergestellt. Bleibt sie unbezahlt, verfällt die nicht genutzte Kulanz. Bei einer teilweisen Erstattung oder einer Zahlungsanfechtung ist das verbleibende Guthaben aus dieser Rechnung auf seinen nicht erstatteten, nicht strittigen Anteil begrenzt. Bei einer vollständigen Erstattung, einer vollständigen Zahlungsanfechtung oder einer stornierten oder uneinbringlichen Rechnung entfällt das verbleibende Guthaben.
- Für die Bitte an einen Admin um Guthaben muss auf der Installation E-Mail eingerichtet sein und mindestens ein Admin eine bestätigte E-Mail-Adresse haben.
- Ein Team mit einem ausstehenden oder aktiven Stripe-Abonnement oder einer unbezahlten Pix-Upgrade-Rechnung kann nicht gelöscht werden (auch nicht über die Kontolöschung als einziger Admin), bis das Abonnement auf der Seite Abrechnung gekündigt ist. Siehe [Daten und Datenschutz](data-and-privacy.md).
- Standardmäßig pausiert Waka nach 15 Minuten Arbeit an einer Anfrage. Wählen Sie **Freigeben**, um fortzufahren, oder **Stoppen**, um die Anfrage zu beenden. Die Ausgabenlimits für Modellkosten pro Anfrage und pro Unterhaltung sind standardmäßig deaktiviert. Diese Einstellungen lassen sich ändern. Die Freigabe erhöht das Guthaben nicht und erlaubt keine kostenpflichtigen Abfragen. Siehe [Freigaben](approvals.md).

## Häufige Irrtümer

- „Jedes Mitglied hat eigenes Guthaben.“ Nein. Das Guthaben gehört dem Team, und die Anfragen aller Mitglieder werden daraus bezahlt.
- „Nur Chat-Nachrichten kosten Guthaben.“ Läufe geplanter Aufgaben und kostenpflichtige AIsa-Aufrufe verbrauchen ebenfalls Guthaben.
- „Mitglieder können Guthaben aufladen.“ Nur Admins ändern den Tarif oder laden Guthaben auf. Mitglieder können auf der Seite Abrechnung einen Admin fragen.
- „Waka kann für mich Guthaben aufladen.“ Nein. Guthaben lädt ein Admin auf der Seite Abrechnung auf.
