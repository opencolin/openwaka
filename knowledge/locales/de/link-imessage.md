---
id: link-imessage
title: iMessage verknüpfen
summary: Verknüpfen Sie Ihre Telefonnummer unter Chat-Apps, um in der Nachrichten-App privat mit Waka zu chatten, Freigaben per Textantwort zu beantworten und Dateien zurückzuerhalten.
source: d0438cb9dc53
---

## Überblick

Mit der iMessage-Verknüpfung haben Sie in der Nachrichten-App einen privaten Eins-zu-eins-Chat mit dem Waka Ihres Teams. Sie schreiben an die Waka-Nummer Ihrer Installation, und Waka antwortet im selben Chat. Der Chat nutzt dieselben Skills, Dateien und Verbindungen wie der Web-Chat, und Waka kann Dateien zurücksenden. Bei manchen Installationen funktioniert dieselbe Nummer auch über RCS oder SMS, sodass auch Android-Handys sie nutzen können. Bei anderen antwortet Waka nur auf iMessage, also auf blaue Sprechblasen. Fragen Sie dazu Ihren Admin.

## Verfügbarkeit und Voraussetzungen

- Verwendet Ihr Waka-Konto eine E-Mail-Adresse, bestätigen Sie sie vor dem Verknüpfen.
- iMessage ist verfügbar, sobald es für Ihre Installation eingerichtet ist. Andernfalls führt Chat-Apps es als nicht eingerichtet auf.
- Bei manchen Installationen zeigt Chat-Apps keine Waka-Nummer. Dann nennt Ihnen Ihr Admin die Nummer, an die Sie schreiben, und muss Sie vorher auf seiner Seite hinzufügen. Bis dahin kann Waka Ihnen nicht antworten.
- Sie brauchen ein Handy, das Nachrichten an die Waka-Nummer senden kann. Waka verknüpft den Absender des Codes: Ihre Telefonnummer oder die E-Mail-Adresse Ihrer Apple-ID, wenn die Nachrichten-App von ihr aus sendet.

## Verwendung

- Verknüpfen: Wählen Sie unter Chat-Apps iMessage verknüpfen. Sie erhalten einen Code wie IMSG-7K2M-Q9XD-4T6W-8HPN. Er funktioniert einmal und läuft nach 10 Minuten ab. Senden Sie ihn an die Waka-Nummer: Wählen Sie Nachrichten-App öffnen, scannen Sie den QR-Code mit Ihrem Handy oder tippen Sie den Code in eine neue Nachricht an die angezeigte Nummer. Zeigt Chat-Apps nur den Code, senden Sie ihn per iMessage an die Nummer, die Sie von Ihrem Admin erhalten haben.
- Waka nennt das Team und bittet Sie um Bestätigung. Antworten Sie mit JA (oder YES), um die Nummer zu verknüpfen, oder mit NEIN (oder NO), um abzubrechen. Bis Sie mit JA antworten, wird nichts verknüpft. Danach begrüßt Waka Sie mit dem Namen Ihres Teams, ein paar Beispielen zum Ausprobieren und den bereits für Sie oder Ihr Team verbundenen Tools, in der Antwortsprache des Teams oder, falls keine eingestellt ist, in der Sprache Ihres Kontos.
- Nach der Verknüpfung zeigt Chat-Apps die verknüpfte Nummer oder E-Mail-Adresse und Chat öffnen, was die Nachrichten-App mit der Waka-Nummer öffnet. Hat Ihnen Ihr Admin die Nummer gegeben, fehlt Chat öffnen.
- Nachrichten laufen in dem Team des Mitglieds, das den Verknüpfungscode angefordert hat.
- Freigaben und Fragen kommen als nummerierte Optionen an, weil iMessage keine Schaltflächen hat. Antworten Sie mit der Nummer oder einem kurzen Bestätigungs- oder Abbruchwort. Bei einer Liste von Einträgen antworten Sie mit Nummern wie 1,3 oder mit ALL oder NONE.
- Senden Sie Fotos und Dateien wie jede andere Nachricht. Waka liest sie im selben Chat.
- Dateien, die Waka sendet, und PDFs veröffentlichter Docs kommen als Anhänge an.
- Wenn Sie Waka in diesem Chat bitten, eine Aufgabe zu planen, kommen ihre Ergebnisse hierher zurück.
- Verknüpfung aufheben unter Chat-Apps. Das Aufheben der Verknüpfung löscht den Verlauf dieses Chats mit Waka.

