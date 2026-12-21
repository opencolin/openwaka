---
id: skills
title: Skills
summary: Skills sind schriftliche Abläufe, die Waka beibringen, wie eine bestimmte Art von Arbeit geht, von Office-Dateien und Recherche-Berichten bis zu den eigenen Workflows Ihres Teams.
source: 7a587b164435
---

## Überblick

Ein Skill ist ein kurzer schriftlicher Ablauf, mit optionalen Skripten und Referenzdateien, der Waka sagt, wie eine bestimmte Art von Arbeit geht. Passt Ihre Anfrage zu einem Skill, lädt Waka ihn zuerst.

Waka bringt diese integrierten Skills mit, alle standardmäßig eingeschaltet:

- Word-Dokumente: Word-Dateien und Vorlagen erstellen, lesen und bearbeiten.
- Das [Markenkit](personalization-and-brand-kit.md) bündelt wiederverwendbare Richtlinien und Dateien. Beginnen Sie in den Teameinstellungen.
- PDF: PDF-Dateien lesen, zusammenführen, teilen, ausfüllen, mit Wasserzeichen versehen, erstellen und per OCR erfassen.
- PowerPoint: Foliensätze und Vorlagen erstellen, lesen und bearbeiten.
- Excel: Tabellen und CSV-Dateien erstellen, bereinigen, korrigieren und konvertieren.
- Check der KI-Sichtbarkeit: ChatGPT, Gemini, Perplexity und Google AI Mode die Fragen Ihrer Käufer stellen und sehen, ob Ihre Marke empfohlen wird, in welcher Reihenfolge und aus welchen Quellen, mit einem Excel-Antwortraster und drei Korrekturen.
- Werbeanzeigen-Analyse der Wettbewerber: aktive Anzeigen von Wettbewerbern auf Meta, TikTok und Google prüfen, mit einem Dokument und einem Excel-Tracker.
- Erstbericht zu einer Amazon-Kategorie: eine Amazon-Kategorie für die Produktauswahl recherchieren und einen Bericht mit CSV-Dateien liefern.
- B2B- und Lokal-Lead-Finder: Distributoren, Händler oder Zielunternehmen überall finden oder die Gründerin bzw. den Gründer oder die Marketingleitung bei von Ihnen genannten Unternehmen mit geprüfter geschäftlicher E-Mail-Adresse und eine Excel-Interessentenliste liefern.
- Vergleich mit Konkurrenz-Websites: bis zu drei Websites nach Besuchen, Suchverkehr, Links und Keywords vergleichen, mit drei nächsten Schritten und einer Excel-Arbeitsmappe.
- Influencer-Suche und Ansprache: Creator auf TikTok, Instagram oder YouTube finden und prüfen und eine Excel-Auswahlliste liefern.
- Keyword- und Nischenrecherche: die Google-Suchen, die Klickkosten, die Schwierigkeit, den Trend und die Top 10 eines Keywords prüfen, dann ein Urteil mit einem Excel-Blatt zu Keywords und Wettbewerbern geben.
- Social-Trend-Radar: die meistbeachteten Beiträge zu einem Thema auf X, Reddit, YouTube, TikTok, Xiaohongshu oder Douyin oder die neuesten Beiträge aus einer Liste von X-Konten finden, nach Themen gruppiert mit nächsten Schritten, und als tägliche oder wöchentliche Zusammenfassung wiederholen.
- Konten-Tracker für Wettbewerber und Creator: eine Liste von Marken- oder Creator-Konten auf Instagram, TikTok, YouTube, Xiaohongshu oder Douyin beobachten, sehen, was jedes gepostet hat, welche Beiträge mindestens doppelt so viel Interaktion wie üblich für dieses Konto erhielten und wie sich die Follower seit dem letzten Lauf verändert haben, mit einem Excel-Tracker, und als wöchentliche Zusammenfassung wiederholen.
- Recherche in chinesischen Social-Media-Apps: ein Thema auf Xiaohongshu, bei offiziellen WeChat-Konten, auf Zhihu, Weibo und Bilibili suchen, die Kommentare unter den Top-Beiträgen lesen und die Themen, die Konten dahinter und eine Excel-Arbeitsmappe erhalten, auf Wunsch wöchentlich.
- Radar für Nachfrage und Probleme: Personen auf Reddit und X finden, die nach einer Lösung für ein Problem oder einem Tool suchen, von einem Tool abwandern oder sich darüber beschweren, mit ihren Schmerzpunkten, gewünschten Funktionen, genannten Alternativen und Preisen, einem Urteil, wie stark die Nachfrage ist, und einem Excel-Blatt mit Links, und als wöchentlichen Feed neuer Threads wiederholen.
- Auswertung von Bewertungen und Kommentaren: die Bewertungen und Kommentare zu einem Produkt, einer App, einem Ort oder einem Beitrag lesen (App Store, Google Play, Amazon, Google Maps, Reddit, TikTok, YouTube oder Xiaohongshu), gruppieren, worüber sich Personen beschweren, was sie sich wünschen und was sie loben, mit Zahlen, sagen, was zu beheben ist, eine Excel-Arbeitsmappe liefern und als wöchentliche Zusammenfassung neuer Bewertungen wiederholen.

