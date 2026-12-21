---
id: model-selection
title: Das Antwortmodell wählen
summary: Wählen Sie Ihr Modell, legen Sie Standards für das Team und Slack-Kanäle fest oder nutzen Sie !fast und !deep für eine einzelne Antwort.
source: 93d1fc8ffed3
---

## Überblick

Sie können ein Modell für den Alltag wählen und für einzelne Anfragen wechseln. Ein Admin legt das Modell des Arbeitsbereichs und die Modelle für `!fast` und `!deep` fest.

## Verfügbarkeit und Voraussetzungen

Die Befehle funktionieren im Webchat, in WhatsApp, Telegram, iMessage und Slack. Bei nur einem Modell ist der Bereich Modell schreibgeschützt. Die Befehle ändern dann nichts.

## Verwendung

- Öffnen Sie **Einstellungen → Team → Modell**. Wählen Sie **Ihr persönlicher Standard** oder übernehmen Sie mit **Arbeitsbereichsstandard** die Einstellung des Teams. Ihre Wahl gilt nur für Sie in diesem Team.
- Probieren Sie „!fast Fasse diese E-Mail zusammen“ oder „!deep Vergleiche beide Angebote“. Der Befehl kann überall als einzelnes Wort stehen. Im Webchat zeigt `!` die Modelle an.
- Admins können für jeden Befehl **Standardmodell verwenden** wählen, um das übliche Modell beizubehalten. Unter **Chat-Apps → Slack → Kanäle verwalten** können sie für jeden Kanal, dem Waka beigetreten ist, ein Modell festlegen, auch in Slack Connect. Das geht auch auf Anfrage mit Bestätigung im Webchat oder per Slack-Direktnachricht.

In einem geprüften internen Slack-Chat zeigt eine vorübergehende Reaktion ⚡ oder 🧠 an, dass Waka den Befehl anwendet. Die fertige Antwort nennt das Modell. In externen oder ungeprüften Chats bleiben diese Hinweise verborgen.

## Grenzen

Ein aktiver Befehl hat Vorrang. Dann folgen das Modell des Slack-Kanals, Ihr persönlicher Standard und der Arbeitsbereichsstandard. Geplante Aufgaben verwenden das Modell des Kanals oder des Arbeitsbereichs. In Slack Connect und in Chats mit Gästen oder ungeprüften Personen gelten weder Ihr persönlicher Standard noch `!deep`. Sie können weiterhin `!fast` verwenden.

Waka ignoriert Befehle in Code und zitierten Zeilen. Bei beiden Befehlen in einer Nachricht bleibt das übliche Modell aktiv.

## Häufige Irrtümer

Die nächste Anfrage verwendet wieder das übliche Modell. Die Befehle ändern keine gespeicherten Einstellungen.
