---
id: scheduled-tasks
title: Geplante Aufgaben und Nachfassen
summary: Erinnerungen oder regelmäßige Berichte planen. Ergebnisse erscheinen standardmäßig im selben Chat. In Slack können Sie einen Kanal für neue Beiträge wählen.
source: e32284ce0291
---

## Überblick

Waka kann später eine gespeicherte Anweisung ausführen, etwa eine Erinnerung oder einen Wochenbericht. Ergebnisse erscheinen standardmäßig im selben Chat, Slack-Thread oder Direktchat. Sagen Sie in Slack zum Beispiel „Poste den Wochenbericht jeden Montag um 9 Uhr in #vertrieb“. Ein neuer Beitrag in diesem oder einem anderen Kanal, dem Waka beigetreten ist, erfordert immer die Freigabe als Teamaufgabe. Prüfen Sie vorher den Kanal.

Zeitpläne sind einmalig, wöchentlich (an gewählten Tagen oder jeden Tag), monatlich (Tag 1 bis 31; kürzere Monate nutzen ihren letzten Tag) oder alle N Minuten. Uhrzeiten richten sich nach Ihrer Zeitzone bei der Erstellung (Konto, sonst Team, sonst UTC).

Persönliche Aufgaben sind in Direktchats die Voreinstellung. Nur Sie sehen sie und sie dürfen Ihre privaten Dateien und Konten nutzen. In gemeinsamen Slack-Chats und iMessage-Gruppen sind Team-Aufgaben voreingestellt. Alle Mitglieder sehen sie und sie nutzen nur Teamressourcen. In verifizierten internen Chats können sie Kollegen suchen und [Team-Docs aktualisieren](online-docs.md).

Persönliche Aufgaben können den Chat fortsetzen oder separat laufen. Team-Aufgaben laufen immer separat. Ein separater Lauf beginnt mit der Anweisung, dem Aufgabengedächtnis und den letzten drei Ergebnissen. Auf der Seite „Geplante Aufgaben“ erstellte Aufgaben sind persönlich und laufen separat. Die Ergebnisse gehen an den Web-Chat oder auf Wunsch an Ihr verknüpftes WhatsApp-, Telegram- oder iMessage-Konto.

Interne Slack-Aufgaben können [Kanalnachrichten und Dateien zusammenfassen](channel-slack.md). Steht ein Bericht oder eine Antwort noch aus, kann Waka nachfassen und Ihnen den Zeitpunkt nennen.

## Verfügbarkeit und Voraussetzungen

Verfügbar im angemeldeten Web-Chat, in verknüpften WhatsApp-, Telegram- und iMessage-Chats, in Slack und auf der Seite Geplante Aufgaben der Web-App. Jeder Lauf zählt als normale Anfrage. In WhatsApp kann ein Ergebnis, das mehr als 24 Stunden nach Ihrer letzten Nachricht gesendet wird, warten, bis Sie wieder schreiben.

## Verwendung

- Erstellen: „Fasse jeden Werktag um 9 Uhr die gestern offenen Tickets zusammen.“ Waka zeigt die Details und speichert, nachdem Sie freigegeben haben.
- Auflisten: „Welche Aufgaben habe ich?“
- Ändern, pausieren oder starten Sie die Aufgabe im Chat erneut. Bitten Sie Waka in Slack etwa „Sende meinen Wochenbericht künftig an #vertrieb“. Nach der Freigabe bleiben Aufgabe und Verlauf erhalten. Das neue Ziel hat ein eigenes Aufgabengedächtnis. Waka muss dem Kanal angehören, bei privaten oder geteilten Kanälen auch Sie.
- Abbrechen: endgültig, nach Freigabe. Um vorerst zu stoppen, pausieren Sie. Verpasste Termine werden übersprungen.
- E-Mail: Wenn E-Mail auf der Installation eingerichtet ist, schickt Ihnen eine Aufgabe, die in den Web-Chat liefert, zusätzlich den Anfang jedes neuen Ergebnisses und einen Hinweis, wenn ein Lauf fehlschlägt. Siehe [E-Mails von Waka](email-notifications.md).
- Wenn Sie innerhalb einer Minute erneut auf „Jetzt ausführen“ klicken, zeigt Waka möglicherweise denselben Lauf und sein Ergebnis. Warten Sie eine Minute, bevor Sie es erneut versuchen. Der Tab „Läufe“ aktualisiert einen ausgewählten laufenden Vorgang bis zu zwei Minuten lang. Die Aufgabe muss noch aktiv sein und Sie müssen sie weiterhin verwalten dürfen.
- Wenn das Nutzungslimit erreicht ist, beendet Waka den Lauf und sendet einen Hinweis. Teilen Sie die Aufgabe in kleinere Schritte auf oder bitten Sie einen Admin, das Limit zu erhöhen.
- Schlägt die Zustellung in Telegram fehl, öffnen Sie im Verlauf die Chat-Apps. Verknüpfen Sie Ihr Konto bei Bedarf erneut. Fehlt der Bot, bitten Sie einen Admin um die Einrichtung.
- Unter „Läufe“ sehen Sie pro Lauf einen Status. Bei „Teilweise erledigt“ oder „Aufgabe blockiert“ steht in der Nachricht, was Waka nicht prüfen konnte.
- „CSV exportieren“ umfasst die letzten 50 Läufe und zusätzlich den ausgewählten Lauf, falls er älter ist. Im Web-Chat zeigt der Verlauf die Namen zugestellter Dateien einschließlich exportierter PDFs. Bei Slack und privaten Chats in anderen Apps erscheinen nur Status und Grund. Nachrichten und Dateinamen bleiben verborgen.
- Beim Ändern anderer Felder bleibt das Budget exakt erhalten. Sie können bis zu sechs Nachkommastellen in USD angeben. Eine Kopie einer zukünftigen einmaligen Aufgabe behält den ursprünglichen Zeitpunkt. Prüfen Sie bei der Zeitumstellung die angezeigte Zeitzone.

