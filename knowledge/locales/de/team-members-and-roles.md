---
id: team-members-and-roles
title: Teammitglieder und Rollen
summary: Wie Personen einem Waka-Team per E-Mail-Einladung oder Einladungslink beitreten, was Admins und Mitglieder jeweils tun können und wie Sie Rollen ändern, Personen entfernen und das Team wechseln.
source: 75799c42520d
---

## Überblick

Ein Team ist die Gruppe von Personen, die sich einen Waka teilen: seine Skills, Team-Dateien, Teamverbindungen und das Team-Gedächtnis. Alle in einem Team haben eine von zwei Rollen:

- Admin: verwaltet das Team. Admins laden Personen ein und entfernen sie, ändern Rollen, bearbeiten die Team-Einstellungen, verbinden Slack, verwalten Team-Skills, verbundene Teamkonten und eigene MCP-Server und ändern, wenn die Abrechnung aktiv ist, den Tarif und laden Guthaben auf.
- Mitglied: nutzt Waka im Web-Chat und in den Chat-Apps, die es verknüpft, sieht die Mitgliederliste und die Team-Einstellungen, fügt eigene private verbundene Konten hinzu und verwaltet die eigenen geplanten Aufgaben.

Wer ein Team erstellt, ist dessen Admin. Ein Team behält immer mindestens einen Admin. In verifizierten Team-Chats kann Waka Ihnen sagen, ob Ihr Konto Admin oder Mitglied ist, und die aktuellen Team-Admins auflisten (Name und E-Mail-Adresse).

## Verfügbarkeit und Voraussetzungen

Alles Folgende geschieht im Bereich Einstellungen der Web-Konsole (das Zahnrad neben Ihrem Namen unten in der Seitenleiste): die Seite Mitglieder für Personen und Rollen, die Seite Team für Team-Einstellungen und die Übergabe der Admin-Rolle sowie Profil für Ihre eigenen Teams.

Ob Einladungen per E-Mail verschickt werden, hängt von der Installation ab. Ist E-Mail eingerichtet, erhält jede eingeladene Person eine E-Mail mit ihrem Link. Wenn nicht, erstellt Waka die Einladung trotzdem, und der Admin kopiert den Link und sendet ihn privat.

## Verwendung

- Per E-Mail einladen (Admins): Wählen Sie unter Mitglieder Personen einladen. Fügen Sie auf dem Tab E-Mail bis zu 20 Adressen auf einmal ein, getrennt durch Kommas, Leerzeichen oder Zeilenumbrüche, und wählen Sie Admin oder Mitglied. Jede Adresse erhält eine eigene Einladung.
- Einladungslink (Admins): Erstellen Sie auf dem Tab Einladungslink einen Link für das ganze Team. Alle mit einem Waka-Konto, die ihn öffnen, treten als Mitglied bei. Setzen Sie ihn zurück, wenn er öffentlich wird (der alte Link funktioniert sofort nicht mehr, wer schon beigetreten ist, bleibt) oder schalten Sie ihn aus. Das Entfernen eines Mitglieds oder das Verlassen des Teams schaltet den Einladungslink automatisch aus, damit die Person mit dem alten Link nicht wieder beitreten kann.
- Offene Einladungen (Admins): Der Tab Einladungen listet jede Einladung mit ihrer Rolle, der absendenden Person und dem Ablaufdatum auf. Sie können ihren Link kopieren, sie zurückziehen oder, wenn E-Mail eingerichtet ist, erneut senden. Verlässt ein Admin das Team, wird entfernt oder gibt die Admin-Rolle ab, werden seine offenen Einladungen automatisch abgebrochen. Auch das Entfernen eines Mitglieds oder das Verlassen des Teams bricht offene Einladungen ab, die an diese Person gerichtet sind.
- Annehmen: Öffnen Sie den Link. Sind Sie abgemeldet, melden Sie sich auf dieser Seite an oder erstellen ein Konto, und Sie werden hinzugefügt, wenn Sie zurückkehren. Eine E-Mail-Einladung funktioniert nur für die eingeladene Adresse. Sind Sie mit einem anderen Konto angemeldet, werden Sie gebeten zu wechseln. Sie können eine Einladung auch ablehnen.
- Rolle ändern (Admins): Wählen Sie unter Mitglieder in der Zeile der Person Admin oder Mitglied.
- Jemanden entfernen (Admins): Öffnen Sie das Menü der Zeile und bestätigen Sie. Die Person verliert den Zugriff auf das Team, und die WhatsApp-, Telegram- oder iMessage-Konten, die sie für dieses Team verknüpft hat, werden getrennt. Sie können sie später erneut einladen.
- Als Admin zurücktreten: Nutzen Sie auf der Seite Team die Option Admin-Rolle übertragen, um ein anderes Mitglied zum Admin zu machen. Sie selbst werden Mitglied.
- Ein Team verlassen: Wählen Sie unter Profil die Option Team verlassen. Um zurückzukehren, brauchen Sie eine neue Einladung, und Ihre WhatsApp-, Telegram- oder iMessage-Verknüpfungen für dieses Team werden entfernt.
- Mehrere Teams: Sie können mehr als einem Team angehören. Wechseln Sie mit dem Team-Menü oben in der Seitenleiste oder über die Liste Teams unter Profil. Wo die Installation mehrere Teams erlaubt (openwaka.com tut das), wählen Sie in diesem Menü Team erstellen, um Admin des neuen Teams zu werden. Das Erstellen ist möglich, solange Sie weniger Teams verwalten als das konfigurierte Limit (standardmäßig drei). Teams, denen Sie als normales Mitglied beitreten, zählen nicht mit. Jedes Team hat seinen eigenen Chat, seine eigenen Dateien, sein eigenes Gedächtnis und seine eigenen Einstellungen.

