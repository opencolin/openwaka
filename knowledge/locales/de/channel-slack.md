---
id: channel-slack
title: Waka in Slack
summary: Slack verbinden (Team-Admins, Zu Slack hinzufügen) und Waka dort nutzen: Direktnachrichten und @-Erwähnungen, Threads, denen er 7 Tage folgt, seine Vorstellung in Kanälen und wer ihn nutzen kann.
source: abb171d80877
---

## Überblick

Vollwertige Mitglieder können Waka eine Direktnachricht senden, ihn in Kanälen, denen er beigetreten ist, mit @ erwähnen oder in Threads antworten, denen er folgt. Waka liest den Thread als Kontext und führt für jede Person eine eigene Sitzung.

Wenn Sie Waka außerhalb eines Threads mit @ erwähnen, kann Waka bis zu 20 Nachrichten aus den letzten 24 Stunden berücksichtigen. Auch in einem Thread können Sie Waka bitten, frühere Nachrichten oder andere Threads im selben Kanal zu lesen, sofern Slack dies zulässt.

In einem neuen Kanal stellt sich Waka in der Teamsprache vor (standardmäßig Englisch) und folgt dem Thread. Die Begrüßung ist kostenlos.

## Verfügbarkeit und Voraussetzungen

- Slack muss für Ihre Installation eingerichtet sein (auf openwaka.com ist es das). Andernfalls führt Chat-Apps es als nicht eingerichtet auf.
- Nur Team-Admins können Slack verbinden oder trennen, und sie brauchen in Slack die Berechtigung, Apps zu installieren. Mitglieder sehen den Verbindungsstatus.
- Ein Slack-Workspace wird mit einem Team verbunden und ein Team mit einem Workspace.
- Es gibt keinen Verknüpfungscode. Waka prüft Ihr Slack-Profil: Stimmt die verifizierte E-Mail-Adresse mit einem Konto im Team überein, nutzt Waka dieses Konto. Andernfalls entsteht bei einem vollwertigen Mitglied des Workspaces mit der ersten Direktnachricht oder @-Erwähnung eine Nur-Slack-Mitgliedschaft im Team.
- Die Vorstellungsnachricht setzt voraus, dass die Slack-App benachrichtigt wird, wenn sie einem Kanal beitritt (das Ereignis member_joined_channel). Apps, die über die Slack-App-Einrichtung von Waka erstellt wurden, tun das. Eine ältere App kann es in ihren Slack-App-Einstellungen aktivieren, ohne sie neu zu installieren.
- Die Slack-Agent-Funktionen (das Agent-Badge, Startvorschläge in Direktnachrichten, der Live-Status Arbeitet/Wartet und die native Stopp-Schaltfläche während einer Antwort) setzen voraus, dass in der Slack-App das Agent-Nachrichtenerlebnis von Slack (`agent_view`) und das Ereignis `agent_session_stopped` aktiviert sind. Ältere Slack-Apps ohne diese Einstellungen funktionieren weiterhin mit Direktnachrichten, @-Erwähnungen und verfolgten Threads.

## Verwendung

1. Verbinden (Admins): Bitten Sie Waka im Web-Chat, Slack zu verbinden (Waka zeigt direkt im Chat eine Verbinden-Schaltfläche), oder öffnen Sie Chat-Apps in der Web-Konsole, wählen Sie unter Team-Chat-Apps Zu Slack hinzufügen und geben Sie Waka in Slack innerhalb von 10 Minuten im selben Browser frei. Die Slack-Karte zeigt dann den verbundenen Workspace. Wer kein Admin ist, kann Waka fragen, wer die Team-Admins sind.
2. Laden Sie Waka in jeden Kanal ein, in dem Personen ihn mit @ erwähnen sollen, zum Beispiel mit /invite @Waka. Direktnachrichten funktionieren auch ohne das.
3. Senden Sie Waka eine Direktnachricht oder erwähnen Sie ihn mit @ in einem Kanal oder Thread. Chat öffnen auf der Slack-Karte springt zu Waka im Workspace. Ist in der Slack-App der Agent-Modus aktiviert, können Sie auch bei den Startvorschlägen in Direktnachrichten beginnen und mit der Stopp-Schaltfläche von Slack Ihre aktive Antwort in einem Thread abbrechen.
4. Waka folgt einem Thread 7 Tage nach seiner letzten Antwort, Datei, Begrüßung oder seinem letzten geplanten Ergebnis. Sie können dort ohne @-Erwähnung antworten. Waka antwortet auf Nachrichten, die für ihn gedacht sind, und bleibt still, wenn Personen miteinander sprechen.
5. In Kanälen mit Antwortprüfung finden Sie die Schaltflächen für Freigabe und Anmeldung in Ihren Direktnachrichten. Geplante Aufgaben, die Sie in Slack erstellen, werden im selben Thread oder in derselben Direktnachricht zugestellt.