## Verfügbarkeit und Voraussetzungen

Die Recherche-Skills nutzen den kostenpflichtigen Webdaten-Dienst von Waka, der in Ihrer Installation verfügbar sein muss. Die Skills B2B- und Lokal-Lead-Finder sowie Influencer-Suche und Ansprache können außerdem Entwürfe für Ansprache-E-Mails erstellen, wenn ein E-Mail-Konto verbunden ist, und senden sie erst, nachdem Sie bestätigt haben.

Alle können Skills durchsuchen und auf der Seite Skills als ZIP-Dateien herunterladen. Nur Admins können Team-Skills hinzufügen, bearbeiten, ausschalten, einschalten oder löschen und integrierte Skills für das Team ein- oder ausschalten. Ist das Dateilimit erreicht, bleibt der Skill beim Versuch, ihn auszuschalten, aktiv. Schaffen Sie Platz für eine Datei und versuchen Sie es erneut.

## Verwendung

Bitten Sie einfach um die Arbeit. Waka wählt den passenden Skill. Wenn Sie einen bestimmten Skill verlangen möchten, beginnen Sie Ihre Nachricht mit einem Schrägstrich und seinem Namen, zum Beispiel „/xlsx bereinige diese Tabelle“. Erwähnen Sie in Slack, auch in Direktnachrichten, zuerst Waka und dann den Slash-Befehl.

Teams können eigene Team-Skills hinzufügen, die alle Mitglieder gemeinsam nutzen. Ein Admin kann Waka im Chat bitten, einen zu erstellen, zu ändern, zu entfernen oder zu installieren („mach aus dem, was wir gerade getan haben, einen Team-Skill“), oder auf der Seite Skills ein ZIP, einen Ordner oder ein öffentliches GitHub-Repository importieren.

Um einen integrierten Skill anzupassen, kopiert ein Admin ihn als Team-Skill unter einem neuen Namen und bearbeitet die Kopie. Ein Team-Skill mit demselben Namen wie ein integrierter ersetzt diesen für das Team.

## Grenzen

- Mitglieder, die keine Admins sind, können Team-Skills nicht ändern. Waka kann den Entwurf eines Mitglieds in dessen privaten Dateien speichern, damit ein Admin ihn später veröffentlichen kann.
- Ein importierter Skill gehört sofort zum Team, ohne Prüfung. Admins sollten seine Dateien vor dem Import prüfen.
- Importe sind begrenzt auf einen Skill pro Upload, ein ZIP von 4 MB, 100 Dateien, 1 MB pro Datei und 5 MB pro Skill.
- Änderungen gelten ab der nächsten Antwort von Waka.

## Häufige Irrtümer

- „Wenn ich einen Skill ausschalte, wird er gelöscht.“ Ausschalten blendet ihn nur für Waka aus. Seine Dateien bleiben.
- „Wenn ich einen integrierten Skill bearbeite, ändert er sich für alle.“ Integrierte Skills lassen sich nicht bearbeiten. Kopieren Sie sie zuerst.
