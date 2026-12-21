---
id: files-and-code
title: Dateien, Code und Medien
summary: Waka arbeitet mit Dateien im gemeinsamen Teambereich und in Ihrem privaten Bereich, führt Code aus, verarbeitet Dokumente und Medien, liest öffentliche Webseiten und sendet Dateien in den Chat.
source: 6055dcb6f242
---

## Überblick

Waka hält Dateien an zwei Orten:

- Teamdateien stehen in Direktchats, in verifizierten internen Slack-Räumen, in aktivierten [Slack-Connect-Kanälen](channel-slack.md) und bei Team-Aufgaben in diesen Chats zur Verfügung.
- Ihre privaten Dateien gehören Ihnen. Nur Ihre eigenen Chats und Ihre persönlichen geplanten Aufgaben können sie öffnen.

Waka arbeitet standardmäßig in Ihren privaten Dateien (in den Teamdateien bei einem internen Slack-Raum oder einer Team-Aufgabe) und hält Entwürfe getrennt von fertiger Arbeit.

In Slack-Connect-Räumen ohne Team-Zugriff, Räumen mit Gästen und Räumen, die Waka nicht verifizieren kann, sind Team- und private Dateien nicht verfügbar. Waka kann Skripte ausführen und Dateien in einem temporären Ordner erstellen. Für lange Berichte bitten Sie um ein neues Doc oder ein PDF. Prüfen Sie sie in Ihrer Slack-Direktnachricht, bevor Sie sie teilen. Das Freigeben eines Docs macht es für alle mit dem Link öffentlich.

Waka führt Befehle und Code, etwa Python-Skripte, in einer isolierten Sandbox aus, die dieselben Dateien sieht. Er hat Tools für Office-Dokumente, PDFs, Bilder, Audio und Video sowie Texterkennung (OCR) für Englisch und vereinfachtes Chinesisch. Waka kann auch Bilder (PNG, JPEG, GIF, WebP) und PDFs ansehen, auch solche, die Sie aus einer Chat-App senden.

Waka kann öffentliche Webseiten lesen und fertige Dateien an Ihren Chat zurücksenden.

## Verfügbarkeit und Voraussetzungen

Dateitools und das Lesen von Webseiten funktionieren in jeder Chat-App. Damit Dateien zwischen Sitzungen erhalten bleiben, muss auf Ihrer Installation Workspace-Speicher eingerichtet sein. Ohne ihn existieren Dateien nur für die Sitzung.

Anhänge können Sie im Web-Chat, in WhatsApp, Telegram, iMessage und Slack senden. Im Web-Chat hängen Sie Bilder oder Dateien mit der Büroklammer-Schaltfläche an, ziehen sie hinein oder fügen sie ein. Waka behält eine Kopie in Ihren privaten Dateien. In WhatsApp kann Waka einen gesendeten Anhang auch in Ihren privaten Dateien speichern und Sprachnachrichten transkribieren, in iMessage noch nicht.

## Verwendung

- „Finde die Kontakt-E-Mail in den Markdown-Notizen in meinem Projektordner.“
- „Mach aus dieser CSV ein Diagramm und sende es mir.“
- „Speichere die Meeting-Vorlage im Teamordner.“
- „Konvertiere diese Word-Datei in PDF.“
- „Lies den Text auf dieser eingescannten Seite.“
- „Fasse diese Seite zusammen“, mit einem öffentlichen Link.

## Grenzen

- Auf openwaka.com können die offenen Chats eines entfernten Mitglieds sofort keine Dateien mehr öffnen.
- Auf openwaka.com kann Waka Dateien nach Namen finden und in gängigen Textdateien bis etwa 250 KB pro Datei suchen. Grenzen Sie bei einem großen Ordner die Suche nach Unterordner, Dateiname oder Dateityp ein.
- Wenn Waka beim Beantworten einer Anfrage dieselbe Datei mehrmals sendet, erhalten Sie eine Kopie. Eine überarbeitete Datei kann unter demselben Namen folgen.
- Waka kann in Slack Dateien mit bis zu 100 MB pro Datei senden, im Web-Chat, in WhatsApp, Telegram und iMessage mit bis zu 25 MB pro Datei. Bei größeren Dateien können Sie Bilder komprimieren, die Daten aufteilen oder nur die Abschnitte teilen, die Sie ändern möchten. Im Web-Chat erhalten Sie einen Download-Link, den nur Sie öffnen können, und Bilder und Videos erscheinen auch in der Antwort. In den anderen Chats erhalten Sie einen Anhang. Dateien werden nie automatisch gesendet. Ein privater Download veröffentlicht kein Team-Doc. Bitten Sie bei Bedarf ausdrücklich um die Freigabe. Wurde eine frühere Kopie bearbeitet, hängen Sie das Original unter einem neuen Namen an.
- Das Lesen von Webseiten umfasst nur öffentliche HTTP- und HTTPS-Seiten, keine Seiten hinter einer Anmeldung. Lange Seiten werden nach etwa 50 KB abgeschnitten.
- Nur Team-Admins können die Skills des Teams ändern, obwohl sie bei den Teamdateien gespeichert sind.

## Häufige Irrtümer

- Teammitglieder können Ihre privaten Dateien nicht sehen, aber jedes Mitglied kann die Teamdateien sehen.
- Zwischendateien, die Waka außerhalb Ihrer privaten Dateien und der Teamdateien anlegt, bleiben nach der Sitzung nicht erhalten.
- Eine Webseite zu lesen ist keine Websuche.
- Dateien sind keine Online-Docs. Um eine formatierte Seite mit einem Link zu teilen, bitten Sie Waka, ein Doc zu schreiben.
