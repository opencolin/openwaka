import { deployRedirect } from "@/lib/deploy-link";

/** `/deploy/wasmer`: counts a Deploy on Wasmer click (when PostHog is configured) and redirects to Wasmer. */
export function GET(request: Request) {
  return deployRedirect(request, undefined, undefined, "wasmer");
}
