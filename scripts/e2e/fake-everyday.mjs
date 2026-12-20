import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// The outer fetch hook has counted this attempt. Refuse locally before
// either channel creates a stream record or forwards a twelfth agent call.
export function checkCeiling(f) {
  if (f.requests.length < 11) return;
  f.limited = true;
  f.setup.userCases.counters.blocked++;
  throw new Error("Everyday live agent call ceiling reached");
}

// The outer shim changes only the image of an actual session. Keep the existing
// no-network, no-pull and session-specific Slack seeding wrapper underneath it.
export async function officeFixture(blobs, workflows = false, core = false) {
  const image = "waka-everyday-office:ab54608e02d2";
  const script = await readFile(new URL("../../apps/web/evals/everyday/office.py", import.meta.url));
  const inputs = JSON.parse(execFileSync("docker", ["run", "--rm", "--pull=never", "--network", "none", "-i",
    image, "python3", "-"], { input: script, encoding: "utf8", timeout: 30000 }));
  if (workflows) {
    const generate = await readFile(new URL("../../apps/web/evals/workflows/inputs.py", import.meta.url));
    Object.assign(inputs, JSON.parse(execFileSync("docker", ["run", "--rm", "--pull=never", "--network", "none", "-i",
      image, "python3", "-"], { input: generate, encoding: "utf8", timeout: 30000 })));
  }
  if (core) {
    const generate = await readFile(new URL("../../apps/web/evals/core/inputs.py", import.meta.url));
    Object.assign(inputs, JSON.parse(execFileSync("docker", ["run", "--rm", "--pull=never", "--network", "none", "-i",
      image, "python3", "-"], { input: generate, encoding: "utf8", timeout: 30000 })));
  }
  const wrapper = join(blobs, "docker-office");
  await writeFile(wrapper, `#!/bin/bash
set -eu
args=("$@")
if [[ "$1" == run && " $* " == *" eve.sandbox.tag.sessionId="* ]]; then
  found=0
  for i in "\${!args[@]}"; do
    case "\${args[i]}" in
      eve-sandbox-template:*|ghcr.io/vercel/eve:dockerfile-ab54608e02d2)
        args[i]=${image}
        found=1 ;;
    esac
  done
  # Only the disposable workflow roots selected for the active member.
  base="$(dirname "$0")"
  if [[ -f "$base/workflow-active" ]]; then
    read -r org member role < "$base/workflow-active"
    [[ "$org" =~ ^[a-zA-Z0-9_-]+$ && "$member" =~ ^[a-zA-Z0-9_-]+$ ]] || exit 1
    dir="$base/workflow-$org"
    access=",readonly"
    if [[ "$role" == admin ]]; then access=""; fi
    args=(run --mount "type=bind,src=$dir/$member,dst=/member/workspace" \
      --mount "type=bind,src=$dir/team,dst=/team/workspace" \
      --mount "type=bind,src=$dir/skills,dst=/team/skills$access" "\${args[@]:1}")
  fi
  [[ $found == 1 ]] || { echo "Unrecognized Eve session image" >&2; exit 1; }
fi
exec "$(dirname "$0")/docker-local" "\${args[@]}"
`, { mode: 0o700 });
  process.env.EVE_DOCKER_PATH = wrapper;
  return inputs;
}

// Only the remote MCP envelope is synthetic. Quotes, approvals, settlement,
// tool projection and any subsequent file work still pass through the agent.
export function paidResponse(fixture, name, args) {
  const { schema, price, read, partial } = fixture;
  if (name === "search") return { tools: [partial ? { name: schema.name, description: schema.description, has_full_schema: false, arguments_name_list: schema.arguments_schema.required } : schema] };
  if (name === "batch_get_schema") return { tools: args.tools.includes(schema.name) ? { [schema.name]: schema } : {} };
  if (!["batch_quote", "batch_use"].includes(name)) return {};
  return { results: args.calls.map(({ call_id, tool, arguments: input }) => {
    if (tool === schema.name && name === "batch_quote" && fixture.validateQuote) {
      const error = fixture.validateQuote(input);
      if (error) return { call_id, successful: false, error };
    }
    const result = tool === schema.name && read(input);
    if (!result) return { call_id, successful: false, error: { type: "validation" } };
    if (name === "batch_quote") return { call_id, successful: true, data: {
      currency: "USD", estimated_cost_micros_usd: price, max_cost_micros_usd: price,
      estimate_kind: "exact", may_exceed_estimate: false,
    } };
    return result.error ? { call_id, successful: false, error: result.error } :
      { call_id, successful: true, customer_cost_micros_usd: price, data: result };
  }) };
}
