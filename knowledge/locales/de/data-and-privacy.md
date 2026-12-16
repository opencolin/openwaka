---
id: data-and-privacy
title: Daten und Datenschutz
summary: Was Teammitglieder und Admins in Waka sehen können, wie Teams und persönliche Bereiche getrennt bleiben, Telemetrie-Standards bei Eigenbetrieb und wie Sie Ihr Konto oder ein Team löschen.
source: da2b9a63275b
---

## Überblick

Waka führt für jedes Mitglied einen persönlichen Bereich und für das Team einen gemeinsamen Bereich und hält jedes Team von allen anderen Teams getrennt.

Privat für Sie (Teammitglieder und Admins können es nicht öffnen):

- Ihre Unterhaltungen und ausstehenden Freigaben in jeder App. Alle in einem Slack-Kanal sehen veröffentlichte Antworten. Prüfen Sie in geteilten Kanälen, ob Antworten automatisch gepostet werden oder zuerst zur Prüfung in Ihre Direktnachricht gehen.
- Ihre privaten Dateien.
- Ihre privaten verbundenen Konten.
- Ihr persönliches Gedächtnis, das Waka nur in Ihren Einzelchats verwendet.
- Ihre persönlichen geplanten Aufgaben.

Mit dem ganzen Team geteilt:

- Teamdateien, Team-Skills und verbundene Teamkonten.
- Das Team-Gedächtnis, das Waka in jedem internen Team-Chat lesen kann.
- Geplante Team-Aufgaben.
- Jedes Doc startet nur für das Team, auch während der Prüfung in Slack. Jede Person mit dem Link kann es lesen, nachdem die erstellende Person oder ein Admin es öffentlich gemacht hat, auch über die Freigabe-Schaltfläche in Slack.
- Die Seite Mitglieder: Name, E-Mail, Rolle und Beitrittsdatum jedes Mitglieds sowie ob es WhatsApp, Telegram oder iMessage verknüpft hat (nur ja oder nein, nie die Nummer oder der Benutzername).

## Verfügbarkeit und Voraussetzungen

Diese Regeln gelten im Web-Chat, in WhatsApp, Telegram, iMessage und Slack. Damit Dateien und Gedächtnis zwischen Sitzungen erhalten bleiben, muss auf Ihrer Installation Speicher eingerichtet sein.

Der gehostete Dienst auf openwaka.com unterliegt seiner Datenschutzerklärung, die auf der Website verlinkt ist. Betreibt Ihre Organisation eine eigene Installation, sind externe Analysen und Telemetrie-Exporte standardmäßig aus, bis die Administration dieser Installation sie einrichtet. Die Administration ist dann unter ihrer eigenen Datenschutzerklärung für Ihre Daten verantwortlich.

## Verwendung

- Etwas privat halten: Bitten Sie Waka, es in Ihren privaten Dateien oder Ihrem persönlichen Gedächtnis zu speichern, oder verbinden Sie auf der Seite Integrationen ein privates Konto.
- Etwas teilen: Bitten Sie Waka, es in den Teamdateien oder im Team-Gedächtnis zu speichern, es als Doc zu veröffentlichen, oder lassen Sie einen Admin ein Teamkonto hinzufügen.
- Einen Gedächtniseintrag vergessen: „Vergiss mein Berichtsformat.“ Das Entfernen in einem Chat entfernt es überall, wo dieses Gedächtnis gilt.
- Anderes entfernen: Brechen Sie geplante Aufgaben ab, löschen Sie Docs, die Sie erstellt haben (Admins können jedes Doc löschen), trennen Sie private Konten auf der Seite Integrationen oder aus dem Chat (mit Ihrer Bestätigung) und heben Sie die Verknüpfung von WhatsApp, Telegram oder iMessage auf der Seite Chat-Apps auf.
- Ein Team verlassen Sie im Profil. Ein Admin kann Sie auch unter Mitglieder entfernen. In beiden Fällen werden Ihre WhatsApp-, Telegram- und iMessage-Verknüpfungen für dieses Team entfernt.
- Ein Team löschen (nur Admins): Wählen Sie auf der Seite Team die Option Team löschen, geben Sie den Namen des Teams ein und schließen Sie die zweite Verifizierung ab. Dadurch wird eine verbundene Slack-App deinstalliert, und Nur-Slack-Mitglieder, die ausschließlich zu diesem Team gehören, werden bereinigt.
- Ihr Konto löschen: Wählen Sie im Profil Konto löschen, prüfen Sie die Zusammenfassung der Auswirkungen und schließen Sie die zweite Verifizierung ab. In Teams, die bestehen bleiben, werden Ihre privaten Chats, Dateien, Ihr Gedächtnis, Ihre Aufgaben, Verbindungen, ausstehenden Slack-Prüfungen und nicht freigegebenen Docs gelöscht. Andere geteilte Docs, Skills und Gruppenchats bleiben, wobei Ihre Urheberschaft anonymisiert wird. Teams, in denen Sie das einzige Konsolenmitglied sind (Einzelteams oder einziger Admin mit ausschließlich Nur-Slack-Mitgliedern), werden mit Ihrem Konto gelöscht.
- Die Löschung erfolgt sofort und ist endgültig. Die zweite Verifizierung nutzt einen 6-stelligen E-Mail-Code, wenn E-Mail eingerichtet ist (außer bei reinen WhatsApp-Konten), Ihr Passwort, wenn E-Mail nicht eingerichtet ist und Sie eines haben, oder andernfalls eine Anmeldung in den letzten 15 Minuten (bei der Kontolöschung verlangt dieser dritte Weg zusätzlich die Eingabe von DELETE).

