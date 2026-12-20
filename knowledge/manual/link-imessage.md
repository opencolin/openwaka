---
id: link-imessage
title: Link iMessage
summary: Link your phone number from Chat apps to chat with Waka privately in Messages, answer approvals by typing and get files back.
category: chat-apps
visibility: public
status: shipped
coversTools: []
coversSkills: []
coversChannels: [imessage]
ownerDoc: docs/channels.md
---

## What it does

Linking iMessage gives you a private one-to-one chat with your team's Waka in the Messages app. You text your installation's Waka number, and Waka answers in the same chat. It uses the same skills, files and connections as web chat, and Waka can send files back. On some installations the same number also works over RCS or SMS, so Android phones can use it too. On others Waka answers only iMessage, the blue bubbles. Ask your admin.

## Availability and prerequisites

- If your Waka account uses an email address, verify it before linking.
- iMessage is available once it is set up for your installation. If not, Chat apps lists it as not set up.
- On some installations Chat apps shows no Waka number. Your admin gives you the number to text and has to add you on their side first; until then Waka cannot reply to you.
- You need a phone that can text the Waka number. Waka links whatever sends the code: your phone number, or your Apple ID email if Messages sends from it.

## How to use it

- Link: on Chat apps, choose Link iMessage. You get a code like IMSG-7K2M-Q9XD-4T6W-8HPN. It works once and expires after 10 minutes. Send it to the Waka number: choose Open Messages, scan the QR code with your phone, or type the code into a new message to the number shown. If Chat apps shows only the code, text it from iMessage to the number your admin gave you.
- Waka names the team and asks you to confirm. Reply YES to link the number, or NO to cancel. Nothing is linked until you reply YES. Then Waka welcomes you with your team's name, a few things to try, and any tools already connected for you or your team, in your team's reply language or, if none is set, your account language.
- Once linked, Chat apps shows the linked number or email and Open chat, which opens Messages with the Waka number. Open chat is missing when your admin gave you the number.
- Messages run in the team of the member that requested the link code.
- Approvals and questions arrive as numbered options, because iMessage has no buttons. Reply with the number or a short confirmation or cancellation word. For a list of items, reply with numbers such as 1,3, or ALL or NONE.
- Send photos and files like any other message. Waka reads them in the same chat.
- Files Waka sends, and PDFs of published Docs, arrive as attachments.
- Ask Waka to schedule a task in this chat, and its results come back here.
- Unlink on Chat apps. Unlinking deletes this chat's history with Waka.

## Limits and boundaries

- Your linked chat is one-to-one. On installations that use Linq, Waka can also join an iMessage group chat and answers there when someone says its name or replies to it. A group starts in group-only mode with no team data, until a linked member says "Waka, trust this group". See [who can use Waka](who-can-use-waka.md). On other installations Waka ignores group chats.
- One number belongs to one member at a time. Linking it for another team moves it there after you reply YES, and the old conversation history is not carried over.
- In a one-to-one chat, a number that is not linked gets one short reply a day pointing to Chat apps, and no request runs. Where your admin hands out the number, a number they have not added gets no reply at all.
- If your installation changes its Waka number or iMessage setup, Chat apps shows iMessage as not connected until you text Waka through the new setup. That message reconnects you without a new code. Tasks scheduled in the old chat stop; ask for them again.
- After five wrong link codes in an hour, Waka stops accepting codes from that number for an hour.
- Attachments you send are not saved to your private files, and voice notes are not transcribed.
- You cannot connect an account, such as email or a CRM, from the iMessage chat. Connect it on the Integrations page, then ask again.
- You cannot sign in to the web console with iMessage.
- Waka can't open HEIC photos yet, the format an iPhone camera usually saves. Send a screenshot or a JPEG instead.
- Files Waka sends are limited to 25 MB each.
- Waka sends the reply when it’s complete. You can add details while Waka works. They can change the reply in progress.
- Replies are short and avoid tables. Bold and italic show in iMessage; over SMS a reply is plain text. SMS is not end-to-end encrypted.

## Common misconceptions

- "Texting the code links my number." Not on its own. Waka asks you to confirm the team, and only YES links it.
- "I need an iPhone." It depends on your installation. On some, phones without iMessage reach the same number over RCS or SMS; ask your admin.
- "Linking iMessage gives me a new team." No. Messages run in the team of the member that requested the link code.
- "My web chat and iMessage share one history." No. Each app keeps its own conversation; files and memory carry across.
