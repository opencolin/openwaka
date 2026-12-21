---
id: online-docs
title: Online-Docs
summary: Waka kann formatierte Online-Docs mit Diagrammen, Codeblöcken, Bildern, Anhängen zum Download, Versionsverlauf und PDF-Export veröffentlichen, finden, aktualisieren und löschen.
source: bfe228ff040b
---

## Überblick

Wenn Sie um ein Dokument bitten, kann Waka es als Online-Doc veröffentlichen: eine formatierte Seite mit eigenem Link, Inhaltsverzeichnis, Tabellen, Codeblöcken mit Syntaxhervorhebung, Mermaid-Diagrammen und Charts, Bildern und optionalen Dateianhängen zum Download. Waka antwortet mit dem Link im Chat. Jedes Mitglied Ihres Teams kann das Doc öffnen, und die erstellende Person oder ein Team-Admin kann es direkt aktualisieren oder öffentlich teilen.

Einen langen Bericht, eine Recherche oder Analyse veröffentlicht Waka auch ungefragt als Doc, in direkten Chats wie in Team-Chats, und hängt die Datendateien (etwa CSV oder Excel) an das Doc an, sofern Sie keine Datei verlangen. Ein neues Doc ist für alle Mitglieder Ihres Teams sichtbar.

Waka kann auch bestehende Team-Docs nach Titel finden, eine veröffentlichte Version in einen Entwurf im Workspace laden, um gezielte Änderungen vorzunehmen, und unter demselben Link eine neue Version veröffentlichen. Jedes Doc behält seine Versionen, kann als HTML heruntergeladen oder als PDF exportiert werden und steht auf der Seite Docs der Web-Konsole.

## Verfügbarkeit und Voraussetzungen

Angemeldete oder verknüpfte Mitglieder können in jeder Chat-App Docs veröffentlichen und exportieren. In verifizierten internen Chats können Team-Aufgaben Docs suchen und lesen, PDFs exportieren und Docs nur für das Team veröffentlichen. Sie dürfen interne Docs ohne persönlichen Eigentümer aktualisieren. Bei Docs von Mitgliedern muss die Person, die die Aufgabe erstellt hat, noch im Team sein und das Doc selbst erstellt haben oder Admin sein. Geplante Aufgaben können keine öffentlichen Docs aktualisieren.

Ein neues Doc ist nur für Teammitglieder sichtbar. Alle anderen werden gebeten, sich mit einem Teamkonto anzumelden. Die erstellende Person oder ein Team-Admin kann das öffentliche Teilen einschalten. Dann kann jede Person mit dem Link es ohne Anmeldung lesen und herunterladen, auch spätere Versionen. Das Ausschalten des öffentlichen Teilens blockiert neue Besuche, bereits heruntergeladene Kopien lassen sich aber nicht zurückrufen.

Beim gehosteten OpenWaka öffnen sich Team-Links und Slack-Vorschauen auf openwaka.com. Öffentliche Links öffnen sich ohne Sitzung auf openwaka.ai, auch wenn Sie auf der Hauptseite angemeldet sind. Um ein Doc zu verwalten oder ältere Versionen zu durchsuchen, öffnen Sie es auf der Seite Docs auf openwaka.com.

## Verwendung

- „Schreib das als Doc auf.“ Waka veröffentlicht es und antwortet mit dem Link.
- „Finde das Onboarding-Doc und ergänze einen Abschnitt zur Sicherheit.“ Waka findet das Doc, liest sein aktuelles Markdown in einen Entwurf im Workspace, bearbeitet es und veröffentlicht unter demselben Link eine neue Version. Ist das Doc öffentlich geteilt, bittet Waka Sie vor dem Veröffentlichen der Aktualisierung um Freigabe.
- „Füge die CSV-Daten als Anhang zum Download bei.“ Waka kann Workspace-Dateien mit der veröffentlichten Version bündeln, sodass Lesende sie direkt aus dem Doc herunterladen können.
- „Sende mir das Onboarding-Doc als PDF.“ Nennen Sie das Doc mit Link oder Titel. Sie können auch eine bestimmte Version anfordern. Passen mehrere Titel, fügen Sie den Link zum gewünschten Doc ein.
- „Lösche das Onboarding-Doc.“ Nur Ersteller und Team-Admins können das anfordern. Prüfen Sie den Titel. Nur Sie können bestätigen. Waka warnt, falls der öffentliche Link ungültig wird.
- Auf der Seite Docs durchsuchen Sie Docs, filtern nach Freigabe oder erstellender Person und sortieren nach Erstellungs- oder Aktualisierungsdatum.
- Öffnen Sie ein Doc, um seinen Link zu kopieren, es als HTML oder PDF herunterzuladen oder seinen Versionsverlauf zu durchsuchen.
- Wer das Doc erstellt hat oder Team-Admin ist, kann es auch teilen, ohne Linkänderung umbenennen, wiederherstellen oder löschen. Eine Wiederherstellung fügt eine neue Version hinzu, erhält den Verlauf und ist bei öffentlichen Docs sofort öffentlich. Das Löschen entfernt alle Versionen endgültig. Der Link wird sofort ungültig.

