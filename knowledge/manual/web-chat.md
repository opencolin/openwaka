---
id: web-chat
title: Web chat
summary: Chat with Waka on the Chat page: one private conversation per team, streamed replies, clickable approvals, private downloads, and in-chat WhatsApp/Telegram/Slack connect cards.
category: chat-apps
visibility: public
status: shipped
coversTools: []
coversSkills: []
coversChannels: [web]
ownerDoc: docs/channels.md
---

## What it does

The Chat page of the Waka web console is a private one-to-one conversation between you and your team's Waka. It uses the same skills, files and connections as WhatsApp, Telegram, iMessage and Slack. Replies stream in as Waka writes them, and results of scheduled tasks you created here appear in the same conversation.

## Availability and prerequisites

- Web chat needs no setup. It works as soon as you sign in, and the Chat page is where the console opens after sign-in.
- You get one conversation per team. Switching team in the console opens that team's conversation.

## How to use it

- Open Chat and type your request. In a new, empty conversation, Waka starts with a short self-introduction in your language: a few things it can do with the skills and connections your team actually has, and which chat apps are available. That first reply counts as a normal request.
- Approvals and questions appear as buttons under Waka's reply. Click one, type its number or label, or reply with a short confirmation or cancellation word in your language for the active approval (see [Approvals](approvals.md)). Buttons lock once you choose or once the conversation moves on. Requests to sign in to a connected service or connect WhatsApp, Telegram or Slack (for admins) appear as a link or button card in chat.
- To send Waka images or files, click the paperclip button, drag them onto the message box, or paste a screenshot. Each file uploads right away; send once they are ready, with or without text. Your images and videos show in your message, and other files appear as links only you can open.
- Stop a reply with Stop while it is running.
- If the reply is interrupted, for example by a lost connection, the page shows "Still working…" and keeps checking for the answer for up to 30 minutes. You can send another message meanwhile.
- Files Waka sends arrive as a download link that only you can open. Images (PNG, JPEG, GIF, WebP) and videos (MP4, WebM, MOV) also show in the reply: click an image, or the expand button on a video, to view it larger. Other files, including SVG, show an icon for their type in front of the link, and get a card with the file name and type at the end of the reply; click either to download.
- A [Doc](online-docs.md) Waka links shows the Doc icon in front of the link and gets a card at the end of the reply; click either to open the Doc in a new tab.
- Each file or Doc gets one card, in the order the reply first mentions them, however often it is linked. Cards appear once the reply has finished.
- Above the message box, a "files" button counts every file and Doc Waka has linked in the conversation, newest first. Click it to open the list, then click one to open or download it. The button only shows once there is at least one.
- Email addresses in a reply are copied when you click them, with a short "Copied" note. They do not open your mail app.
- Below each finished reply, Copy copies the whole reply as Markdown. Replies that ask for an approval or a sign-in have no Copy button.
- Above the message box, a note can point to chat apps your team offers that you have not linked yet. You can dismiss it.

## Limits and boundaries

- A message can carry up to 10 files of at most 25 MB each. Voice recordings you attach are not transcribed in web chat; to send Waka a voice note, use WhatsApp, Telegram or Slack.
- Files Waka sends are limited to 25 MB each.
- Stop asks Waka to cancel; a reply that is almost done may still finish.
- Replies render Markdown, including tables.

## Common misconceptions

- "My web chat and WhatsApp share one history." No. Each app keeps its own conversation; files and memory carry across.
- "Two browser tabs give me two conversations." No. Both tabs show the same conversation, and messages sent while Waka is working wait their turn.
