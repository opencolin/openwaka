---
id: web-chat
title: Web-Chat
summary: Chatten Sie mit Waka auf der Seite Chat: eine private Unterhaltung pro Team, gestreamte Antworten, anklickbare Freigaben, private Downloads und Verbindungskarten für WhatsApp, Telegram und Slack.
source: 68c443e7bd00
---

## Überblick

Die Seite Chat der Waka-Web-Konsole ist eine private Eins-zu-eins-Unterhaltung zwischen Ihnen und dem Waka Ihres Teams. Sie nutzt dieselben Skills, Dateien und Verbindungen wie WhatsApp, Telegram, iMessage und Slack. Antworten erscheinen laufend, während Waka sie schreibt, und die Ergebnisse geplanter Aufgaben, die Sie hier erstellt haben, erscheinen in derselben Unterhaltung.

## Verfügbarkeit und Voraussetzungen

- Der Web-Chat braucht keine Einrichtung. Er funktioniert, sobald Sie angemeldet sind, und die Seite Chat ist die Seite, auf der sich die Konsole nach der Anmeldung öffnet.
- Sie haben eine Unterhaltung pro Team. Wenn Sie in der Konsole das Team wechseln, öffnet sich die Unterhaltung dieses Teams.

## Verwendung

Geben Sie `!` ein, um die [Antwortbefehle](model-selection.md) mit ihren Modellen anzuzeigen. Klicken Sie auf einen Befehl oder wählen Sie ihn mit den Pfeiltasten und Enter oder Tab. Esc schließt das Menü. Erkannte Befehle erscheinen bei der Eingabe und in der gesendeten Nachricht hervorgehoben.

- Öffnen Sie Chat und tippen Sie Ihre Anfrage. In einer neuen, leeren Unterhaltung beginnt Waka mit einer kurzen Vorstellung in Ihrer Sprache: ein paar Dinge, die er mit den Skills und Verbindungen Ihres Teams tun kann, und welche Chat-Apps verfügbar sind. Diese erste Antwort zählt als normale Anfrage.
- Bis Sie Ihre erste Nachricht senden, stehen über dem Nachrichtenfeld einige fertige Playbook-Karten. Klicken Sie auf eine, um ihre Anfrage ins Feld zu übernehmen, passen Sie sie bei Bedarf an und senden Sie sie. Alle Skills durchsuchen öffnet die Seite Skills.
- Tippen Sie / am Anfang des Nachrichtenfelds, um einen Skill nach Namen auszuwählen. Der Skill-Name wird in Ihrer Nachricht hervorgehoben. Auf der Seite Skills öffnet Im Chat ausprobieren den Chat mit der Beispielanfrage dieses Skills, die Sie nur noch senden müssen.
- Freigaben und Fragen erscheinen als Schaltflächen unter der Antwort von Waka. Klicken Sie auf eine, tippen Sie ihre Nummer oder Beschriftung, oder antworten Sie für die aktive Freigabe mit einem kurzen Bestätigungs- oder Abbruchwort in Ihrer Sprache (siehe [Freigaben](approvals.md)). Die Schaltflächen werden gesperrt, sobald Sie gewählt haben oder die Unterhaltung weitergegangen ist. Aufforderungen, sich bei einem verbundenen Dienst anzumelden oder WhatsApp, Telegram oder Slack zu verbinden (für Admins), erscheinen im Chat als Link oder Schaltflächenkarte.
- Um Waka Bilder oder Dateien zu senden, klicken Sie auf die Büroklammer, ziehen Sie sie auf das Nachrichtenfeld oder fügen Sie einen Screenshot ein. Jede Datei wird sofort hochgeladen. Senden Sie, sobald sie bereit sind, mit oder ohne Text. Ihre Bilder und Videos erscheinen in Ihrer Nachricht, andere Dateien als Links, die nur Sie öffnen können.
- Stoppen Sie eine Antwort mit Stopp, solange sie läuft.
- Wird die Antwort unterbrochen, zum Beispiel durch eine abgebrochene Verbindung, zeigt die Seite „Arbeitet noch…“ und prüft bis zu 30 Minuten lang weiter, ob die Antwort da ist. Sie können in der Zwischenzeit eine weitere Nachricht senden.
- Dateien, die Waka sendet, kommen als Download-Link an, den nur Sie öffnen können. Bilder (PNG, JPEG, GIF, WebP) und Videos (MP4, WebM, MOV) erscheinen auch in der Antwort: Klicken Sie auf ein Bild oder auf die Schaltfläche zum Vergrößern bei einem Video, um es größer anzuzeigen. Andere Dateien, auch SVG, zeigen vor dem Link ein Symbol für ihren Typ und erhalten am Ende der Antwort eine Karte mit Dateiname und Dateityp; ein Klick auf eines von beiden lädt sie herunter.
- Ein Link auf ein [Online-Doc](online-docs.md), den Waka sendet, zeigt vor dem Link das Doc-Symbol und erhält am Ende der Antwort eine Karte; ein Klick auf eines von beiden öffnet das Doc in einem neuen Tab.
- Jede Datei und jedes Doc erhält genau eine Karte, in der Reihenfolge der ersten Erwähnung in der Antwort, egal wie oft sie verlinkt sind. Die Karten erscheinen, sobald die Antwort fertig ist.
- E-Mail-Adressen in einer Antwort werden beim Anklicken kopiert, mit einem kurzen Hinweis „Kopiert“. Sie öffnen keine Mail-App.
- Unter jeder fertigen Antwort kopiert „Kopieren“ die ganze Antwort als Markdown. Antworten, die um eine Freigabe oder eine Anmeldung bitten, haben diese Schaltfläche nicht.
- Über dem Nachrichtenfeld kann ein Hinweis auf Chat-Apps zeigen, die Ihr Team anbietet und die Sie noch nicht verknüpft haben. Sie können ihn ausblenden.