## Grenzen

- Geplante Aufgaben können keine Docs löschen. In Slack geht das nur per verifizierter Direktnachricht oder in internen Kanälen ohne private Prüfung. Slack Connect ist ausgeschlossen.
- Bei von Mitgliedern erstellten Docs kann nur die erstellende Person oder ein Team-Admin eine neue Version eines bestehenden Docs veröffentlichen. Die Aktualisierung eines Docs, das gerade öffentlich geteilt ist, wartet auf die Freigabe des anfragenden Mitglieds, weil jede Person mit dem Link die neue Version sofort sieht.
- Der Markdown-Quelltext darf bis zu 2 MB groß sein. Bilder können HTTPS-Links oder bis zu 32 lokale statische PNG-, JPEG- oder WebP-Dateien sein (zusammen 10 MB, jeweils bis 20 Millionen Pixel, keine Animation). Eine Version kann bis zu 16 Dateianhänge zum Download bündeln (zusammen 10 MB. Unveränderte Aktualisierungen verwenden die Anhänge der vorherigen Version weiter, sofern sie nicht ersetzt oder entfernt werden).
- Wenn Quelltext, Bilder und Anhänge unverändert bleiben, erzeugt das erneute Veröffentlichen keine doppelte Version.
- Ein PDF-Export kommt in WhatsApp, Telegram, iMessage und Slack als Datei an und im Web-Chat als Download-Link. In Slack setzen Auflisten, Lesen, Aktualisieren oder Exportieren eines bestehenden Docs eine verifizierte Direktnachricht, einen internen Raum oder einen aktivierten Slack-Connect-Kanal voraus. Der PDF-Export in Slack Connect setzt automatische Antworten voraus. Passt ein Titel auf mehr als ein Doc, fragt Waka, welches gemeint ist.
- Chat-Exporte nutzen das aktuelle Team. Um ein öffentliches Doc aus einem anderen Team herunterzuladen, öffnen Sie dessen Lese-Link.

## Häufige Irrtümer

- Aktivierte Slack-Connect-Kanäle können Team-Docs lesen. Berechtigte externe Teilnehmer können Team-Docs veröffentlichen und Docs ohne Mitglied als Ersteller überarbeiten. Sie erhalten keinen Konsolenzugriff. Im Vorschaumodus und in Slack-Räumen mit Gästen oder nicht verifizierten Teilnehmenden sendet Waka neue Doc-Links per Direktnachricht. Melden Sie sich mit Ihrem Teamkonto an, um sie in der Vorschau zu sehen. Die Freigabe der Slack-Prüfung macht die Docs für alle mit dem Link öffentlich und teilt sie im Thread aus der Vorschau. Ein separater Kanalbeitrag macht ein Team-Doc nicht öffentlich. Ändert sich ein Doc nach der Vorschau, postet Waka nichts und bittet per Direktnachricht um eine neue Prüfung. **Ablehnen** löscht nur unveränderte Entwürfe. Läuft die Prüfung nach 24 Stunden ab, entfernt Waka diese Entwürfe bei der nächsten Prüfung oder beim nächsten Klick auf eine Schaltfläche. Anderswo machen Sie Docs in der Web-App öffentlich.
- Das Umbenennen eines Docs ändert seinen Link nicht.
- Ein Doc ist keine Datei in Ihren Team- oder privaten Dateien. Es liegt auf der Seite Docs.
