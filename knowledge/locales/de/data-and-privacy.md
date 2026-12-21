---
id: data-and-privacy
title: Daten und Datenschutz
summary: Was Teammitglieder und Admins in Waka sehen können, wie Teams und persönliche Bereiche getrennt bleiben, Telemetrie-Standards bei Eigenbetrieb und wie Sie Ihr Konto oder ein Team löschen.
source: 05b99d50ee1f
---

## Überblick

Jedes Team hat einen eigenen Bereich, jedes Mitglied einen privaten.

In [Slack](channel-slack.md)-Kanälen und Gruppennachrichten kann Waka standardmäßig frühere Nachrichten und Werkzeugergebnisse für Antworten an andere Teammitglieder im selben Thread nutzen. Beiträge und Freigabekarten in einem Slack-Thread sind dort sichtbar. In einem anderen Kanal oder Thread fügt Waka Ihren Namen hinzu, sofern er verfügbar ist. Nur Sie dürfen Ihre Anfragen freigeben. Beim Stummschalten bleibt der Verlauf erhalten. Waka fragt vor dem Weiterleiten Ihrer Antwort per Direktnachricht um Erlaubnis.

Nur für Sie, auch für Admins gesperrt:

- Ihr Verlauf in Einzelchats.
- Private Dateien, verbundene Konten, geplante Aufgaben und persönliches Gedächtnis. Letzteres nutzt Waka nur in Einzelchats.

Mit dem ganzen Team geteilt:

- Dateien, Skills, Konten, geplante Aufgaben und Gedächtnis des Teams. Waka kann das Team-Gedächtnis in jedem internen Chat lesen.
- Das Team teilt [Anweisungen für den Arbeitsbereich und Markenkit](personalization-and-brand-kit.md). Persönliche Wünsche gehören in einen privaten Chat.
- Neue Docs sind auch bei Slack-Prüfung teamintern. Veröffentlicht ein Autor oder Admin sie, etwa per Slack-Button, kann jeder mit dem Link sie lesen.
- Unter Mitglieder sehen Sie Name, E-Mail, Rolle, Beitrittsdatum und Verknüpfungen mit WhatsApp, Telegram oder iMessage (nur ja oder nein, nie Nummer oder Benutzername).
- In verifizierten internen Chats und geplanten Aufgaben zeigt das [Verzeichnis](team-members-and-roles.md) Namen, E-Mail-Adressen und Slack-IDs an, auch von Vollmitgliedern des Slack-Workspaces, die Waka noch nicht beigetreten sind.

## Verfügbarkeit und Voraussetzungen

Gilt für Web-Chat, WhatsApp, Telegram, iMessage und Slack. Damit Dateien und Gedächtnis über Sitzungen hinweg erhalten bleiben, muss Speicher eingerichtet sein.

Für den gehosteten Dienst gilt die Datenschutzerklärung auf openwaka.com. Bei Eigenbetrieb gilt die Ihres Betreibers. Er verantwortet Ihre Daten und muss externe Analyse- und Telemetrieexporte erst aktivieren.

Bei aktivierter Produktanalyse erfasst Waka pro Team die Nutzung von Funktionen, Freigaben, Zustellergebnisse und Zahlungsschritte. Diese Ereignisse enthalten Kategorien, Anzahlen und Zeitangaben, aber keine Chattexte, Dateinamen oder Zugangsdaten. Das Abschalten der Agentenprotokollierung allein deaktiviert die Produktanalyse nicht. Bei Sammelfreigaben zählt die Auswahl auch dann, wenn die Zustellung scheitert. Bei vertraulichen Notizen kann Waka Speicherort und Leserkreis bestätigen, ohne den Inhalt zu wiederholen.

Wenn Sie über eine Anzeige von Google oder Meta kommen, nennt der Hinweis die Plattform. Sie können die Erfolgsmessung ablehnen und Waka weiter nutzen. Wenn Sie zustimmen, kann Waka Ihre Registrierung, Ihr neues Abo und Ihre manuellen Guthabenkäufe bis zu 90 Tage lang dieser Anzeige zuordnen.

## Verwendung

