import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exec } from "node:child_process";
import Anthropic from "@anthropic-ai/sdk";
import { extractDocument } from "./lib/extract.js";
import {
  LANGUAGES,
  STANDARD_LIST,
  STANDARDS,
  buildPrompts,
} from "./lib/standards.js";
import { buildDemoOutput, chunkForStreaming } from "./lib/demo.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const RUNTIME_DIR = path.join(ROOT, "runtime");
const PID_FILE = path.join(RUNTIME_DIR, "server.pid");
const APP_ID = "translation-standards-studio";
const VERSION = "1.0.1";
const BASE_PORT = Number(process.env.PORT || 4173);
const CLOUD_MARKERS = [
  "RENDER",
  "RAILWAY_ENVIRONMENT_ID",
  "RAILWAY_ENVIRONMENT",
  "FLY_APP_NAME",
  "ZEABUR_SERVICE_ID",
  "KOYEB_APP_ID",
  "DYNO",
];
const onCloudHost =
  CLOUD_MARKERS.some((name) => Boolean(process.env[name])) ||
  process.env.NODE_ENV === "production";
const LISTEN_HOST = process.env.HOST || (onCloudHost ? "0.0.0.0" : "127.0.0.1");
const MAX_JSON_BYTES = 48 * 1024 * 1024;
const MAX_TEXT_CHARS = 120_000;
const DEFAULT_MODEL = "claude-opus-5-5";
const MODELS = new Set([
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
]);
const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);
const LANGUAGE_CODES = new Set(LANGUAGES.map((language) => language.code));

function writePidFile() {
  try {
    fs.mkdirSync(RUNTIME_DIR, { recursive: true });
    fs.writeFileSync(PID_FILE, `${process.pid}\n`, "utf8");
  } catch (error) {
    console.warn("无法写入进程文件：", error.message);
  }
}

