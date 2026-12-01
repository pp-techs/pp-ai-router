/**
 * Claude Code model ids for any provider. Claude Code's `/model` picker keeps only discovery ids that contain
 * `claude` or `anthropic`, and treats an unrecognised id that STARTS with `claude-` as one of its own models
 * (it then ignores the context-window overrides), so every `provider/model` is offered as
 * `pp-claude-<provider>--<model>`: no router state, one reversible spelling per model.
 *
 * The model part escapes `/` as `~s` and `~` as `~t`, so ids such as `anthropic/claude-opus-4-8` or
 * `deepseek/deepseek-v4` survive (`pp-claude-openrouter--deepseek~sdeepseek-v4`). A provider id may itself
 * contain `--`, which would make the split ambiguous: those providers are not offered under the prefix.
 * Adapted in idea from lidge-jun/opencodex (MIT) `src/claude/alias.ts`.
 */

export const CLAUDE_ID_PREFIX = "pp-claude-";

/** Claude Code appends a context-variant marker to a selected id; it is not part of the model. */
const CONTEXT_MARKER = /\[1m\]$/i;

const escapeModel = (model: string): string => model.replaceAll("~", "~t").replaceAll("/", "~s");

function unescapeModel(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const next = text[i + 1];
    if (text[i] === "~" && (next === "s" || next === "t")) {
      out += next === "s" ? "/" : "~";
      i++;
    } else out += text[i];
  }
  return out;
}

/** `pp-claude-<provider>--<model>` for a `provider/model` pair; null when the pair cannot be spelled back. */
export function claudeModelId(provider: string, model: string): string | null {
  if (!provider || !model || provider.includes("--")) return null;
  return `${CLAUDE_ID_PREFIX}${provider}--${escapeModel(model)}`;
}

/**
 * The model a Claude Code request names, as the router addresses it: a prefixed id becomes `provider/model`;
 * anything else (a `provider/model`, an alias) passes through untouched apart from the context marker.
 */
export function resolveClaudeModel(id: string): string {
  const bare = id.replace(CONTEXT_MARKER, "");
  if (!bare.startsWith(CLAUDE_ID_PREFIX)) return bare;
  const rest = bare.slice(CLAUDE_ID_PREFIX.length);
  const split = rest.indexOf("--");
  if (split <= 0) return bare;
  const model = unescapeModel(rest.slice(split + 2));
  return model ? `${rest.slice(0, split)}/${model}` : bare;
}