- Lassen Sie Waka Privates in Ihren Dateien oder im persönlichen Gedächtnis speichern. Private Konten verbinden Sie unter Integrationen.
- Zum Teilen nutzen Sie Teamdateien oder das Team-Gedächtnis, veröffentlichen ein Doc oder lassen einen Admin ein Teamkonto hinzufügen.
- „Vergiss mein Berichtsformat.“ Das gilt überall, wo Waka diesen Eintrag nutzt.
- Brechen Sie Aufgaben ab oder löschen Sie eigene Docs (Admins dürfen alle löschen). Trennen Sie private Konten unter Integrationen oder mit Bestätigung im Chat. Lösen Sie Verknüpfungen mit WhatsApp, Telegram oder iMessage unter Chat-Apps.
- Ein Austritt im Profil oder die Entfernung durch einen Admin unter Mitglieder löst Ihre WhatsApp-, Telegram- und iMessage-Verknüpfungen für das Team.
- Nur Admins können Teams löschen. Wählen Sie unter Team „Team löschen“, geben Sie den Teamnamen ein und bestätigen Sie den zweiten Prüfschritt. Waka deinstalliert die Slack-App und entfernt reine Slack-Mitglieder, die nur diesem Team angehören.
- Wählen Sie im Profil „Konto löschen“, prüfen Sie die Folgen und bestätigen Sie den zweiten Schritt. Waka löscht Ihre privaten Chats, Dateien, Erinnerungen, Aufgaben, Verbindungen, offenen Slack-Prüfungen und unveränderten Doc-Entwürfe. Andere geteilte Docs, Skills und Gruppenchats bleiben mit anonymisierter Urheberschaft erhalten. Sind Sie das einzige Konsolenmitglied, wird das Team mitgelöscht, auch bei weiteren reinen Slack-Mitgliedern.
- Die Löschung gilt sofort und endgültig. Zur zweiten Verifizierung dient ein sechsstelliger E-Mail-Code, falls eingerichtet (außer bei reinen WhatsApp-Konten). Ohne E-Mail gilt Ihr Passwort, falls vorhanden. Sonst müssen Sie sich in den letzten 15 Minuten angemeldet haben und bei Kontolöschung zusätzlich DELETE eingeben.

## Grenzen

- Nach Entfernung, Austritt oder Kontolöschung behalten Teams Ihre E-Mail-Adresse in Kleinbuchstaben, um den automatischen Slack-Beitritt zu blockieren, bis Sie wieder aufgenommen werden oder das Team gelöscht wird.
- Wer Start-Guthaben erhielt, kann es nach Kontolöschung nicht erneut beziehen. Dafür bleibt nur ein unumkehrbares Merkmal der bestätigten E-Mail oder Anmeldung, keine Adresse oder Anmelde-ID.
- Admins haben keinen Zugriff auf Ihre privaten Dateien, Konten, Chats oder Ihr persönliches Gedächtnis.
- Nachrichten aus Slack-Kanälen können in anderen internen Chats oder geplanten Berichten erscheinen. Der Verlauf gilt nie als Freigabe.
- Die KI sieht die Namen der Absender in Slack. Die E-Mail-Adresse aus dem Profil sieht sie nur in Direktnachrichten zwischen zwei Personen und in Chats, die Waka als intern bestätigt hat.
- Slack-Kanäle nutzen nie persönliches Gedächtnis. Aktivierte [Slack-Connect-Kanäle](channel-slack.md) können Teamressourcen nutzen und das Team-Gedächtnis lesen und ändern.
- Geplante Team-Aufgaben laufen im Teamnamen ohne private Dateien oder Konten.
- Legen Sie im intern lesbaren Team-Gedächtnis keine privaten Daten ab.
- Das Trennen oder Verschieben eines WhatsApp-Kontos oder einer iMessage-Nummer löscht den Chatverlauf. Das Trennen von Slack löscht den gespeicherten Workspace-Zugriff.
- Als einziger Admin mit weiteren Konsolenmitgliedern müssen Sie vor der Kontolöschung unter Mitglieder einen Admin ernennen oder unter Team das Team löschen.
- Offene oder aktive Stripe-Abos (auch zum Periodenende gekündigte) und offene Pix-Upgrade-Rechnungen blockieren die Teamlöschung, auch per Kontolöschung. Kündigen Sie zuerst unter Abrechnung. Bei Stripe-Ausfall versuchen Sie es später erneut. Nach Bestätigung beendet Waka offene Checkout-Sitzungen und storniert offene Aufladerechnungen vor der erneuten Abo-Prüfung.
- Waka kann bereits an Slack, WhatsApp, Telegram oder iMessage gesendete Nachrichten und an externe Dienste des Betreibers übermittelte Telemetrie nicht löschen.
- Keine Passwörter im Chat. Verbinden Sie Konten unter Integrationen oder per privatem Chat-Link. Waka merkt sich keine Passwörter.

## Häufige Irrtümer

- „Admins sehen alles.“ Nein. Sie verwalten Teameinstellungen und gemeinsame Ressourcen.
- „Das Team sieht meinen Web-Chat.“ Nein. Es sieht nur Inhalte im Teambereich, im Team-Gedächtnis oder in geteilten Docs.
- „Beim Austritt verschwinden meine Teamdateien.“ Nein. Geteilte Dateien und Docs bleiben beim Team.
- „Teams teilen Daten.“ Nein. Dateien, Gedächtnis, Skills, Verbindungen und Chats bleiben je Team getrennt.