## Grenzen

- Ihr verknüpfter Chat ist ein Eins-zu-eins-Chat. Auf Installationen mit Linq kann Waka auch an einem iMessage-Gruppenchat teilnehmen und antwortet dort, wenn jemand seinen Namen nennt oder ihm antwortet. Eine Gruppe beginnt im Nur-Gruppen-Modus ohne Teamdaten, bis ein verknüpftes Mitglied „Waka, trust this group“ schreibt. Siehe [Wer Waka nutzen kann](who-can-use-waka.md). Auf anderen Installationen ignoriert Waka Gruppenchats.
- Eine Nummer gehört immer nur einem Mitglied. Verknüpfen Sie sie für ein anderes Team, wechselt sie dorthin, sobald Sie mit JA antworten. Der bisherige Unterhaltungsverlauf wird nicht mitgenommen.
- In einem Eins-zu-eins-Chat erhält eine nicht verknüpfte Nummer einmal am Tag eine kurze Antwort mit dem Hinweis auf Chat-Apps, und es läuft keine Anfrage. Wo Ihr Admin die Nummer weitergibt, erhält eine Nummer, die er nicht hinzugefügt hat, gar keine Antwort.
- Ändert Ihre Installation ihre Waka-Nummer oder ihre iMessage-Einrichtung, zeigt Chat-Apps iMessage als nicht verbunden an, bis Sie Waka über die neue Einrichtung schreiben. Diese Nachricht verbindet Sie ohne neuen Code wieder. Aufgaben, die im alten Chat geplant wurden, stoppen. Bitten Sie Waka erneut darum.
- Nach fünf falschen Verknüpfungscodes innerhalb einer Stunde nimmt Waka eine Stunde lang keine Codes mehr von dieser Nummer an.
- Anhänge, die Sie senden, werden nicht in Ihren privaten Dateien gespeichert, und Sprachnachrichten werden nicht transkribiert.
- Aus dem iMessage-Chat können Sie kein Konto verbinden, etwa E-Mail oder ein CRM. Verbinden Sie es auf der Seite Integrationen und fragen Sie dann erneut.
- Mit iMessage können Sie sich nicht in der Web-Konsole anmelden.
- Waka kann HEIC-Fotos noch nicht öffnen, das Format, in dem eine iPhone-Kamera meist speichert. Senden Sie stattdessen einen Screenshot oder ein JPEG.
- Dateien, die Waka sendet, sind auf jeweils 25 MB begrenzt.
- Waka sendet die Antwort, sobald sie fertig ist. Wenn Sie während der Bearbeitung Details ergänzen, kann Waka sie in der laufenden Antwort berücksichtigen.
- Antworten sind kurz und vermeiden Tabellen. Fett- und Kursivschrift erscheinen in iMessage, über SMS kommt eine Antwort als reiner Text an. SMS ist nicht Ende-zu-Ende-verschlüsselt.

## Häufige Irrtümer

- „Wenn ich den Code sende, ist meine Nummer verknüpft.“ Nicht allein dadurch. Waka bittet Sie, das Team zu bestätigen, und erst Ihr JA verknüpft die Nummer.
- „Ich brauche ein iPhone.“ Das hängt von Ihrer Installation ab. Bei manchen erreichen Handys ohne iMessage dieselbe Nummer über RCS oder SMS. Fragen Sie Ihren Admin.
- „Wenn ich iMessage verknüpfe, bekomme ich ein neues Team.“ Nein. Nachrichten laufen in dem Team des Mitglieds, das den Verknüpfungscode angefordert hat.
- „Mein Web-Chat und iMessage teilen sich einen Verlauf.“ Nein. Jede App führt ihre eigene Unterhaltung. Dateien und Gedächtnis gelten übergreifend.
