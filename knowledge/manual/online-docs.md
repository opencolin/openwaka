---
id: online-docs
title: Online Docs
summary: Waka can publish, find, update and delete online Docs with charts, code blocks, images, downloadable attachments, version history and PDF export.
category: workspace
visibility: public
status: shipped
coversTools: [publish_doc, list_docs, read_doc, export_doc_pdf, delete_doc]
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/architecture.md
---

## What it does

When you ask for a document, Waka can publish it as an online Doc: a formatted page with its own link, table of contents, tables, syntax-highlighted code blocks, Mermaid diagrams and charts, images, and optional downloadable file attachments. It replies with the link in the chat. Every member of your team can open the Doc, and its creator or a team admin can update it in place or share it publicly.

For a long report, research or analysis, Waka publishes a Doc without being asked, in direct chats and team chats alike, with its data files (such as CSV or Excel) attached to the Doc, unless you ask for a file. A new Doc is visible to every member of your team.

Waka can also find existing team Docs by title, load a published version into a workspace draft to make targeted edits, and publish a new version under the same link. Each Doc keeps its versions, can be downloaded as HTML or exported as a PDF, and is listed on the Docs page of the web console.

## Availability and prerequisites

Signed-in or linked members can publish and export in every chat app. In verified internal chats, team tasks can find and read Docs, export PDFs and publish team-only Docs. They can update a team-only Doc with no individual owner. For a member’s Doc, the task creator must still belong to the team and either own the Doc or be an admin. No scheduled task can update a publicly shared Doc.

A new Doc is visible to team members only; anyone else is asked to sign in with a team account. Its creator or a team admin can turn on public sharing, so anyone with the link can read and download it without signing in, including later versions. Turning public sharing off blocks new visits, but copies already downloaded cannot be recalled.

On hosted OpenWaka, team links and Slack previews open on openwaka.com. Public links open on openwaka.ai without a session, even if you are signed in on the main site. To manage a Doc or browse older versions, open it from the Docs page on openwaka.com.

## How to use it

- "Write this up as a Doc." Waka publishes it and replies with the link.
- "Find the onboarding Doc and add a section on security." Waka finds the Doc, reads its current Markdown into a workspace draft, edits it, and publishes a new version at the same link. If the Doc is shared publicly, Waka asks you to approve before publishing the update.
- "Include the CSV data as a downloadable attachment." Waka can bundle workspace files with the published version so readers can download them directly from the Doc.
- "Send me the onboarding Doc as a PDF." Name the Doc by its link or title. You can also ask for a specific version. If several titles match, paste the link to the one you want.
- "Delete the onboarding Doc." Only its creator or a team admin can ask. Check the title before you confirm. Waka warns you if a public link will stop working. Only you can answer.
- On the Docs page, search Docs, filter by sharing or creator, and sort by created or updated date.
- Open a Doc to copy its link, download it as HTML or PDF, or browse its version history.
- If you created the Doc or are an admin, you can also share it, rename it (the link stays the same), restore an earlier version or delete it. Restoring adds the old content as a new version and keeps all history; on a public Doc, the restored content is public straight away. Deleting removes every version and the link stops working at once. It cannot be undone.

## Limits and boundaries

- Scheduled tasks cannot delete Docs. In Slack, request deletion in a verified direct message or internal channel. Deletion is unavailable in Slack Connect, unverified rooms and conversations awaiting private review.
- For Docs created by members, only the creator or a team admin can publish a new version. Updating a Doc that is currently shared publicly waits for the requesting member's approval because anyone with the link sees the new version immediately.
- Markdown source can be up to 2 MB. Images can be HTTPS links or up to 32 local static PNG, JPEG, or WebP files (10 MB combined, up to 20 million pixels each, no animation). A version can bundle up to 16 downloadable file attachments (10 MB combined; unchanged updates reuse the previous version's attachments unless replaced or cleared).
- Publishing unchanged source, images, and attachments does not create a duplicate version.
- A PDF export arrives as a file in WhatsApp, Telegram, iMessage and Slack, and as a download link in web chat. In Slack, listing, reading, updating, or exporting an existing Doc requires a verified DM, an internal room or an enabled Slack Connect channel. PDF export in Slack Connect requires automatic replies. If a title matches more than one Doc, Waka asks which one.
- Chat exports use the current team. To download a public Doc from another team, open its reader link.

## Common misconceptions

- Enabled Slack Connect channels can read team Docs. Authorized external participants can publish team Docs and revise Docs without a member creator. They receive no console access. In preview mode and in guest or unverified Slack rooms, Waka sends new Doc links by DM. Sign in with your team account to preview them. Approving the Slack review makes the Docs public to anyone with the link and shares them in the thread shown in the preview. Asking for a separate channel post does not publish a team-only Doc. If a Doc changes after the preview, Waka posts nothing and asks you privately for a fresh review. **Reject** deletes only unchanged drafts. When a review expires after 24 hours, Waka removes unchanged drafts on the next review or button press. Elsewhere, use the web app to make Docs public.
- Renaming a Doc does not change its link.
- A Doc is not a file in your team or private files. It lives on the Docs page.
