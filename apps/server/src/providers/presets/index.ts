// Vendor provider types. Base URLs and many quirks are adapted from earendil-works/pi (MIT,
// `packages/ai`). Not all: the model-name patterns, the Gemini thought-signature placeholder and some
// vendor fields are this router's own, and pi reaches several vendors through other APIs.
// The vendors from `sambanova` on take their base URLs and reasoning fields from can1357/oh-my-pi
// and lidge-jun/opencodex (both MIT), reduced to model-name patterns.
import { isRecord } from "../anthropic/json.ts";
import { createAnthropicAdapter } from "../anthropic.ts";
import type { ProviderAdapter } from "../adapter.ts";
import { createChatAdapter, type ChatVendor } from "./chat.ts";
import { addCacheControl, cacheKey, mapMessages, upToHigh, type Body } from "./compat.ts";
import { normalizeToolCallIds, toOpenAiShape } from "./mistral.ts";

const keep = () => "keep" as const;
const drop = () => "drop" as const;

/** `reasoning_effort` as it stands, optionally limited to the models that take one. */
const effort =
  (supports: (model: string) => boolean = () => true, map = (e: string) => e) =>
  (body: Body, asked: Parameters<ChatVendor["reasoning"]>[1], model: string) => {
    if (!asked || !supports(model)) return;
    if (!asked.on) body.reasoning_effort = "none";
    else if (asked.effort) body.reasoning_effort = map(asked.effort);
  };

/** `effort` on a scale of the model's own: the nearest level at or below the one asked, else its lowest. */
function nearest(effort: string, levels: readonly string[]): string {
  const scale = ["minimal", "low", "medium", "high", "xhigh", "max"];
  const asked = scale.indexOf(effort);
  return levels.findLast((level) => scale.indexOf(level) <= asked) ?? levels[0]!;
}

const thinkingType: ChatVendor["reasoning"] = (body, asked) => {
  if (asked) body.thinking = { type: asked.on ? "enabled" : "disabled" };
};

const affinityHeaders = (id: string) => ({
  session_id: id,
  "x-client-request-id": id,
  "x-session-affinity": id,
});

/** OpenAI's reasoning models refuse sampling parameters; GPT-5.1+ takes them only at effort `none`. */
function openAiSampling(body: Body, model: string): void {
  const always = /^(o\d|gpt-5(-|$))/.test(model);
  const unlessOff = /^gpt-(5\.\d|[6-9])/.test(model) && body.reasoning_effort !== "none";
  if ((always || unlessOff) && !model.includes("chat")) {
    delete body.temperature;
    delete body.top_p;
  }
}

const openai: ChatVendor = {
  type: "openai",
  label: "OpenAI",
  baseUrl: "https://api.openai.com/v1",
  maxTokensField: "max_completion_tokens",
  developerRole: true,
  store: true,
  promptCacheKey: true,
  replay: drop,
  reasoning: effort((model) => /^(o\d|gpt-([5-9]|oss))/.test(model) && !model.includes("chat")),
  finish(body, { model, sessionId }) {
    openAiSampling(body, model);
    if (sessionId) body.prompt_cache_key ??= cacheKey(sessionId);
  },
};