## Grenzen

- Ein Team kann bis zu 100 Mitglieder haben. Nur-Slack-Mitglieder (siehe unten) zählen nicht zu diesem Limit.
- Eine Installation, die Ihre Organisation betreibt, hat ein Team, sofern der Betreiber nicht mehrere Teams aktiviert. Dort erscheint Team erstellen nicht, und Personen treten dem einen Team per Einladung oder Einladungslink bei.
- Ein Einladungslink fügt Personen immer als Mitglieder hinzu. Nur eine E-Mail-Einladung kann jemanden direkt zum Admin machen.
- Der letzte Admin kann das Team nicht verlassen, nicht entfernt und nicht zum Mitglied gemacht werden. Übergeben Sie zuerst die Admin-Rolle. Das Löschen Ihres Waka-Kontos unter Profil folgt derselben Regel für alleinige Admins, wenn andere Konsolen-Mitglieder bleiben. Siehe [Daten und Datenschutz](data-and-privacy.md).
- Auf der Seite Mitglieder können Sie weder Ihre eigene Rolle ändern noch sich selbst entfernen. Nutzen Sie Admin-Rolle übertragen oder Team verlassen.
- Ist E-Mail eingerichtet, kann ein Team innerhalb von 24 Stunden bis zu 50 Einladungs-E-Mails senden, erneutes Versenden eingeschlossen. Der Einladungslink funktioniert darüber hinaus weiter.
- Nur-Slack-Mitglieder: Ein vollwertiges Mitglied des verbundenen Slack-Workspaces des Teams, das kein passendes Waka-Konto hat, wird mit der ersten Direktnachricht oder @-Erwähnung an Waka Teammitglied. Es wird unter Mitglieder mit einem Slack-Label angezeigt, kann sich nicht in der Web-Konsole anmelden und kann nicht zum Admin gemacht werden. Sobald es sich mit einem Konto anmeldet, dessen verifizierte E-Mail-Adresse zu seinem Slack-Profil passt, und dem Team beitritt, nutzt Waka dieses Konto in Slack.
- Nach einer Entfernung oder einem Austritt können Slack-Direktnachrichten und Erwähnungen die Mitgliedschaft nicht wiederherstellen. Bitten Sie einen Admin um eine neue Einladung und nehmen Sie sie mit einem Konto an, das zu Ihrer Slack-E-Mail-Adresse passt.

## Häufige Irrtümer

- „Admins können meine privaten Dateien lesen oder meine privaten Konten nutzen.“ Nein. Admin-Rechte gelten für Team-Einstellungen und gemeinsame Ressourcen, nicht für Ihre privaten Dateien, privaten verbundenen Konten oder Ihr persönliches Gedächtnis.
- „Mitglieder können die Team-Einstellungen nicht sehen.“ Sie können die Seite Team öffnen. Nur Admins können sie ändern.
- „Wenn ich ein Team verlasse, wird das Team gelöscht.“ Nein. Das Team und seine gemeinsamen Dateien bleiben für alle anderen bestehen. Nur ein Admin kann ein Team löschen, und zwar auf der Seite Team.
- „Wenn ich Slack trenne, werden Nur-Slack-Mitglieder entfernt.“ Nein. Sie bleiben im Team, bis ein Admin sie entfernt.
