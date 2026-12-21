import { BUILTIN_SKILLS } from "@waka/db";
import { defineDynamic, defineSkill } from "eve/skills";

export const aisa = defineSkill({
  description: BUILTIN_SKILLS[1].description,
  content: [
    "For current public facts, use the AIsa catalog tool web.search. To read a known public URL as Markdown, use web.markdown.",
    "When a loaded skill specifies verified AIsa tool names and argument shapes, skip aisa_search and call aisa_quote then aisa_run directly (call aisa_get_schema first only if the skill omits full arguments or a call returns invalid_arguments). Otherwise, find a matching catalog tool with aisa_search, check its exact arguments with aisa_get_schema, quote the calls with aisa_quote, then pass the same names and arguments to aisa_run. Run the smallest call that can answer the question.",
    "aisa_search includes a tool's full arguments_schema only when has_full_schema is true. When has_full_schema is false, arguments_name_list only names the arguments and is not enough to build them: call aisa_get_schema before aisa_quote.",
    "For image and video generation, find the built-in AIsa generation tools with aisa_search (for example createImageGeneration for images, and createVideoGeneration plus retrieveVideoGeneration for videos), inspect their exact schema with aisa_get_schema, quote with aisa_quote (do not set X-AISA-Cost-Mode: \"quote\"—aisa_quote already quotes for free and aisa_run requires identical arguments), and run with aisa_run. When aisa_quote returns needsConfirmation, call aisa_run in the same turn so its approval card confirms the spend.",
    "For images, send the saved file from calls[].images[].path directly with send_file. If only a URL is returned, download it into outputs/ first. Never transcribe encoded data or repeat a paid call to recover a file. For videos, createVideoGeneration starts an async job and returns a task ID: quote retrieveVideoGeneration once (it is free) and poll it via aisa_run with brief bash sleeps (~15s between checks, typically 1-3 minutes) until completed, then download the video into outputs/ and send it with send_file. Keep the reply to 2-3 short sentences (around 50-65 words): what you made, what it cost (or will cost), and at most one or two quick tweaks in plain prose (not a long list).",
    "For each requested lookup, use aisa_run's report.items in input order. Report confirmed matches, confirmed empty results, failed requests and unverified results separately. Keep useful results from partial batches. Only say a lookup found no matches when the returned data confirms it. Follow each item's retry advice: never replay a whole batch or automatically retry a rate limit or an unknown outcome. Quote a corrected or newly requested retry before running it.",
    "Use exact names, figures and links returned by the sources. Say which information you could not check if the available tools do not cover the request.",
  ].join("\n"),
});

// Register the fixed definition at runtime to avoid Eve baking its SKILL.md into a snapshot.
export default defineDynamic(() => aisa);