## Grenzen

- Eine Nachricht kann bis zu 10 Dateien mit jeweils höchstens 25 MB enthalten. Sie können Sprachaufnahmen anhängen, aber Waka transkribiert sie im Web-Chat nicht. Wenn eine Sprachnachricht transkribiert werden soll, senden Sie sie über WhatsApp, die einzige Chat-App, in der Waka Sprachnachrichten transkribiert.
- Wenn ein Upload fehlschlägt, versuchen Sie es erneut oder entfernen Sie die Datei vor dem Senden. Entfernen Sie zu große Dateien. Wenn Sie mehr als 10 Dateien auswählen, prüfen Sie vor dem Fortfahren, welche übersprungen wurden. Waka kann lange Dateinamen kürzen. Erneute Versuche nutzen denselben Upload. Entfernen Sie eine unfertige Datei, wird temporärer Platz frei. Wurde die gespeicherte Kopie geändert, benennen Sie das Original vor dem erneuten Anhängen um.
- Scheitert der Versand, während Sie schon weiterschreiben, bleiben der bisherige Text und alle Anhänge zusammen über dem Eingabefeld. Senden oder leeren Sie den neuen Entwurf und wählen Sie „Entwurf wiederherstellen“. Beim Verlassen des Chats gehen ungesendete Entwürfe verloren.
- Dateien, die Waka sendet, sind auf jeweils 25 MB begrenzt.
- Stopp gilt für die gesendete Nachricht. Klicken Sie sehr früh, versucht Waka den Abbruch beim Start kurz erneut. Eine fast fertige Antwort kann trotzdem ankommen.
- Antworten stellen Markdown dar, auch Tabellen.

## Häufige Irrtümer

- „Mein Web-Chat und WhatsApp teilen sich einen Verlauf.“ Nein. Jede App führt ihre eigene Unterhaltung. Dateien und Gedächtnis gelten übergreifend.
- „Zwei Browser-Tabs ergeben zwei Unterhaltungen.“ Beide Tabs zeigen dieselbe Unterhaltung. Wenn Sie während der Bearbeitung Details ergänzen, kann Waka sie in der laufenden Antwort berücksichtigen.