## Grenzen

- Nach Entfernung, Austritt oder Kontolöschung behalten Teams Ihre E-Mail-Adresse in Kleinbuchstaben, um den automatischen Slack-Beitritt zu blockieren, bis Sie wieder aufgenommen werden oder das Team gelöscht wird.
- Hat Ihr Konto ein Start-Guthaben erhalten, behält Waka nach der Kontolöschung kryptografische Digests mit Schlüssel (aus Ihrer bestätigten E-Mail-Adresse oder Ihrer OAuth-Anmeldung), um wiederholte Ansprüche zu erkennen. Klartext-E-Mail-Adressen oder Anbieter-IDs werden nicht gespeichert.
- Team-Admins verwalten das Team, nicht Ihren privaten Bereich. Sie können Ihre privaten Dateien, Konten, Ihr persönliches Gedächtnis und Ihre Unterhaltungen nicht öffnen.
- Alle im Slack-Kanal sehen Ihre Beiträge dort. Waka kann frühere Nachrichten und Threads desselben Kanals als Kontext lesen. Der Verlauf gilt nie als Genehmigung. Nutzen Sie für private Anfragen eine Direktnachricht.
- Slack-Kanäle nutzen nie das persönliche Gedächtnis. Aktivierte [Slack-Connect-Kanäle](channel-slack.md) können Team-Ressourcen nutzen, auch zum Lesen und Aktualisieren des Team-Gedächtnisses.
- Geplante Team-Aufgaben laufen als das Team und greifen nie auf persönliche Dateien oder Konten zu.
- Das Team-Gedächtnis ist in jedem internen Team-Chat lesbar. Halten Sie private Angaben daher daraus fern.
- Wird die Verknüpfung eines WhatsApp-Kontos oder einer iMessage-Nummer aufgehoben oder verschoben, wird der gespeicherte Chatverlauf gelöscht. Das Trennen von Slack löscht den gespeicherten Zugriff auf den Slack-Workspace.
- Einzige Admins von Teams mit anderen Konsolenmitgliedern können ihr Konto nicht löschen, bis sie unter Mitglieder ein anderes Mitglied zum Admin ernennen oder auf der Seite Team das Team löschen.
- Das Löschen eines Teams (oder eines Kontos, das ein Einzelteam löscht) ist blockiert, solange ein ausstehendes oder aktives Stripe-Abonnement (auch mit Kündigung zum Periodenende) oder eine unbezahlte Pix-Upgrade-Rechnung besteht. Kündigen Sie zuerst auf der Seite Abrechnung. Ist Stripe nicht erreichbar, versuchen Sie es später erneut. Eine bestätigte Löschung lässt offene Checkout-Sitzungen verfallen und storniert unbezahlte Rechnungen für das Aufladen, bevor die Abonnements erneut geprüft werden.
- Nachrichten, die bereits an Slack, WhatsApp, Telegram oder iMessage gesendet wurden, und Telemetrie, die an vom Betreiber eingerichtete externe Dienste weitergeleitet wurde, kann Waka nicht rückwirkend löschen.
- Senden Sie keine Passwörter im Chat. Verbinden Sie Konten auf der Seite Integrationen oder über private Chat-Links. Waka speichert nie Passwörter im Gedächtnis.

## Häufige Irrtümer

- „Ein Admin kann alles sehen.“ Nein. Admin-Rechte umfassen nur Teameinstellungen und gemeinsame Ressourcen.
- „Mein Web-Chat ist für mein Team sichtbar.“ Nein. Die Unterhaltung jedes Mitglieds ist privat. Geteilt wird nur, was im Teambereich, im Team-Gedächtnis oder in einem Doc gespeichert ist.
- „Wenn ich ein Team verlasse, werden meine Inhalte in den Teamdateien gelöscht.“ Nein. Geteilte Dateien und Docs bleiben beim Team.
- „Daten eines Teams können in einem anderen auftauchen.“ Nein. Jedes Team hat eigene Dateien, ein eigenes Gedächtnis, eigene Skills, Verbindungen und Unterhaltungen, auch wenn Sie mehreren Teams angehören.
