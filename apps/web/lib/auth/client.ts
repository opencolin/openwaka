"use client";

import { emailOTPClient, inferAdditionalFields, inferOrgAdditionalFields, organizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { stripeClient } from "@better-auth/stripe/client";

/**
 * A network failure throws from fetch and escapes Better Auth's client. Without an error result the caller can
 * leave its button pending.
 * Return a regular error response so callers can handle result.error and display the NETWORK_ERROR text from
 * error-copy.
 */
const fetchOrNetworkError: typeof fetch = (input, init) =>
  fetch(input, init).catch(
    () =>
      new Response(JSON.stringify({ code: "NETWORK_ERROR", message: "Failed to fetch" }), {
        status: 503,
        headers: { "content-type": "application/json" },
      }),
  );

export const authClient = createAuthClient({
  fetchOptions: { customFetchImpl: fetchOrNetworkError },
  plugins: [
    // Match schema.additionalFields in the server's auth.ts organization plugin. Better Auth does not expose inviteToken.
    organizationClient({
      schema: inferOrgAdditionalFields({
        organization: {
          additionalFields: {
            wakaName: { type: "string", required: false },
            replyLanguage: { type: "string", required: false },
            personality: { type: "string", required: false },
            workspaceInstructions: { type: "string", required: false },
            timeZone: { type: "string", required: false },
          },
        },
      }),
    }),
    emailOTPClient(),
    stripeClient({ subscription: true }),
    // Match user.additionalFields in the server's auth.ts.
    inferAdditionalFields({
      user: { timeZone: { type: "string", required: false }, locale: { type: "string", required: false } },
    }),
  ],
});
