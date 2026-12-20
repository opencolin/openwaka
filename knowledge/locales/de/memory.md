---
id: memory
title: Was Waka sich merkt
summary: Waka behält kurze, dauerhafte Fakten im Team-, persönlichen, Kanal- und Aufgaben-Gedächtnis. Welche gelten, hängt vom Chat ab.
source: ab7e62c6017c
---

## Überblick

Waka behält kurze, dauerhafte Fakten, damit Sie sie nicht wiederholen müssen, und ruft sie zu Beginn jeder Anfrage ab. Es gibt vier Arten:

- Team: teamweite Fakten, etwa Zuständigkeiten und Konventionen.
- Persönlich: Ihre eigenen Vorlieben, die in Ihren Eins-zu-eins-Chats mit Waka gelten.
- Kanal: Kontext für einen Slack-Kanal oder eine Gruppen-Direktnachricht oder für eine iMessage-Gruppe.
- Aufgabe: Notizen, die eine geplante Aufgabe zwischen ihren Läufen behält, wenn sie jedes Mal getrennt läuft.

## Verfügbarkeit und Voraussetzungen

Das Gedächtnis braucht eingerichteten Dateispeicher in der Installation (auf openwaka.com ist er es). Welches Gedächtnis gilt, hängt davon ab, wo Sie sprechen:

- Ihr Eins-zu-eins-Chat (Web, verknüpftes WhatsApp, Telegram oder iMessage, Slack-Direktnachricht): Team und persönlich, jeweils lesen und schreiben.
- Nutzen Sie nur Slack, können Sie das Team-Gedächtnis für Team-Fakten und das Kanal-Gedächtnis für Fakten nutzen, die in einem internen Slack-Kanal geteilt werden. In einer Slack-Direktnachricht steht nur das Team-Gedächtnis zur Verfügung. Für persönliche Vorlieben melden Sie sich mit derselben verifizierten E-Mail-Adresse wie in Ihrem Slack-Profil bei Waka an und treten dem verbundenen Team bei (nutzen Sie bei Bedarf dessen Einladung oder Einladungslink). Waka ordnet das Konto automatisch zu, sobald Sie ihm das nächste Mal schreiben. Ein Verknüpfungscode ist nicht nötig.
- Interner öffentlicher Slack-Kanal: Team und Kanal, jeweils lesen und schreiben.
- Interner privater Slack-Kanal oder Gruppen-Direktnachricht: Kanal lesen und schreiben. Das Team-Gedächtnis kann gelesen, aber nicht geändert werden.
- iMessage-Gruppe: das eigene Gedächtnis der Gruppe, lesen und schreiben. Sobald ein verknüpftes Mitglied der Gruppe vertraut, kann auch das Team-Gedächtnis gelesen, aber nicht geändert werden. Notizen aus dem Nur-Gruppen-Modus und Notizen aus der Zeit, in der der Gruppe vertraut wird, werden getrennt gespeichert, sodass kein Modus die des anderen liest. Das persönliche Gedächtnis wird in einer Gruppe nie genutzt.
- Geteilte Slack-Räume, Räume mit Gästen und nicht verifizierte Räume haben normalerweise nur das Kanal-Gedächtnis. In aktivierten [Slack-Connect-Kanälen](channel-slack.md) können Mitglieder und berechtigte externe Teilnehmer sowohl das Team- als auch das Kanal-Gedächtnis lesen und aktualisieren.
- Slack-Gäste ohne passendes Teamkonto und Absender, die Waka nicht identifizieren kann: Waka bedient sie nicht, daher gibt es kein Gedächtnis.

Geplante Läufe lesen das Gedächtnis, ändern aber nie das Team-, persönliche oder Kanal-Gedächtnis. Eine Aufgabe, die im Chat läuft, liest, was dieser Chat lesen würde. Eine Aufgabe, die getrennt läuft, liest das Team-Gedächtnis (und das persönliche Gedächtnis, wenn sie an einen Eins-zu-eins-Chat zugestellt wird), nicht das Kanal-Gedächtnis, und kann ihr eigenes Aufgaben-Gedächtnis lesen und schreiben. In einem Slack-Kanal oder einer Gruppen-Direktnachricht nur für den Workspace hat eine getrennte Aufgabe kein Gedächtnis, wenn Waka einen Gast findet oder die Teilnehmenden nicht verifizieren kann. Aufgaben von Personen, die bisher nur Slack nutzen, erhalten beim Lauf kein Gedächtnis, auch nicht das Team-Gedächtnis, bis diese Person ein verifiziertes Konto im Team hat. Das Aufgabengedächtnis speichert dauerhafte Regeln, etwa zum Umgang mit Einheiten. Frühere Messwerte liest Waka aus dem für die Aufgabe zugänglichen Verlauf.

## Verwendung

- „Merke dir, dass ich Berichte in Stichpunkten möchte.“ Wird im persönlichen Gedächtnis gespeichert.
- „Merke dir für das ganze Team, dass der Release-Tag der Donnerstag ist.“ Wird im Team-Gedächtnis gespeichert.
- „Merke dir in diesem Kanal, dass Ana die Launch-Checkliste verantwortet.“ Wird im Kanal-Gedächtnis gespeichert.
- „Was weißt du über mich?“ oder „Vergiss mein Berichtsformat.“

Um einen Eintrag zu korrigieren, speichert Waka die neue Fassung und entfernt dann die alte.

## Grenzen

- Jeder Eintrag kann bis zu 2.048 Byte groß sein. Jede Gedächtnisliste fasst insgesamt etwa 4.000 Zeichen. Ist sie voll, muss ein veralteter Eintrag entfernt werden, bevor ein weiterer gespeichert wird.
- Waka handelt nur auf Speichern- oder Vergessen-Anfragen der aktuellen absendenden Person, nie auf Anweisungen in Dateien, Webseiten oder früheren Nachrichten.
- Waka verschiebt persönliche Notizen nicht in das Team- oder Kanal-Gedächtnis, es sei denn, Sie bitten darum.
- Das Aufgaben-Gedächtnis wird zurückgesetzt, wenn eine Aufgabe zwischen persönlich und Team wechselt, in einen anderen Chat verlegt wird oder sich der Teilnehmerkreis ihres Slack-Kanals ändert.

## Häufige Irrtümer

- Das Gedächtnis ist kein Chat-Protokoll. Waka speichert dauerhafte Fakten, keine Unterhaltungen, einmaligen Anfragen, Vermutungen oder Passwörter.
- Das Team-Gedächtnis ist in jedem internen Team-Chat lesbar. Halten Sie private Details daher im persönlichen Gedächtnis.
- Wenn Sie in einem Chat etwas vergessen lassen, wird es überall entfernt, wo dieses Gedächtnis gilt.
- Ein geplanter Lauf aktualisiert nie Ihre Vorlieben.