function removePidFile() {
  try {
    if (!fs.existsSync(PID_FILE)) return;
    const stored = fs.readFileSync(PID_FILE, "utf8").trim();
    if (stored === String(process.pid)) fs.unlinkSync(PID_FILE);
  } catch {
    // A stale PID file is harmless; the stop script validates the process.
  }
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readJson(req, limit = MAX_JSON_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("请求内容过大"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error("请求格式不是有效 JSON"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

const PROTOCOLS = new Set(["auto", "anthropic", "openai"]);

function detectProtocol(baseURL, requested = "auto") {
  const wanted = String(requested || "auto").toLowerCase();
  if (wanted === "anthropic" || wanted === "openai") return wanted;
  const raw = String(baseURL || "").trim();
  if (!raw) return "anthropic";
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "anthropic";
  }
  const pathname = url.pathname.replace(/\/+$/, "").toLowerCase();
  const host = url.hostname.toLowerCase();
  if (host === "api.anthropic.com" || /\/anthropic(\/|$)/.test(pathname)) {
    return "anthropic";
  }
  if (
    /\/v\d+$/.test(pathname) ||
    /\/openai(\/|$)/.test(pathname) ||
    /\/compatible-mode(\/|$)/.test(pathname) ||
    /\/chat\/completions$/.test(pathname)
  ) {
    return "openai";
  }
  return "anthropic";
}

function normalizeBaseUrl(value, protocol = "anthropic") {
  let base = String(value || "").trim();
  if (!base) {
    return protocol === "openai" ? "https://api.openai.com/v1" : undefined;
  }
  if (!/^https?:\/\//i.test(base)) {
    throw Object.assign(new Error("API Base URL 必须以 http:// 或 https:// 开头"), {
      statusCode: 400,
    });
  }
  base = base.replace(/\/+$/, "");
  if (protocol === "anthropic") {
    base = base.replace(/\/v1\/messages$/i, "");
    base = base.replace(/\/v1$/i, "");
  } else {
    base = base.replace(/\/chat\/completions$/i, "");
    let url;
    try {
      url = new URL(base);
    } catch {
      throw Object.assign(new Error("API Base URL 格式不正确"), { statusCode: 400 });
    }
    if (url.pathname === "" || url.pathname === "/") base += "/v1";
  }
  return base;
}

function requestCredentials(req, body = {}) {
  const headerKey =
    typeof req.headers["x-anthropic-key"] === "string"
      ? req.headers["x-anthropic-key"].trim()
      : "";
  const apiKey =
    headerKey ||
    String(body.apiKey || "").trim() ||
    String(process.env.ANTHROPIC_API_KEY || "").trim() ||
    String(process.env.OPENAI_API_KEY || "").trim() ||
    undefined;

  const authToken = apiKey
    ? undefined
    : String(process.env.ANTHROPIC_AUTH_TOKEN || "").trim() || undefined;

  const headerBase =
    typeof req.headers["x-anthropic-base-url"] === "string"
      ? req.headers["x-anthropic-base-url"]
      : "";
  const baseURL =
    headerBase ||
    String(body.baseURL || "").trim() ||
    String(process.env.ANTHROPIC_BASE_URL || "").trim() ||
    String(process.env.OPENAI_BASE_URL || "").trim() ||
    "";

  const headerProtocol =
    typeof req.headers["x-api-protocol"] === "string"
      ? req.headers["x-api-protocol"].trim().toLowerCase()
      : "";
  const requestedProtocol = String(body.protocol || headerProtocol || "auto").toLowerCase();
  const protocol = PROTOCOLS.has(requestedProtocol) ? requestedProtocol : "auto";

  return { apiKey, authToken, baseURL, protocol };
}

function makeProvider(credentials, { timeout = 10 * 60 * 1000, maxRetries = 2 } = {}) {
  if (!credentials.apiKey && !credentials.authToken) {
    throw Object.assign(
      new Error("尚未配置 API 密钥。请点击右上角“设置”填写密钥，或启用演示模式。"),
      { statusCode: 401, code: "NO_API_KEY" },
    );
  }
  const kind = detectProtocol(credentials.baseURL, credentials.protocol);
  const baseURL = normalizeBaseUrl(credentials.baseURL, kind);
  if (kind === "openai") {
    return {
      kind,
      baseURL,
      apiKey: credentials.apiKey || credentials.authToken,
      authToken: credentials.authToken,
      timeout,
    };
  }
  return {
    kind,
    baseURL,
    client: new Anthropic({
      apiKey: credentials.apiKey,
      authToken: credentials.authToken,
      baseURL,
      timeout,
      maxRetries,
    }),
  };
}

function publicError(error) {
  if (error.provider === "openai") {
    const status = error.statusCode || 500;
    if (status === 401) {
      return { status: 401, code: "AUTH", message: "API 密钥无效或已过期，请检查设置。" };
    }
    if (status === 403) {
      return { status: 403, code: "PERMISSION", message: "该 API 密钥没有访问所选模型的权限。" };
    }
    if (status === 404) {
      return {
        status: 404,
        code: "NOT_FOUND",
        message:
          "找不到所选模型或接口地址。请检查模型 ID 与 Base URL；OpenAI 兼容端点的 Base URL 通常以 /v1 结尾（例如 https://api.deepseek.com/v1）。",
      };
    }
    if (status === 429) {
      return { status: 429, code: "RATE_LIMIT", message: "请求过于频繁或额度不足，请稍后重试。" };
    }
    if (status >= 500) {
      return {
        status: 502,
        code: "CONNECTION",
        message: `翻译 API 暂时不可用（${status}）：${error.message}`,
      };
    }
    return {
      status,
      code: "API_ERROR",
      message: `翻译 API 返回错误（${status}）：${error.message}`,
    };
  }
  if (error instanceof Anthropic.AuthenticationError) {
    return { status: 401, code: "AUTH", message: "API 密钥或令牌无效、已过期，请检查设置。" };
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return { status: 403, code: "PERMISSION", message: "该 API 密钥没有访问所选模型的权限。" };
  }
  if (error instanceof Anthropic.NotFoundError) {
    return {
      status: 404,
      code: "NOT_FOUND",
      message:
        "找不到所选模型或接口地址，请检查模型名称与 Base URL。若这是 OpenAI 兼容端点（Base URL 常以 /v1 结尾），请在设置中把接口类型改为“OpenAI 兼容”。",
    };
  }
  if (error instanceof Anthropic.RateLimitError) {
    return { status: 429, code: "RATE_LIMIT", message: "请求过于频繁或额度不足，请稍后重试。" };
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return { status: 502, code: "CONNECTION", message: "无法连接到翻译 API，请检查网络或 Base URL。" };
  }
  if (error instanceof Anthropic.APIError) {
    return {
      status: error.status || 500,
      code: "API_ERROR",
      message: `翻译 API 返回错误（${error.status || "未知"}）：${error.message}`,
    };
  }
  return {
    status: error.statusCode || 500,
    code: error.code || "SERVER_ERROR",
    message: error.message || "服务器发生未知错误",
  };
}

function openAIEndpoint(baseURL) {
  return `${String(baseURL || "").replace(/\/+$/, "")}/chat/completions`;
}

function openAIHeaders(provider) {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${provider.apiKey}`,
  };
}

async function openAIHttpError(response) {
  const raw = await response.text().catch(() => "");
  let message = raw.slice(0, 2000);
  try {
    const parsed = JSON.parse(raw);
    message =
      parsed?.error?.message ||
      parsed?.message ||
      (typeof parsed?.error === "string" ? parsed.error : message);
  } catch {
    // Keep the raw body; many compatible endpoints return plain text.
  }
  const error = new Error(String(message || "").trim() || `HTTP ${response.status}`);
  error.statusCode = response.status;
  error.provider = "openai";
  return error;
}

function openAIUsage(usage) {
  if (!usage || typeof usage !== "object") return null;
  return {
    inputTokens: usage.prompt_tokens || 0,
    outputTokens: usage.completion_tokens || 0,
    cacheReadTokens: usage.prompt_cache_hit_tokens || 0,
    cacheWriteTokens: 0,
  };
}

function openAITextOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : part?.text || ""))
      .join("");
  }
  return "";
}

async function openAIChat(provider, payload, { signal, timeout = 60_000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const response = await fetch(openAIEndpoint(provider.baseURL), {
      method: "POST",
      headers: openAIHeaders(provider),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) throw await openAIHttpError(response);
    return response;
  } catch (error) {
    if (error.name === "AbortError" && !signal?.aborted) {
      throw Object.assign(new Error("翻译 API 请求超时，请检查网络或端点"), {
        statusCode: 504,
        provider: "openai",
      });
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

async function testOpenAI(provider, model) {
  const base = {
    model,
    messages: [{ role: "user", content: "ping" }],
    stream: false,
  };
  const variants = [
    { ...base, max_tokens: 1 },
    { ...base, max_completion_tokens: 1 },
    base,
  ];
  let lastError;
  for (const payload of variants) {
    try {
      const response = await openAIChat(provider, payload, { timeout: 30_000 });
      const data = await response.json().catch(() => ({}));
      return {
        protocol: "openai",
        inputTokens: data?.usage?.prompt_tokens || null,
      };
    } catch (error) {
      lastError = error;
      const retryable =
        error.statusCode === 400 &&
        /max_token|max_completion_token|unsupported|unknown|extra|unexpected/i.test(
          error.message || "",
        );
      if (!retryable) throw error;
    }
  }
  throw lastError;
}

function sseStart(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write(": connected\n\n");
}

function sseSend(res, event, data) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function validateTask(body) {
  const standardId = String(body.standardId || "");
  if (!STANDARDS[standardId]) {
    throw Object.assign(new Error("请选择有效的翻译标准"), { statusCode: 400 });
  }
  const text = String(body.text || "").replace(/\r\n?/g, "\n");
  if (!text.trim()) {
    throw Object.assign(new Error("源文本为空"), { statusCode: 400 });
  }
  if (Array.from(text).length > MAX_TEXT_CHARS) {
    throw Object.assign(
      new Error(`源文本超过 ${MAX_TEXT_CHARS.toLocaleString()} 字符，请分段翻译，以免输出被截断。`),
      { statusCode: 413 },
    );
  }
  const sourceLang = String(body.sourceLang || "auto");
  const targetLang = String(body.targetLang || "");
  if (sourceLang !== "auto" && !LANGUAGE_CODES.has(sourceLang)) {
    throw Object.assign(new Error("源语不在支持范围内"), { statusCode: 400 });
  }
  if (!LANGUAGE_CODES.has(targetLang)) {
    throw Object.assign(new Error("请选择支持的目标语言"), { statusCode: 400 });
  }
  if (sourceLang === targetLang) {
    throw Object.assign(new Error("源语与目标语不能相同"), { statusCode: 400 });
  }
  const model = String(body.model || DEFAULT_MODEL).trim();
  if (!model || model.toLowerCase() === "custom") {
    throw Object.assign(
      new Error("请填写实际的模型 ID（例如 deepseek-chat），不要使用占位值 custom"),
      { statusCode: 400 },
    );
  }
  if (!MODELS.has(model) && !/^[a-zA-Z0-9._:/@()[\]-]{2,160}$/.test(model)) {
    throw Object.assign(new Error("模型名称格式不正确"), { statusCode: 400 });
  }
  const effort = EFFORTS.has(body.effort) ? body.effort : "high";
  return {
    standardId,
    text,
    sourceLang,
    targetLang,
    fileName: String(body.fileName || "").slice(0, 300),
    model,
    effort,
    useFallback: Boolean(body.useFallback),
    demo: Boolean(body.demo),
    domain: String(body.domain || "").slice(0, 300),
    audience: String(body.audience || "").slice(0, 500),
    style: String(body.style || "").slice(0, 500),
    glossary: String(body.glossary || "").slice(0, 8000),
    requirements: String(body.requirements || "").slice(0, 5000),
  };
}

async function handleTranslate(req, res) {
  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    json(res, error.statusCode || 400, { error: error.message });
    return;
  }

  let task;
  try {
    task = validateTask(body);
  } catch (error) {
    json(res, error.statusCode || 400, { error: error.message });
    return;
  }

  if (task.demo) {
    sseStart(res);
    const output = buildDemoOutput(task);
    sseSend(res, "meta", {
      standardId: task.standardId,
      model: "demo",
      demo: true,
      startedAt: new Date().toISOString(),
    });
    for (const chunk of chunkForStreaming(output)) {
      if (res.destroyed || res.writableEnded) return;
      sseSend(res, "delta", { text: chunk });
      await new Promise((resolve) => setTimeout(resolve, 18));
    }
    sseSend(res, "done", {
      demo: true,
      usage: null,
      stopReason: "end_turn",
      model: "demo",
    });
    res.end();
    return;
  }

  let provider;
  try {
    const credentials = requestCredentials(req, body);
    provider = makeProvider(credentials);
  } catch (error) {
    const info = publicError(error);
    json(res, info.status, { error: info.message, code: info.code });
    return;
  }

  const { system, user } = buildPrompts(task);

  sseStart(res);
  const controller = new AbortController();
  let finished = false;
  const keepAlive = setInterval(() => {
    if (!res.writableEnded) res.write(": keep-alive\n\n");
  }, 15_000);

  const cleanup = () => {
    clearInterval(keepAlive);
    if (!finished) controller.abort();
  };
  res.on("close", cleanup);

  sseSend(res, "meta", {
    standardId: task.standardId,
    model: task.model,
    effort: task.effort,
    protocol: provider.kind,
    demo: false,
    startedAt: new Date().toISOString(),
  });

  try {
    const result =
      provider.kind === "openai"
        ? await runOpenAITranslation(provider, task, system, user, res, controller)
        : await runAnthropicTranslation(provider, task, system, user, res, controller);
    finished = true;

    if (result.refusal) {
      sseSend(res, "error", {
        code: "REFUSAL",
        message: `模型拒绝处理这段内容${result.refusal.category ? `（${result.refusal.category}）` : ""}。请检查文本内容后重试。`,
      });
      res.end();
      return;
    }

    sseSend(res, "done", {
      demo: false,
      model: result.model || task.model,
      stopReason: result.stopReason || "end_turn",
      warning: result.warning || null,
      usage: result.usage || null,
    });
    res.end();
  } catch (error) {
    finished = true;
    if (controller.signal.aborted || res.destroyed) {
      if (!res.writableEnded) res.end();
      return;
    }
    const info = publicError(error);
    sseSend(res, "error", { code: info.code, message: info.message });
    res.end();
  } finally {
    clearInterval(keepAlive);
  }
}

function shouldRetryAnthropicParams(error) {
  if (!(error?.status === 400)) return false;
  return /output_config|effort|cache_control|max_tokens|unexpected|unknown|unsupported|unrecognized|extra (?:field|parameter)/i.test(
    error.message || "",
  );
}

async function runAnthropicTranslation(provider, task, system, user, res, controller) {
  const useBetaFallback = task.useFallback && task.model === DEFAULT_MODEL;
  const variants = [
    { maxTokens: 64_000, systemBlocks: true, outputConfig: true, beta: useBetaFallback },
    { maxTokens: 64_000, systemBlocks: true, outputConfig: false, beta: useBetaFallback },
    { maxTokens: 64_000, systemBlocks: false, outputConfig: false, beta: false },
    { maxTokens: 8_192, systemBlocks: false, outputConfig: false, beta: false },
  ];

  let lastError;
  for (const variant of variants) {
    const params = {
      model: task.model,
      max_tokens: variant.maxTokens,
      system: variant.systemBlocks
        ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }]
        : system,
      messages: [{ role: "user", content: user }],
    };
    if (variant.outputConfig) params.output_config = { effort: task.effort };

    let received = false;
    try {
      const stream = variant.beta
        ? provider.client.beta.messages.stream(
            {
              ...params,
              betas: ["server-side-fallback-2026-07-01"],
              fallbacks: "default",
            },
            { signal: controller.signal },
          )
        : provider.client.messages.stream(params, { signal: controller.signal });

      for await (const event of stream) {
        if (res.destroyed || res.writableEnded) return { model: task.model };
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          received = true;
          sseSend(res, "delta", { text: event.delta.text });
        }
      }

      const final = await stream.finalMessage();
      if (final.stop_reason === "refusal") {
        return { refusal: { category: final.stop_details?.category || "" } };
      }
      return {
        model: final.model,
        stopReason: final.stop_reason,
        warning:
          final.stop_reason === "max_tokens"
            ? "译文达到单次输出上限，可能不完整。请分段后重新生成。"
            : null,
        usage: final.usage
          ? {
              inputTokens: final.usage.input_tokens,
              outputTokens: final.usage.output_tokens,
              cacheReadTokens: final.usage.cache_read_input_tokens || 0,
              cacheWriteTokens: final.usage.cache_creation_input_tokens || 0,
            }
          : null,
      };
    } catch (error) {
      lastError = error;
      if (received || controller.signal.aborted || res.destroyed) throw error;
      if (!shouldRetryAnthropicParams(error)) throw error;
    }
  }
  throw lastError;
}

async function runOpenAITranslation(provider, task, system, user, res, controller) {
  const base = {
    model: task.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    stream: true,
  };
  const variants = [
    { ...base, max_tokens: 16_384 },
    { ...base, max_tokens: 8_192 },
    base,
  ];

  let response;
  let lastError;
  for (const payload of variants) {
    try {
      response = await openAIChat(provider, payload, { signal: controller.signal, timeout: 10 * 60_000 });
      break;
    } catch (error) {
      lastError = error;
      if (controller.signal.aborted) throw error;
      const retryable =
        error.statusCode === 400 &&
        /max_token|max_completion_token|unsupported|unknown|extra|unexpected/i.test(
          error.message || "",
        );
      if (!retryable) throw error;
    }
  }
  if (!response) throw lastError;

  const contentType = String(response.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("text/event-stream")) {
    // Some compatible endpoints ignore stream:true and return one JSON object.
    const data = await response.json().catch(() => null);
    if (!data) {
      throw Object.assign(new Error("翻译 API 返回了无法解析的响应"), {
        statusCode: 502,
        provider: "openai",
      });
    }
    const choice = data.choices?.[0];
    const text = openAITextOf(choice?.message?.content);
    if (text) sseSend(res, "delta", { text });
    return {
      model: data.model || task.model,
      stopReason: choice?.finish_reason || "end_turn",
      warning:
        choice?.finish_reason === "length"
          ? "译文达到单次输出上限，可能不完整。请分段后重新生成。"
          : null,
      usage: openAIUsage(data.usage),
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finishReason = "";
  let usage = null;

  while (true) {
    if (res.destroyed || res.writableEnded) {
      await reader.cancel().catch(() => {});
      break;
    }
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let event;
      try {
        event = JSON.parse(data);
      } catch {
        continue;
      }
      if (event.error) {
        const message =
          typeof event.error === "string"
            ? event.error
            : event.error.message || "翻译 API 返回流式错误";
        const error = new Error(message);
        error.provider = "openai";
        error.statusCode = 502;
        throw error;
      }
      const choice = event.choices?.[0];
      const text = openAITextOf(choice?.delta?.content);
      if (text) sseSend(res, "delta", { text });
      if (choice?.finish_reason) finishReason = choice.finish_reason;
      if (event.usage) usage = openAIUsage(event.usage);
    }
  }

  return {
    model: task.model,
    stopReason: finishReason || "end_turn",
    warning:
      finishReason === "length"
        ? "译文达到单次输出上限，可能不完整。请分段后重新生成。"
        : null,
    usage,
  };
}

async function handleTest(req, res) {
  let body;
  try {
    body = await readJson(req, 1024 * 1024);
  } catch (error) {
    json(res, error.statusCode || 400, { error: error.message });
    return;
  }
  try {
    const credentials = requestCredentials(req, body);
    const provider = makeProvider(credentials, { timeout: 30_000, maxRetries: 0 });
    const model = String(body.model || DEFAULT_MODEL).trim();
    if (!model || model.toLowerCase() === "custom") {
      throw Object.assign(
        new Error("请填写实际的模型 ID（例如 deepseek-chat），不要使用占位值 custom"),
        { statusCode: 400 },
      );
    }

    let result;
    if (provider.kind === "openai") {
      result = await testOpenAI(provider, model);
    } else {
      result = await testAnthropic(provider, model);
    }

    json(res, 200, {
      ok: true,
      model,
      protocol: result.protocol,
      inputTokens: result.inputTokens,
      message:
        result.protocol === "openai"
          ? "连接成功，密钥与模型可用（OpenAI 兼容协议）。"
          : "连接成功，密钥与模型可用（Anthropic 协议）。",
    });
  } catch (error) {
    const info = publicError(error);
    json(res, info.status, { error: info.message, code: info.code });
  }
}

async function testAnthropic(provider, model) {
  try {
    const result = await provider.client.messages.countTokens({
      model,
      messages: [{ role: "user", content: "ping" }],
    });
    return { protocol: "anthropic", inputTokens: result.input_tokens };
  } catch (error) {
    // Some Anthropic-compatible endpoints do not implement count_tokens.
    const missingEndpoint =
      error instanceof Anthropic.NotFoundError ||
      error?.status === 405 ||
      (error?.status === 400 && /count_tokens|unknown|unsupported|not found/i.test(error.message || ""));
    if (!missingEndpoint) throw error;

    const message = await provider.client.messages.create({
      model,
      max_tokens: 16,
      messages: [{ role: "user", content: "ping" }],
    });
    return {
      protocol: "anthropic",
      inputTokens: message.usage?.input_tokens ?? null,
    };
  }
}

async function serveStatic(req, res, pathname) {
  let requested;
  try {
    requested = decodeURIComponent(pathname);
  } catch {
    json(res, 400, { error: "路径无效" });
    return;
  }
  if (requested === "/") requested = "/index.html";
  if (requested === "/favicon.ico") requested = "/assets/icon.ico";

  const filePath = path.normalize(path.join(PUBLIC_DIR, requested));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    json(res, 403, { error: "禁止访问" });
    return;
  }

  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) throw new Error("not a file");
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    fs.createReadStream(filePath).pipe(res);
  } catch {
    json(res, 404, { error: "页面不存在" });
  }
}

async function router(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
  const { pathname } = url;

  if (req.method === "GET" && pathname === "/api/health") {
    json(res, 200, { ok: true, app: APP_ID, version: VERSION });
    return;
  }

  if (req.method === "GET" && pathname === "/api/status") {
    json(res, 200, {
      ok: true,
      app: APP_ID,
      version: VERSION,
      hasServerKey: Boolean(
        process.env.ANTHROPIC_API_KEY ||
          process.env.ANTHROPIC_AUTH_TOKEN ||
          process.env.OPENAI_API_KEY,
      ),
      serverModel: String(
        process.env.ANTHROPIC_MODEL || process.env.OPENAI_MODEL || "",
      ).trim(),
      defaultModel: DEFAULT_MODEL,
      maxTextChars: MAX_TEXT_CHARS,
      standards: STANDARD_LIST.map((standard) => ({
        id: standard.id,
        index: standard.index,
        badge: standard.badge,
        short: standard.short,
        version: standard.version,
        name: standard.name,
        zhName: standard.zhName,
        enName: standard.enName,
        region: standard.region,
        accent: standard.accent,
        tint: standard.tint,
        summary: standard.summary,
        steps: standard.steps,
        note: standard.note,
      })),
    });
    return;
  }

  if (req.method === "POST" && pathname === "/api/extract") {
    try {
      const body = await readJson(req);
      const result = await extractDocument({
        fileName: String(body.fileName || ""),
        base64: String(body.base64 || ""),
      });
      json(res, 200, { ok: true, ...result });
    } catch (error) {
      json(res, error.statusCode || 400, { error: error.message });
    }
    return;
  }

  if (req.method === "POST" && pathname === "/api/test") {
    await handleTest(req, res);
    return;
  }

  if (req.method === "POST" && pathname === "/api/translate") {
    await handleTranslate(req, res);
    return;
  }

  if (req.method === "GET" || req.method === "HEAD") {
    await serveStatic(req, res, pathname);
    return;
  }

  json(res, 405, { error: "不支持的请求方法" });
}

function openBrowser(url) {
  if (process.env.NO_OPEN === "1" || process.argv.includes("--no-open")) return;
  const command =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(command, { windowsHide: true }, () => {});
}

async function existingInstance(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(900),
    });
    if (!response.ok) return false;
    const data = await response.json();
    return data.app === APP_ID;
  } catch {
    return false;
  }
}

async function start(port, attempt = 0) {
  const server = http.createServer((req, res) => {
    router(req, res).catch((error) => {
      console.error("Unhandled request error:", error);
      if (!res.headersSent) json(res, 500, { error: "服务器内部错误" });
      else if (!res.writableEnded) res.end();
    });
  });

  server.on("error", async (error) => {
    if (error.code === "EADDRINUSE" && attempt < 9) {
      const alreadyRunning = await existingInstance(port);
      if (alreadyRunning) {
        const url = `http://127.0.0.1:${port}`;
        console.log(`\n服务已在运行：${url}\n已在浏览器中打开。`);
        openBrowser(url);
        setTimeout(() => process.exit(0), 250);
        return;
      }
      start(port + 1, attempt + 1);
      return;
    }
    console.error("无法启动本地服务：", error.message);
    process.exit(1);
  });

  server.listen(port, LISTEN_HOST, () => {
    writePidFile();
    const url = `http://${LISTEN_HOST === "0.0.0.0" ? "127.0.0.1" : LISTEN_HOST}:${port}`;
    console.log("");
    console.log("  译范 · 四标准翻译工作台");
    console.log("  ─────────────────────────────");
    console.log(`  本地地址：${url}`);
    console.log(`  版本：${VERSION}`);
    console.log("");
    console.log("  关闭此窗口或按 Ctrl+C 即可停止服务。");
    console.log("");
    openBrowser(url);
  });

  const shutdown = () => {
    console.log("\n正在停止服务…");
    removePidFile();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("exit", removePidFile);
}

start(BASE_PORT);
