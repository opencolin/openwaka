---
id: custom-mcp-servers
title: Custom MCP servers
summary: Team admins can add remote MCP servers on the Integrations page, and their tools become available to everyone on the team.
category: integrations
visibility: public
status: shipped
coversTools: []
coversSkills: []
coversChannels: [web, whatsapp, telegram, imessage, slack]
ownerDoc: docs/integrations.md
---

## What it does

An MCP server is a service that offers tools to AI assistants. When a team admin adds one, Waka can find and use its tools in every member's chats in that team, alongside its other abilities.

## Availability and prerequisites

Custom MCP servers are on the Custom MCP tab of the Integrations page in the web console. They do not depend on the integration catalog used for connected services.

- Admins add, edit, turn on or off, authorize and delete servers. Only admins can test new settings before saving them.
- Members can see the list of servers and each server's tools, and can test a saved server's connection. Members see only the server's address without its full path, and never its credentials.

## How to use it

1. As an admin, choose Add custom MCP. Enter a name (1 to 40 characters, unique in the team) and the server's address, which must start with https://.
2. Choose how Waka signs in to the server: None, a Bearer token, custom headers (up to 10, for example an API key header), or OAuth.
3. Use Test connection. It connects to the server and lists its tools.
4. For an OAuth server, open it and choose Authorize, then approve access in the window that opens. Use Reauthorize later if needed.
5. Ask Waka in chat for the task in plain words. It looks up the matching tool on the server and uses it.

A server that is turned off keeps its settings but Waka does not use it until it is turned on again.

## Limits and boundaries

- Tools run without asking only when the server marks them as read-only. Every other tool waits for approval from the person who asked. In a scheduled run, such a tool is refused; ask for it in chat instead.
- Every member uses a server with the same credentials the admin entered or authorized. There are no per-member accounts on a custom MCP server.
- The address must be secure (https) and public. Private and local network addresses are refused, and redirects are not followed.
- Servers that need an app registered by hand in their developer console are not supported for OAuth.
- Credentials cannot be viewed after saving. Editing the sign-in replaces them; pointing the server at a different host means entering them again, and changing an OAuth server's address means authorizing it again.
- A test lists up to 500 tools and gives up after 15 seconds.
- If a server fails during a request, that tool call fails and Waka tells you; it does not mark the server as broken.

## Common misconceptions

- "Any member can add a custom MCP server." Only admins can.
- "A custom MCP server shows up under connected services." It has its own tab, and its tools are shared by the whole team.
- "Waka will use any tool on the server without asking." Only tools the server marks read-only run straight away.
