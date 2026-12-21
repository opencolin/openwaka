import { record } from "./tool-support";

function fieldNames(names: unknown[]) {
  return names.filter((name): name is string => typeof name === "string" && /^[\w.:/-]{1,100}$/.test(name))
    .slice(0, 20).join(", ");
}

export function connectorInputProblem(action: Record<string, unknown>, input: Record<string, unknown> = {}) {
  const schema = record(action.inputSchema);
  if (!schema) return null;
  const fields = record(schema.properties);
  const missing = Array.isArray(schema.required)
    ? schema.required.filter(name => typeof name === "string" && !Object.hasOwn(input, name)) : [];
  // Open objects and pattern-defined keys remain the provider's responsibility.
  const extra = schema.additionalProperties === false && !schema.patternProperties &&
    Object.keys(input).some(name => !fields || !Object.hasOwn(fields, name));
  if (!missing.length && !extra) return null;
  const hints = [];
  if (missing.length) hints.push(`Missing required input: ${fieldNames(missing) || "check the action schema"}.`);
  if (extra) hints.push(`Unexpected input field. Accepted fields: ${fieldNames(Object.keys(fields ?? {})) || "check the action schema"}.`);
  return hints.join(" ");
}

export function scopeGuidance(action: Record<string, unknown>, scope: "personal" | "team") {
  const required = Array.isArray(action.requiredScopes) && fieldNames(action.requiredScopes);
  const reconnect = scope === "team" ? "Ask a team admin to reconnect the team account" : "Reconnect your private account";
  return `The service denied permission.${required ? ` This action requires: ${required}.` : ""} Choose an account with access, or reconnect on Integrations. If your team uses its own OAuth app, first ask a team admin to enable the required permission in the service’s connection settings. ${reconnect} with that permission before trying again.`;
}