## Grenzen

- Persönliche Slack-Aufgaben erfordern eine verifizierte Direktnachricht. Mitglieder können Team-Aufgaben in verifizierten internen Kanälen, Gruppen-Direktnachrichten und aktivierten [Slack-Connect-Kanälen](channel-slack.md) planen. In Slack Connect erhält das Mitglied, das die Aufgabe erstellt hat, standardmäßig eine Vorschau per Direktnachricht. Sind externe Anfragen und automatische Beiträge aktiviert, können externe Teilnehmer nur in diesem Kanal Team-Aufgaben in der Zeitzone des Workspaces planen und verwalten. Die Umstellung auf Vorschau blockiert diese Beiträge, bis ein Mitglied eine Aufgabe anlegt oder das automatische Posten wieder aufgenommen wird. Pausierte oder nicht verifizierte externe Ziele blockieren die Zustellung.
- In einer vertrauenswürdigen iMessage-Gruppe können verknüpfte Mitglieder Team-Aufgaben planen, die an die Gruppe geliefert werden. Persönliche Aufgaben erfordern einen 1:1-Chat.
- Beim Erstellen aus dem Chat sind bis zu 30 aktive oder pausierte Aufgaben pro Mitglied in einem Team möglich.
- Wiederholung alle N Minuten: mindestens 10 Minuten (30 Minuten bei manchen selbst gehosteten Installationen), höchstens 31 Tage.
- Titel bis zu 60 Zeichen, Anweisungen bis zu 2.000.
- Ein Nachfassen wird nur dann ohne Freigabe gespeichert, wenn es persönlich und einmalig ist, für diesen Chat gilt, innerhalb von 7 Tagen fällig ist, kein eigenes AIsa-Datenbudget hat und Sie weniger als 5 aktive einmalige persönliche Aufgaben haben.
- Eine Aufgabe kann ein vorab freigegebenes AIsa-Datenbudget pro Lauf haben, das mit Ihrer Freigabe im Chat oder auf der Seite Geplante Aufgaben festgelegt wird. Kostenpflichtige AIsa-Abfragen innerhalb dieses Budgets laufen bei jedem geplanten Lauf automatisch. Das Erhöhen oder Aktivieren des Budgets, das Ändern der Anweisung, des Zeitplans oder der Sichtbarkeit einer Aufgabe oder das Fortsetzen im Chat erfordert Ihre Freigabe. Wird eine Team-Aufgabe wieder auf persönlich gestellt, müssen Sie außerdem die vollständige Anweisung angeben, damit Sie prüfen können, was in Ihrem Namen läuft.
- Ein Lauf kann keine Aufgaben erstellen und keine anderen Aktionen ausführen, die eine Freigabe brauchen. Er kann seine eigene persönliche Aufgabe abbrechen oder eine einmalige Aufgabe nach hinten verschieben (bis zu 3 Mal innerhalb von 7 Tagen nach der Erstellung, wenn die Aufgabe kein ausdrückliches positives AIsa-Datenbudget hat).
- Nur die Person, die sie erstellt hat, verwaltet eine persönliche Aufgabe. Jedes Mitglied kann eine Team-Aufgabe pausieren. Andere Änderungen brauchen die Person, die sie erstellt hat, oder einen Admin.
- Nur wer eine Aufgabe in WhatsApp, Telegram, iMessage oder Slack erstellt hat, kann ihre Anweisung ändern. In der Web-App können Sie diese Aufgaben weder verschieben noch sofort ausführen. In Slack können Sie eigene Slack-Teamaufgaben auf neue Beiträge in diesem oder einem anderen Kanal mit Waka umstellen. Externe dürfen das nur im bisherigen Kanal. Für Direktnachrichten oder eine andere App erstellen Sie dort eine neue Aufgabe und brechen die alte gesondert ab.

## Häufige Irrtümer

- Ein Lauf, der nichts zu berichten hat, sendet möglicherweise keine Nachricht. Schweigen ist kein Fehler.
- Ein Lauf, der etwas nicht prüfen konnte (eine Quelle ist ausgefallen, ein Konto ist abgelaufen), sagt, welche Prüfungen er nicht durchführen konnte. Er meldet das nie als „nichts geändert“.
- Waka denkt nicht von selbst daran, „später nachzusehen“, es sei denn, er hat ein Nachfassen geplant.
- Eine Antwort auf ein getrennt ausgeführtes Ergebnis setzt Ihren normalen Chat fort, der diesen Lauf nicht gesehen hat.
- Wenn Sie Ihre Zeitzone ändern, werden bestehende Aufgaben nicht verschoben.