const openrouter: ChatVendor = {
  type: "openrouter",
  label: "OpenRouter",
  baseUrl: "https://openrouter.ai/api/v1",
  maxTokensField: "max_completion_tokens",
  store: true,
  promptCacheKey: true,
  topK: true,
  cacheControl: true,
  replay: keep,
  // OpenRouter's own nested form; a client that already sends it wins.
  reasoning(body, asked) {
    if (!asked || body.reasoning !== undefined) return;
    if (!asked.on) body.reasoning = { effort: "none" };
    else body.reasoning = asked.effort ? { effort: asked.effort } : { enabled: true };
  },
  finish(body, { model }) {
    if (/^~?anthropic\//.test(model)) addCacheControl(body);
  },
  sessionHeaders: (id) => ({ "x-session-id": id }),
};

/** Gemini 3 refuses a replayed tool call without its thought signature, which OpenAI clients lose. */
function addThoughtSignatures(body: Body, model: string): void {
  if (!/^gemini-([3-9]|flash|pro)/.test(model)) return;
  mapMessages(body, (message) => {
    if (message.role !== "assistant" || !Array.isArray(message.tool_calls)) return message;
    const [first, ...rest] = message.tool_calls as unknown[];
    if (!isRecord(first) || first.extra_content !== undefined) return message;
    const extra = { google: { thought_signature: "skip_thought_signature_validator" } };
    message.tool_calls = [{ ...first, extra_content: extra }, ...rest];
    return message;
  });
}

const google: ChatVendor = {
  type: "google",
  label: "Google Gemini",
  baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
  maxTokensField: "max_completion_tokens",
  replay: drop,
  reasoning: effort(undefined, upToHigh),
  finish: (body, { model }) => addThoughtSignatures(body, model),
};

/** Levels per Grok reasoning model (docs.x.ai, reasoning guide). Only 4.3 can switch reasoning off. */
function grokLevels(model: string): readonly string[] | undefined {
  if (/^grok-4\.3(-|$)/.test(model)) return ["low", "medium"];
  if (/^grok-4\.5(-|$)/.test(model) || model.startsWith("grok-3-mini"))
    return ["low", "medium", "high"];
  if (/^grok-4\.[67](-|$)/.test(model)) return ["low", "medium", "high", "xhigh"];
  return undefined;
}

const xai: ChatVendor = {
  type: "xai",
  label: "xAI (Grok)",
  baseUrl: "https://api.x.ai/v1",
  maxTokensField: "max_completion_tokens",
  replay: drop,
  reasoning(body, asked, model) {
    const levels = grokLevels(model);
    if (!asked || !levels) return;
    if (asked.on && asked.effort) body.reasoning_effort = nearest(asked.effort, levels);
    else if (!asked.on && model.startsWith("grok-4.3")) body.reasoning_effort = "none";
  },
  finish(body, { model }) {
    // Reasoning models answer 400 to these.
    if (!grokLevels(model)) return;
    delete body.stop;
    delete body.presence_penalty;
    delete body.frequency_penalty;
  },
};

const groq: ChatVendor = {
  type: "groq",
  label: "Groq",
  baseUrl: "https://api.groq.com/openai/v1",
  maxTokensField: "max_completion_tokens",
  replay: drop,
  // Qwen only switches reasoning on (`default`) or off; gpt-oss takes the usual levels.
  reasoning(body, asked, model) {
    if (!asked) return;
    if (model.includes("qwen")) body.reasoning_effort = asked.on ? "default" : "none";
    else if (model.includes("gpt-oss") && asked.on && asked.effort) {
      body.reasoning_effort = upToHigh(asked.effort);
    }
  },
};

const cerebras: ChatVendor = {
  type: "cerebras",
  label: "Cerebras",
  baseUrl: "https://api.cerebras.ai/v1",
  maxTokensField: "max_completion_tokens",
  replay: drop,
  reasoning: effort((model) => /gpt-oss|qwen|glm/.test(model), upToHigh),
};

const deepseek: ChatVendor = {
  type: "deepseek",
  label: "DeepSeek",
  baseUrl: "https://api.deepseek.com",
  maxTokensField: "max_tokens",
  replay: () => "require",
  reasoning(body, asked, model) {
    thinkingType(body, asked, model);
    if (asked?.on && asked.effort) {
      body.reasoning_effort = asked.effort === "minimal" ? "low" : asked.effort;
    }
  },
};

const mistralTakesEffort = (model: string) => /^mistral-(small|medium)/.test(model);

const mistral: ChatVendor = {
  type: "mistral",
  label: "Mistral",
  baseUrl: "https://api.mistral.ai/v1",
  maxTokensField: "max_tokens",
  promptCacheKey: true,
  replay: drop,
  reasoning(body, asked, model) {
    if (!asked) return;
    if (model.startsWith("mistral-large-4")) {
      // Large 4 has levels but no `none`.
      if (asked.on && asked.effort) {
        body.reasoning_effort = nearest(asked.effort, ["low", "medium", "high"]);
      }
    } else if (mistralTakesEffort(model)) body.reasoning_effort = asked.on ? "high" : "none";
    else if (model.startsWith("magistral") && asked.on) body.prompt_mode = "reasoning";
  },
  finish(body, { sessionId }) {
    // Mistral validates strictly and reports usage on the last chunk without being asked.
    delete body.stream_options;
    delete body.user;
    if (body.seed !== undefined) {
      body.random_seed = body.seed;
      delete body.seed;
    }
    if (sessionId) body.prompt_cache_key ??= cacheKey(sessionId);
    normalizeToolCallIds(body);
  },
  sessionHeaders: (id) => ({ "x-affinity": id }),
  answer: toOpenAiShape,
};

const together: ChatVendor = {
  type: "together",
  label: "Together AI",
  baseUrl: "https://api.together.ai/v1",
  maxTokensField: "max_tokens",
  topK: true,
  replay: keep,
  reasoning(body, asked) {
    if (asked) body.reasoning = { enabled: asked.on };
  },
};

const fireworks: ChatVendor = {
  type: "fireworks",
  label: "Fireworks AI",
  baseUrl: "https://api.fireworks.ai/inference/v1",
  maxTokensField: "max_completion_tokens",
  promptCacheKey: true,
  topK: true,
  replay: (model) => (model.includes("kimi-k3") ? "require" : "keep"),
  reasoning: effort(),
  sessionHeaders: affinityHeaders,
};

const zai: ChatVendor = {
  type: "zai",
  label: "Z.AI (GLM Coding Plan)",
  baseUrl: "https://api.z.ai/api/coding/paas/v4",
  maxTokensField: "max_tokens",
  replay: keep,
  reasoning(body, asked, model) {
    if (!asked) return;
    body.thinking = asked.on ? { type: "enabled", clear_thinking: false } : { type: "disabled" };
    if (asked.on && asked.effort && /^glm-(5\.[2-9]|[6-9])/.test(model)) {
      body.reasoning_effort = asked.effort;
    }
  },
  finish(body, { model, stream }) {
    // Without it tool-call arguments arrive in one piece at the end (GLM 4.5 does not take it).
    if (stream && Array.isArray(body.tools) && !model.startsWith("glm-4.5"))
      body.tool_stream = true;
  },
};

const isKimiK3 = (model: string) => /^(kimi-)?k3(\.\d+)?(-|$)/.test(model);

const moonshotai: ChatVendor = {
  type: "moonshotai",
  label: "Moonshot AI (Kimi)",
  baseUrl: "https://api.moonshot.ai/v1",
  maxTokensField: "max_tokens",
  replay: (model) => (isKimiK3(model) || model.startsWith("kimi-k2.6") ? "require" : "keep"),
  reasoning(body, asked, model) {
    if (!asked) return;
    if (isKimiK3(model)) {
      if (asked.on && asked.effort) body.reasoning_effort = asked.effort;
    } else if (asked.on || !model.startsWith("kimi-k2.7-code")) {
      thinkingType(body, asked, model);
    }
  },
};

const huggingface: ChatVendor = {
  type: "huggingface",
  label: "Hugging Face",
  baseUrl: "https://router.huggingface.co/v1",
  maxTokensField: "max_completion_tokens",
  replay: keep,
  reasoning: effort(undefined, upToHigh),
};

const nvidia: ChatVendor = {
  type: "nvidia",
  label: "NVIDIA NIM",
  baseUrl: "https://integrate.api.nvidia.com/v1",
  maxTokensField: "max_tokens",
  replay: keep,
  // Of NIM's models, only Nemotron 3 Super is known here to take an effort.
  reasoning(body, asked, model) {
    if (!asked || !model.includes("nemotron-3-super")) return;
    if (!asked.on) body.reasoning_effort = "none";
    else if (asked.effort) body.reasoning_effort = nearest(asked.effort, ["low", "high"]);
  },
  headers: { "nvcf-poll-seconds": "3600" },
};

const baseten: ChatVendor = {
  type: "baseten",
  label: "Baseten",
  baseUrl: "https://inference.baseten.co/v1",
  maxTokensField: "max_tokens",
  replay: keep,
  reasoning(body, asked, model) {
    if (!asked) return;
    body.chat_template_args = { enable_thinking: asked.on };
    if (asked.on && asked.effort && /gpt-oss|GLM-5\.2/i.test(model)) {
      body.reasoning_effort = asked.effort;
    }
  },
  sessionHeaders: affinityHeaders,
};

const xiaomi: ChatVendor = {
  type: "xiaomi",
  label: "Xiaomi MiMo",
  baseUrl: "https://api.xiaomimimo.com/v1",
  maxTokensField: "max_completion_tokens",
  replay: () => "require",
  reasoning: thinkingType,
};

/** A model host that takes an effort only for the gpt-oss models it serves. */
const host = (type: string, label: string, baseUrl: string): ChatVendor => ({
  type,
  label,
  baseUrl,
  maxTokensField: "max_tokens",
  replay: keep,
  reasoning(body, asked, model) {
    if (asked?.on && asked.effort && model.includes("gpt-oss")) {
      body.reasoning_effort = upToHigh(asked.effort);
    }
  },
});

/** A gateway that reads OpenRouter's `reasoning` object. */
const gateway = (type: string, label: string, baseUrl: string): ChatVendor => ({
  ...host(type, label, baseUrl),
  cacheControl: true,
  reasoning: openrouter.reasoning,
});

/** `reasoning_effort` on the vendor's scale; switching reasoning off is left to the vendor. */
const levels =
  (scale: readonly string[]): ChatVendor["reasoning"] =>
  (body, asked) => {
    if (asked?.on && asked.effort) body.reasoning_effort = nearest(asked.effort, scale);
  };

const sambanova = host("sambanova", "SambaNova", "https://api.sambanova.ai/v1");
const deepinfra = host("deepinfra", "DeepInfra", "https://api.deepinfra.com/v1/openai");
const nebius = host("nebius", "Nebius Token Factory", "https://api.tokenfactory.nebius.com/v1");
const siliconflow = host("siliconflow", "SiliconFlow", "https://api.siliconflow.com/v1");
const chutes = host("chutes", "Chutes", "https://llm.chutes.ai/v1");
const hyperbolic = host("hyperbolic", "Hyperbolic", "https://api.hyperbolic.xyz/v1");
const digitalocean = host("digitalocean", "DigitalOcean", "https://inference.do-ai.run/v1");
const scaleway = host("scaleway", "Scaleway", "https://api.scaleway.ai/v1");
const wandb = host("wandb", "Weights & Biases", "https://api.inference.wandb.ai/v1");
const aimlapi = host("aimlapi", "AI/ML API", "https://api.aimlapi.com/v1");
const qianfan = host("qianfan", "Baidu Qianfan", "https://qianfan.baidubce.com/v2");

const novita: ChatVendor = {
  ...host("novita", "Novita AI", "https://api.novita.ai/openai/v1"),
  replay: (model) => (/deepseek-(v3\.|r1)/.test(model) ? "require" : "keep"),
};

const kilo = gateway("kilo", "Kilo Gateway", "https://api.kilo.ai/api/gateway");
const cline = gateway("cline", "Cline", "https://api.cline.bot/api/v1");

const zenmux: ChatVendor = {
  ...host("zenmux", "ZenMux", "https://zenmux.ai/api/v1"),
  reasoning: effort(),
};

const nanogpt: ChatVendor = {
  ...host("nanogpt", "NanoGPT", "https://nano-gpt.com/api/v1"),
  reasoning: effort(),
};

const venice: ChatVendor = {
  ...host("venice", "Venice", "https://api.venice.ai/api/v1"),
  reasoning(body, asked) {
    if (!asked) return;
    if (!asked.on) {
      const own = isRecord(body.venice_parameters) ? body.venice_parameters : {};
      body.venice_parameters = { ...own, disable_thinking: true };
    } else if (asked.effort) body.reasoning_effort = asked.effort;
  },
};

const synthetic: ChatVendor = {
  ...host("synthetic", "Synthetic", "https://api.synthetic.new/openai/v1"),
  reasoning: levels(["minimal", "low", "medium", "high", "xhigh"]),
};

const stepfun: ChatVendor = {
  ...host("stepfun", "StepFun", "https://api.stepfun.ai/v1"),
  reasoning: levels(["low", "medium", "high"]),
};

const ollamaCloud: ChatVendor = {
  ...host("ollama-cloud", "Ollama Cloud", "https://ollama.com/v1"),
  replay: (model) => (model.startsWith("glm-5.2") ? "keep" : "drop"),
  reasoning: effort(undefined, upToHigh),
};

const alibabaCodingPlan: ChatVendor = {
  ...host(
    "alibaba-coding-plan",
    "Alibaba Coding Plan (Qwen)",
    "https://coding-intl.dashscope.aliyuncs.com/v1",
  ),
  reasoning(body, asked) {
    if (asked) body.enable_thinking = asked.on;
  },
};

const volcengine: ChatVendor = {
  ...host("volcengine", "Volcengine Ark (Doubao)", "https://ark.cn-beijing.volces.com/api/v3"),
  reasoning: thinkingType,
};

const kimiCoding: ChatVendor = {
  ...moonshotai,
  type: "kimi-coding",
  label: "Kimi Coding Plan",
  baseUrl: "https://api.kimi.com/coding/v1",
  promptCacheKey: true,
  // The coding endpoint's own ids (kimi.com/code docs, models): all take low/high/max except the
  // highspeed K2.7, and K3.1 Pro and that one cannot stop thinking.
  reasoning(body, asked, model) {
    if (!asked) return;
    const fixed = model === "kimi-for-coding-highspeed";
    if (!asked.on) {
      if (!fixed && !model.startsWith("k3.1")) body.thinking = { type: "disabled" };
      return;
    }
    // The K3 ids do not use `thinking`.
    if (!isKimiK3(model)) body.thinking = { type: "enabled" };
    if (!fixed && asked.effort) {
      const up = { medium: "high", xhigh: "max" }[asked.effort as "medium" | "xhigh"];
      body.reasoning_effort = up ?? nearest(asked.effort, ["low", "high", "max"]);
    }
  },
};

const zhipuCoding: ChatVendor = {
  ...zai,
  type: "zhipu-coding",
  label: "Zhipu BigModel (GLM Coding Plan, China)",
  baseUrl: "https://open.bigmodel.cn/api/coding/paas/v4",
};

/** Vendors reached through their Anthropic-compatible Messages API. */
const minimax = createAnthropicAdapter({
  type: "minimax",
  label: "MiniMax",
  defaultBaseUrl: "https://api.minimax.io/anthropic/v1",
  headers: (token) => ({ "x-api-key": token }),
});

const minimaxCn = createAnthropicAdapter({
  type: "minimax-cn",
  label: "MiniMax (China)",
  defaultBaseUrl: "https://api.minimaxi.com/anthropic/v1",
  headers: (token) => ({ "x-api-key": token }),
});

const vercelAiGateway = createAnthropicAdapter({
  type: "vercel-ai-gateway",
  label: "Vercel AI Gateway",
  defaultBaseUrl: "https://ai-gateway.vercel.sh/v1",
  headers: (token) => ({ "x-api-key": token }),
});

export const VENDOR_ADAPTERS: readonly ProviderAdapter[] = [
  ...[openai, openrouter, google, xai, groq, cerebras, deepseek, mistral].map(createChatAdapter),
  ...[together, fireworks, zai, moonshotai, huggingface, nvidia, baseten, xiaomi].map(
    createChatAdapter,
  ),
  ...[sambanova, deepinfra, novita, nebius, siliconflow, chutes, hyperbolic, venice].map(
    createChatAdapter,
  ),
  ...[synthetic, stepfun, alibabaCodingPlan, kimiCoding, zhipuCoding, volcengine, qianfan].map(
    createChatAdapter,
  ),
  ...[ollamaCloud, kilo, cline, zenmux, nanogpt, aimlapi, digitalocean, scaleway, wandb].map(
    createChatAdapter,
  ),
  minimax,
  minimaxCn,
  vercelAiGateway,
];
