---
id: files-and-code
title: Files, code and media
summary: Waka works with files in a shared team space and your private space, runs code, handles documents and media, reads public web pages and sends files to chat.
category: capabilities
visibility: public
status: shipped
coversTools: [bash, search_files, read_file, write_file, edit_file, send_file, web_fetch]
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/agent.md
---

## What it does

Waka keeps files in two places:

- Team files are available in direct chats, verified internal Slack rooms, enabled [Slack Connect channels](channel-slack.md) and team tasks in those chats.
- Your private files belong to you. Only your own chats and your personal scheduled tasks can open them.

Waka works in your private files by default (in the team files for an internal Slack room or a team task), and keeps drafts apart from finished work.

In Slack Connect rooms without team access, rooms with guests and rooms Waka cannot verify, team and private files are unavailable. Waka can run scripts and create files in a temporary folder. For long reports, ask for a new Doc or a PDF. Review them in your Slack DM before sharing. Approving a Doc makes it public to anyone with the link.

Waka runs commands and code, such as Python scripts, in an isolated sandbox that sees the same files. It has tools for office documents, PDFs, images, audio and video, and text recognition (OCR) for English and Simplified Chinese. Waka can also look at images (PNG, JPEG, GIF, WebP) and PDFs, including ones you send from a chat app.

Waka can read public web pages and send finished files back to your chat.

## Availability and prerequisites

File tools and web reading work in every chat app. Keeping files between sessions needs workspace storage configured on your installation; without it, files exist only for the session.

You can send attachments in web chat, WhatsApp, Telegram, iMessage and Slack. In web chat, attach images or files with the paperclip button, by dragging them in or by pasting; Waka keeps a copy in your private files. On WhatsApp, Waka can also save an attachment you send to your private files and transcribe voice notes; on iMessage it cannot yet.

## How to use it

- "Find the contact email in the Markdown notes in my project folder."
- "Turn this CSV into a chart and send it to me."
- "Save the meeting template in the team folder."
- "Convert this Word file to PDF."
- "Read the text in this scanned page."
- "Summarize this page," with a public link.

## Limits and boundaries

- On openwaka.com, removing a member immediately stops their open chats from opening files.
- On openwaka.com, Waka can find files by name and search inside common text files of up to about 250 KB each. For a large folder, narrow the search by subfolder, filename or file type.
- If Waka sends the same file more than once while answering one request, you receive one copy. A revised file can still arrive under the same name.
- Waka can send files up to 100 MB each in Slack and 25 MB each in web chat, WhatsApp, Telegram and iMessage. For larger files, compress images, split the data or share just the sections you want to change. In web chat you get a download link only you can open, and images and videos also show in the reply. In other chats you get an attachment. Files are never sent automatically. A private download does not publish a team Doc. Ask separately if you want to share it. If an earlier upload was edited, use a new filename to attach the original again.
- Web reading covers public HTTP and HTTPS pages only, not pages behind a sign-in. Long pages are cut off after about 50 KB.
- Only team admins can change the team's skills, even though they are stored with the team files.

## Common misconceptions

- Teammates cannot see your private files, but every member can see the team files.
- Scratch files Waka makes outside your private files and the team files are not kept after the session.
- Reading a web page is not a web search.
- Files are not online Docs. To share a formatted page with a link, ask Waka to write a Doc.