Zum Trennen wählt ein Admin auf der Slack-Karte Trennen. Waka verlässt den Workspace und antwortet nicht mehr. Dasselbe passiert, wenn die App innerhalb von Slack entfernt wird. Fügen Sie sie demselben Workspace erneut hinzu, wird die Verbindung aktualisiert.

## Grenzen

- In einer verifizierten Direktnachricht kann Waka Ihre persönlichen Ressourcen und die Ressourcen des Teams nutzen. Verifizierte interne Kanäle und Gruppen-Direktnachrichten können Team-Dateien, Verbindungen, Aufgaben, Docs, MCP-Server und Team-Skills nutzen.
- Standardmäßig nutzen Slack-Connect-Räume sowie Räume mit Gästen oder nicht verifizierten Teilnehmenden temporäre Dateien. Prüfen Sie Entwürfe, Dateien und neue Docs innerhalb von 24 Stunden in Ihrer Direktnachricht. Das Veröffentlichen macht neue Docs für alle mit dem Link öffentlich. **Ablehnen** verwirft den Entwurf und die neuen Docs.
- Ein Workspace, der bereits mit einem anderen Waka-Team verbunden ist, muss dort zuerst getrennt werden. Brechen Sie in Slack ab oder verstreichen die 10 Minuten, wird nichts verbunden. Wählen Sie dann erneut Zu Slack hinzufügen.
- Antworten ohne @-Erwähnung erreichen Waka nur von vollwertigen Mitgliedern des Workspaces, die bereits im Team sind (ein passendes Konto oder eine frühere Direktnachricht oder @-Erwähnung). Bots, neue Absender und Nachrichten auf oberster Ebene ohne Erwähnung werden ohne Hinweis ignoriert.
- Läuft in diesem Thread bereits eine Antwort oder ist eine Freigabe oder Frage offen, wird eine Antwort ohne Erwähnung ignoriert, damit sie diese Anfrage nicht abbricht. Eine @-Erwähnung erreicht Waka weiterhin.
- Nur-Slack-Mitglieder können sich nicht in der Web-Konsole anmelden und haben keine Admin-Rolle. Sie haben kein persönliches Gedächtnis, können aber das Team- und Kanal-Gedächtnis nutzen. Sobald ein verifiziertes Web-Konto mit derselben E-Mail-Adresse im Team ist, nutzt Waka dieses Konto, einschließlich seines persönlichen Gedächtnisses.
- Gäste brauchen eine verifizierte Slack-E-Mail-Adresse, die zu einem Teamkonto passt. Andere Gäste werden nicht Mitglied.
- Wo Slack-Connect-Berechtigungen verfügbar sind, können Admins externe Kanäle pausieren oder ihnen Team-Ressourcen freigeben. Antworten in Threads und geplante Beiträge gehen standardmäßig zur Prüfung in die Direktnachricht und können auf automatisch gestellt werden.
- Mit **+ Extern** werden Antworten direkt im Thread gesendet. Externe Teilnehmer können Team-Tools, Integrationen und Guthaben nutzen, ihre eigenen Aktionen freigeben, Docs veröffentlichen, das Team- und Kanal-Gedächtnis aktualisieren und Team-Aufgaben verwalten. Persönliche Integrationen, Dateien und das Gedächtnis bleiben in Direktnachrichten. Sie erhalten keinen Team-Platz und keinen Konsolen-Login.
- Waka erklärt Zugriffsbeschränkungen standardmäßig privat. Sind öffentliche Hinweise aktiviert, erhält die erste abgelehnte @-Erwähnung eine öffentliche Antwort im Thread. In den nächsten 10 Minuten sieht nur der Absender jeden weiteren Hinweis in diesem Thread. Hinweise starten oder verlängern nie die Thread-Verfolgung.
- Die Vorstellungsnachricht wird einmal gepostet, und zwar nur, wenn Waka selbst hinzugefügt wird. Andere Personen, die beitreten, Direktnachrichten und Gruppen-Direktnachrichten lösen nichts aus, und ein fehlgeschlagener Beitrag wird nicht erneut versucht.

## Häufige Irrtümer

- „Jedes Mitglied muss Waka zu Slack hinzufügen.“ Nein. Ein Admin verbindet den Workspace für das ganze Team, und es gibt keinen Verknüpfungscode.
- „Waka reagiert auf jede Nachricht im Kanal.“ Nein. Er sieht nur Kanäle, in denen er ist, und antwortet nur auf Direktnachrichten, @-Erwähnungen und Antworten in Threads, denen er folgt.
- „Alle im Thread teilen meine Sitzung.“ Nein. Verlauf und ausstehende Freigaben bleiben bei jeder Person.
- „Wenn ich Slack trenne, werden Nur-Slack-Mitglieder entfernt.“ Nein. Sie bleiben im Team.
- „Keine Vorstellungsnachricht heißt, Waka ist kaputt.“ Nicht unbedingt. Möglicherweise ist die Slack-App nicht so eingerichtet, dass sie beim Kanalbeitritt benachrichtigt wird. Direktnachrichten und @-Erwähnungen funktionieren trotzdem.
