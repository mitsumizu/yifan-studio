/* ================================================================== */
/* 单文件 HTML 版内置后端                                              */
/* 在不依赖 Node 服务的情况下，用浏览器直接调用翻译 API。               */
/* 由 tools/build-standalone.mjs 注入到生成的 HTML 中。                */
/* ================================================================== */

const STANDALONE_VERSION = "1.0.1-standalone";
const DEFAULT_MODEL = "claude-opus-5-5";
const MAX_TEXT_CHARS = 120000;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const PROTOCOLS = new Set(["auto", "anthropic", "openai"]);
const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);
const LANGUAGE_CODES = new Set(LANGUAGES.map((language) => language.code));
const nativeFetch = window.fetch.bind(window);
const encoder = new TextEncoder();

function appError(message, statusCode, code) {
  const error = new Error(message);
  error.statusCode = statusCode || 500;
  if (code) error.code = code;
  return error;
}

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function sseHeaders() {
  return {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
  };
}

function createSSE(signal) {
  let controllerRef = null;
  let closed = false;
  const body = new ReadableStream({
    start(controller) {
      controllerRef = controller;
    },
    cancel() {
      closed = true;
    },
  });
  const send = (event, data) => {
    if (closed || !controllerRef) return;
    try {
      controllerRef.enqueue(
        encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
      );
    } catch {
      closed = true;
    }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      controllerRef.close();
    } catch {
      /* already closed */
    }
  };
  if (signal) {
    if (signal.aborted) close();
    else signal.addEventListener("abort", close, { once: true });
  }
  return { body, send, close, isClosed: () => closed };
}

/* ------------------------------------------------------------------ */
/* 协议识别与 Base URL 规范化                                          */
/* ------------------------------------------------------------------ */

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
    return protocol === "openai" ? "https://api.openai.com/v1" : "https://api.anthropic.com";
  }
  if (!/^https?:\/\//i.test(base)) {
    throw appError("API Base URL 必须以 http:// 或 https:// 开头", 400, "BAD_BASE_URL");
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
      throw appError("API Base URL 格式不正确", 400, "BAD_BASE_URL");
    }
    if (url.pathname === "" || url.pathname === "/") base += "/v1";
  }
  return base;
}

function headerValue(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") {
    return String(headers.get(name) || "");
  }
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name.toLowerCase()) {
      return String(headers[key] ?? "");
    }
  }
  return "";
}

function credentialsFor(body, headers) {
  const apiKey =
    headerValue(headers, "x-anthropic-key").trim() ||
    String(body.apiKey || "").trim() ||
    undefined;
  const baseURL =
    headerValue(headers, "x-anthropic-base-url").trim() ||
    String(body.baseURL || "").trim();
  const requested = String(
    body.protocol || headerValue(headers, "x-api-protocol") || "auto",
  ).toLowerCase();
  return {
    apiKey,
    baseURL,
    protocol: PROTOCOLS.has(requested) ? requested : "auto",
  };
}

function makeProvider(credentials) {
  if (!credentials.apiKey) {
    throw appError(
      "尚未配置 API 密钥。请点击右上角“设置”填写密钥，或启用演示模式。",
      401,
      "NO_API_KEY",
    );
  }
  const kind = detectProtocol(credentials.baseURL, credentials.protocol);
  const baseURL = normalizeBaseUrl(credentials.baseURL, kind);
  return { kind, baseURL, apiKey: credentials.apiKey };
}

function publicError(error) {
  if (
    error &&
    (error.name === "TypeError" ||
      /failed to fetch|networkerror|load failed|network request failed/i.test(
        String(error.message || ""),
      ))
  ) {
    return {
      status: 0,
      code: "NETWORK",
      message:
        "无法连接到翻译 API。请检查网络和 Base URL，并确认该接口允许浏览器直接访问（CORS）。",
    };
  }
  const status = Number(error && error.statusCode) || 0;
  if (status === 401) {
    return {
      status: 401,
      code: error.code || "AUTH",
      message:
        error.code === "NO_API_KEY"
          ? error.message
          : "API 密钥无效或已过期，请检查设置。",
    };
  }
  if (status === 403) {
    return { status: 403, code: "PERMISSION", message: "该 API 密钥没有访问所选模型的权限。" };
  }
  if (status === 404) {
    return {
      status: 404,
      code: "NOT_FOUND",
      message: "找不到所选模型或接口地址，请检查模型 ID 与 Base URL。",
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
  if (status) {
    return {
      status,
      code: error.code || "API_ERROR",
      message: error.message || `翻译 API 返回错误（${status}）。`,
    };
  }
  return {
    status: 500,
    code: (error && error.code) || "ERROR",
    message: (error && error.message) || "发生未知错误",
  };
}

/* ------------------------------------------------------------------ */
/* HTTP 调用                                                           */
/* ------------------------------------------------------------------ */

async function readHttpError(response, provider) {
  const raw = await response.text().catch(() => "");
  let message = raw.slice(0, 2000);
  try {
    const parsed = JSON.parse(raw);
    message =
      parsed?.error?.message ||
      parsed?.message ||
      (typeof parsed?.error === "string" ? parsed.error : message);
  } catch {
    /* keep raw text */
  }
  const error = new Error(String(message || "").trim() || `HTTP ${response.status}`);
  error.statusCode = response.status;
  error.provider = provider;
  return error;
}

async function apiFetch(url, options, timeoutMs, provider, externalSignal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    const response = await nativeFetch(url, { ...options, signal: controller.signal });
    if (!response.ok) throw await readHttpError(response, provider);
    return response;
  } catch (error) {
    if (
      error.name === "AbortError" &&
      !(externalSignal && externalSignal.aborted)
    ) {
      throw appError("翻译 API 请求超时，请检查网络或端点。", 504, "TIMEOUT");
    }
    throw error;
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener("abort", onAbort);
  }
}

function isOfficialAnthropic(baseURL) {
  try {
    return new URL(baseURL).hostname.toLowerCase() === "api.anthropic.com";
  } catch {
    return false;
  }
}

function anthropicEndpoint(baseURL) {
  return `${String(baseURL || "").replace(/\/+$/, "")}/v1/messages`;
}

function anthropicHeaders(provider) {
  const headers = {
    "content-type": "application/json",
    "anthropic-version": "2023-06-01",
    "x-api-key": provider.apiKey,
  };
  if (isOfficialAnthropic(provider.baseURL)) {
    headers["anthropic-dangerous-direct-browser-access"] = "true";
  }
  return headers;
}

/* ------------------------------------------------------------------ */
/* 任务校验                                                             */
/* ------------------------------------------------------------------ */

function validateTask(body) {
  const standardId = String(body.standardId || "");
  if (!STANDARDS[standardId]) {
    throw appError("请选择有效的翻译标准", 400, "BAD_TASK");
  }
  const text = String(body.text || "").replace(/\r\n?/g, "\n");
  if (!text.trim()) {
    throw appError("源文本为空", 400, "BAD_TASK");
  }
  if (Array.from(text).length > MAX_TEXT_CHARS) {
    throw appError(
      `源文本超过 ${MAX_TEXT_CHARS.toLocaleString()} 字符，请分段翻译，以免输出被截断。`,
      413,
      "TOO_LONG",
    );
  }
  const sourceLang = String(body.sourceLang || "auto");
  const targetLang = String(body.targetLang || "");
  if (sourceLang !== "auto" && !LANGUAGE_CODES.has(sourceLang)) {
    throw appError("源语不在支持范围内", 400, "BAD_TASK");
  }
  if (!LANGUAGE_CODES.has(targetLang)) {
    throw appError("请选择支持的目标语言", 400, "BAD_TASK");
  }
  if (sourceLang === targetLang) {
    throw appError("源语与目标语不能相同", 400, "BAD_TASK");
  }
  const model = String(body.model || DEFAULT_MODEL).trim();
  if (!model || model.toLowerCase() === "custom") {
    throw appError(
      "请填写实际的模型 ID（例如 deepseek-chat），不要使用占位值 custom",
      400,
      "BAD_TASK",
    );
  }
  if (!/^[a-zA-Z0-9._:/@()[\]-]{2,160}$/.test(model)) {
    throw appError("模型名称格式不正确", 400, "BAD_TASK");
  }
  return {
    standardId,
    text,
    sourceLang,
    targetLang,
    fileName: String(body.fileName || "").slice(0, 300),
    model,
    effort: EFFORTS.has(body.effort) ? body.effort : "high",
    demo: Boolean(body.demo),
    domain: String(body.domain || "").slice(0, 300),
    audience: String(body.audience || "").slice(0, 500),
    style: String(body.style || "").slice(0, 500),
    glossary: String(body.glossary || "").slice(0, 8000),
    requirements: String(body.requirements || "").slice(0, 5000),
  };
}

/* ------------------------------------------------------------------ */
/* Anthropic Messages 协议                                             */
/* ------------------------------------------------------------------ */

async function streamAnthropic(provider, task, system, user, signal, send) {
  const variants = [
    { maxTokens: 64000, outputConfig: true },
    { maxTokens: 64000, outputConfig: false },
    { maxTokens: 8192, outputConfig: false },
  ];
  let lastError;
  for (const variant of variants) {
    const payload = {
      model: task.model,
      max_tokens: variant.maxTokens,
      stream: true,
      system,
      messages: [{ role: "user", content: user }],
    };
    if (variant.outputConfig) payload.output_config = { effort: task.effort };

    let received = false;
    try {
      const response = await apiFetch(
        anthropicEndpoint(provider.baseURL),
        {
          method: "POST",
          headers: anthropicHeaders(provider),
          body: JSON.stringify(payload),
        },
        10 * 60 * 1000,
        "anthropic",
        signal,
      );
      const result = await readAnthropicResponse(response, task, (text) => {
        received = true;
        send("delta", { text });
      });
      return result;
    } catch (error) {
      lastError = error;
      if (received || (signal && signal.aborted)) throw error;
      const retryable =
        error.statusCode === 400 &&
        /output_config|effort|cache_control|max_tokens|unexpected|unknown|unsupported|unrecognized|extra (?:field|parameter)/i.test(
          error.message || "",
        );
      if (!retryable) throw error;
    }
  }
  throw lastError;
}

async function readAnthropicResponse(response, task, onText) {
  const contentType = String(response.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("text/event-stream")) {
    const data = await response.json().catch(() => null);
    if (!data) throw appError("翻译 API 返回了无法解析的响应", 502, "BAD_RESPONSE");
    if (data.type === "error") {
      throw appError(data.error?.message || "翻译 API 返回错误", 502, "API_ERROR");
    }
    const text = Array.isArray(data.content)
      ? data.content.map((block) => block?.text || "").join("")
      : "";
    if (text) onText(text);
    return {
      model: data.model || task.model,
      stopReason: data.stop_reason || "end_turn",
      warning:
        data.stop_reason === "max_tokens"
          ? "译文达到单次输出上限，可能不完整。请分段后重新生成。"
          : null,
      usage: data.usage
        ? {
            inputTokens: data.usage.input_tokens,
            outputTokens: data.usage.output_tokens,
            cacheReadTokens: data.usage.cache_read_input_tokens || 0,
            cacheWriteTokens: data.usage.cache_creation_input_tokens || 0,
          }
        : null,
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let model = task.model;
  let stopReason = "end_turn";
  let usage = null;
  let refusal = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const raw = trimmed.slice(5).trim();
      if (!raw || raw === "[DONE]") continue;
      let event;
      try {
        event = JSON.parse(raw);
      } catch {
        continue;
      }
      if (event.type === "error") {
        throw appError(
          event.error?.message || "翻译 API 返回流式错误",
          502,
          "API_ERROR",
        );
      }
      if (event.type === "message_start" && event.message) {
        model = event.message.model || model;
        if (event.message.usage) {
          usage = {
            ...(usage || {}),
            inputTokens: event.message.usage.input_tokens,
            cacheReadTokens: event.message.usage.cache_read_input_tokens || 0,
            cacheWriteTokens: event.message.usage.cache_creation_input_tokens || 0,
          };
        }
      }
      if (
        event.type === "content_block_delta" &&
        event.delta?.type === "text_delta" &&
        event.delta.text
      ) {
        onText(event.delta.text);
      }
      if (event.type === "message_delta") {
        if (event.delta?.stop_reason) stopReason = event.delta.stop_reason;
        if (event.usage) {
          usage = {
            ...(usage || {}),
            outputTokens: event.usage.output_tokens || 0,
          };
        }
      }
      if (event.type === "message_stop" && event.stop_reason === "refusal") {
        refusal = { category: event.stop_details?.category || "" };
      }
    }
  }

  if (refusal || stopReason === "refusal") {
    return { refusal: refusal || { category: "" } };
  }
  return {
    model,
    stopReason,
    warning:
      stopReason === "max_tokens"
        ? "译文达到单次输出上限，可能不完整。请分段后重新生成。"
        : null,
    usage,
  };
}

/* ------------------------------------------------------------------ */
/* OpenAI Chat Completions 协议                                        */
/* ------------------------------------------------------------------ */

function openAITextOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : part?.text || ""))
      .join("");
  }
  return "";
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

async function streamOpenAI(provider, task, system, user, signal, send) {
  const base = {
    model: task.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    stream: true,
  };
  const variants = [
    { ...base, max_tokens: 16384 },
    { ...base, max_tokens: 8192 },
    base,
  ];
  let response;
  let lastError;
  for (const payload of variants) {
    try {
      response = await apiFetch(
        `${provider.baseURL}/chat/completions`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${provider.apiKey}`,
          },
          body: JSON.stringify(payload),
        },
        10 * 60 * 1000,
        "openai",
        signal,
      );
      break;
    } catch (error) {
      lastError = error;
      if (signal && signal.aborted) throw error;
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
    const data = await response.json().catch(() => null);
    if (!data) throw appError("翻译 API 返回了无法解析的响应", 502, "BAD_RESPONSE");
    if (data.error) {
      throw appError(
        typeof data.error === "string" ? data.error : data.error.message || "翻译 API 返回错误",
        502,
        "API_ERROR",
      );
    }
    const choice = data.choices?.[0];
    const text = openAITextOf(choice?.message?.content);
    if (text) send("delta", { text });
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
        throw appError(message, 502, "API_ERROR");
      }
      const choice = event.choices?.[0];
      const text = openAITextOf(choice?.delta?.content);
      if (text) send("delta", { text });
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

/* ------------------------------------------------------------------ */
/* /api/translate                                                      */
/* ------------------------------------------------------------------ */

async function handleTranslate(body, headers, signal) {
  let task;
  try {
    task = validateTask(body);
  } catch (error) {
    return jsonResponse(error.statusCode || 400, { error: error.message });
  }

  if (task.demo) {
    const sse = createSSE(signal);
    sse.send("meta", {
      standardId: task.standardId,
      model: "demo",
      demo: true,
      startedAt: new Date().toISOString(),
    });
    (async () => {
      const output = buildDemoOutput(task);
      for (const chunk of chunkForStreaming(output)) {
        if (sse.isClosed()) return;
        sse.send("delta", { text: chunk });
        await new Promise((resolve) => setTimeout(resolve, 18));
      }
      sse.send("done", { demo: true, usage: null, stopReason: "end_turn", model: "demo" });
      sse.close();
    })();
    return new Response(sse.body, { status: 200, headers: sseHeaders() });
  }

  let provider;
  try {
    provider = makeProvider(credentialsFor(body, headers));
  } catch (error) {
    const info = publicError(error);
    return jsonResponse(info.status || 400, { error: info.message, code: info.code });
  }

  const { system, user } = buildPrompts(task);
  const sse = createSSE(signal);
  sse.send("meta", {
    standardId: task.standardId,
    model: task.model,
    effort: task.effort,
    protocol: provider.kind,
    demo: false,
    startedAt: new Date().toISOString(),
  });

  (async () => {
    try {
      const result =
        provider.kind === "openai"
          ? await streamOpenAI(provider, task, system, user, signal, sse.send)
          : await streamAnthropic(provider, task, system, user, signal, sse.send);

      if (result.refusal) {
        sse.send("error", {
          code: "REFUSAL",
          message: `模型拒绝处理这段内容${
            result.refusal.category ? `（${result.refusal.category}）` : ""
          }。请检查文本内容后重试。`,
        });
        sse.close();
        return;
      }

      sse.send("done", {
        demo: false,
        model: result.model || task.model,
        stopReason: result.stopReason || "end_turn",
        warning: result.warning || null,
        usage: result.usage || null,
      });
      sse.close();
    } catch (error) {
      if (signal && signal.aborted) {
        sse.close();
        return;
      }
      const info = publicError(error);
      sse.send("error", { code: info.code, message: info.message });
      sse.close();
    }
  })();

  return new Response(sse.body, { status: 200, headers: sseHeaders() });
}

/* ------------------------------------------------------------------ */
/* /api/test                                                           */
/* ------------------------------------------------------------------ */

async function testAnthropic(provider, model, signal) {
  const response = await apiFetch(
    anthropicEndpoint(provider.baseURL),
    {
      method: "POST",
      headers: anthropicHeaders(provider),
      body: JSON.stringify({
        model,
        max_tokens: 16,
        messages: [{ role: "user", content: "ping" }],
      }),
    },
    45 * 1000,
    "anthropic",
    signal,
  );
  const data = await response.json().catch(() => ({}));
  if (data.type === "error") {
    throw appError(data.error?.message || "连接测试失败", 502, "API_ERROR");
  }
  return {
    protocol: "anthropic",
    inputTokens: data?.usage?.input_tokens ?? null,
  };
}

async function testOpenAI(provider, model, signal) {
  const variants = [
    { model, messages: [{ role: "user", content: "ping" }], stream: false, max_tokens: 1 },
    { model, messages: [{ role: "user", content: "ping" }], stream: false, max_completion_tokens: 1 },
    { model, messages: [{ role: "user", content: "ping" }], stream: false },
  ];
  let lastError;
  for (const payload of variants) {
    try {
      const response = await apiFetch(
        `${provider.baseURL}/chat/completions`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${provider.apiKey}`,
          },
          body: JSON.stringify(payload),
        },
        45 * 1000,
        "openai",
        signal,
      );
      const data = await response.json().catch(() => ({}));
      if (data.error) {
        throw appError(
          typeof data.error === "string" ? data.error : data.error.message || "连接测试失败",
          502,
          "API_ERROR",
        );
      }
      return { protocol: "openai", inputTokens: data?.usage?.prompt_tokens ?? null };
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

async function handleTest(body, signal) {
  let provider;
  try {
    const requested = String(body.protocol || "auto").toLowerCase();
    provider = makeProvider({
      apiKey: String(body.apiKey || "").trim() || undefined,
      baseURL: String(body.baseURL || "").trim(),
      protocol: PROTOCOLS.has(requested) ? requested : "auto",
    });
  } catch (error) {
    const info = publicError(error);
    return jsonResponse(info.status || 400, { error: info.message, code: info.code });
  }

  const model = String(body.model || DEFAULT_MODEL).trim();
  if (!model || model.toLowerCase() === "custom") {
    return jsonResponse(400, {
      error: "请填写实际的模型 ID（例如 deepseek-chat），不要使用占位值 custom",
    });
  }

  try {
    const result =
      provider.kind === "openai"
        ? await testOpenAI(provider, model, signal)
        : await testAnthropic(provider, model, signal);
    return jsonResponse(200, {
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
    return jsonResponse(info.status || 500, { error: info.message, code: info.code });
  }
}

/* ------------------------------------------------------------------ */
/* /api/extract                                                        */
/* ------------------------------------------------------------------ */

function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function decodeTextBuffer(buffer) {
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  const replacementCount = (utf8.match(/�/g) || []).length;
  if (replacementCount > Math.max(3, utf8.length * 0.002)) {
    try {
      return new TextDecoder("gb18030", { fatal: false }).decode(buffer);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

function tidyText(value) {
  return String(value || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .replace(/^﻿/, "")
    .trim();
}

async function extractPdfText(bytes) {
  const base = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
  let pdfjs;
  try {
    pdfjs = await import(`${base}pdf.min.mjs`);
  } catch {
    throw appError(
      "无法加载 PDF 解析组件（需要联网访问 CDN）。请把 PDF 内容复制为文本，或使用本地完整版。",
      400,
      "PDF_CDN",
    );
  }
  pdfjs.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`;
  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  const totalPages = doc.numPages;
  const pageTexts = [];
  for (let index = 1; index <= totalPages; index += 1) {
    const page = await doc.getPage(index);
    const content = await page.getTextContent();
    pageTexts.push(
      content.items
        .map((item) => item.str || "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    );
  }
  await doc.destroy();
  return { text: pageTexts.join("\n\n"), pages: totalPages };
}

async function handleExtract(body) {
  const base64 = String(body.base64 || "");
  if (!base64) throw appError("没有收到文件内容", 400, "BAD_FILE");
  const bytes = base64ToBytes(base64);
  if (!bytes.length) throw appError("文件为空", 400, "BAD_FILE");
  if (bytes.length > MAX_FILE_BYTES) {
    throw appError("文件超过 30 MB，请先拆分或压缩后再上传", 413, "TOO_LARGE");
  }

  const fileName = String(body.fileName || "");
  const extension = (fileName.match(/\.[^.]+$/) || [""])[0].toLowerCase();
  let text = "";
  let pages = null;
  let warnings = [];

  if ([".txt", ".md", ".markdown", ".csv", ".tsv", ".json"].includes(extension)) {
    text = decodeTextBuffer(bytes);
  } else if (extension === ".docx") {
    if (!window.mammoth || typeof window.mammoth.convertToMarkdown !== "function") {
      throw appError("DOCX 解析组件未加载，请改用 TXT 或粘贴文本。", 500, "NO_MAMMOTH");
    }
    const arrayBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    );
    const result = await window.mammoth.convertToMarkdown({ arrayBuffer });
    text = String(result.value || "").replace(/\\([\\`*_{}\[\]()#+\-.!>])/g, "$1");
    warnings = (result.messages || [])
      .filter((message) => message.type === "warning")
      .map((message) => message.message)
      .slice(0, 5);
  } else if (extension === ".pdf") {
    const result = await extractPdfText(bytes);
    text = result.text;
    pages = result.pages;
  } else if (extension === ".doc") {
    throw appError("暂不支持旧版 .doc，请用 Word 另存为 .docx 后再上传", 400, "OLD_DOC");
  } else {
    throw appError("支持 TXT、Markdown、CSV、DOCX、PDF；其他格式请先转换为文本", 400, "BAD_EXT");
  }

  text = tidyText(text);
  if (!text) {
    throw appError(
      extension === ".pdf"
        ? "没有从 PDF 中提取到文字，可能是扫描件。请先做 OCR，或改用 DOCX/TXT。"
        : "没有从文件中提取到文字",
      400,
      "EMPTY",
    );
  }

  return {
    ok: true,
    text,
    pages,
    warnings,
    characters: Array.from(text).length,
    bytes: bytes.length,
    extension,
  };
}

/* ------------------------------------------------------------------ */
/* /api/status                                                         */
/* ------------------------------------------------------------------ */

function statusPayload() {
  return {
    ok: true,
    app: "translation-standards-studio",
    version: STANDALONE_VERSION,
    standalone: true,
    hasServerKey: false,
    serverModel: "",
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
  };
}

/* ------------------------------------------------------------------ */
/* fetch 拦截                                                          */
/* ------------------------------------------------------------------ */

window.fetch = async function standaloneFetch(input, init) {
  const options = init || {};
  const rawUrl =
    typeof input === "string" ? input : input && input.url ? input.url : String(input);
  let pathname = rawUrl;
  try {
    pathname = new URL(rawUrl, document.baseURI).pathname;
  } catch {
    /* keep raw */
  }

  // file:// 下 new URL("/api/...", base) 会得到 /F:/api/...，因此按结尾匹配。
  const apiMatch = pathname.match(/\/api\/(status|translate|test|extract)$/);
  if (!apiMatch) {
    return nativeFetch(input, options);
  }
  const apiPath = `/api/${apiMatch[1]}`;

  const method = String(options.method || (input && input.method) || "GET").toUpperCase();
  let body = {};
  if (options.body) {
    try {
      body = JSON.parse(String(options.body));
    } catch {
      body = {};
    }
  }

  try {
    if (method === "GET" && apiPath === "/api/status") {
      return jsonResponse(200, statusPayload());
    }
    if (method === "POST" && apiPath === "/api/translate") {
      return await handleTranslate(body, options.headers, options.signal);
    }
    if (method === "POST" && apiPath === "/api/test") {
      return await handleTest(body, options.signal);
    }
    if (method === "POST" && apiPath === "/api/extract") {
      try {
        return jsonResponse(200, await handleExtract(body));
      } catch (error) {
        return jsonResponse(error.statusCode || 400, { error: error.message });
      }
    }
    return jsonResponse(404, { error: "接口不存在" });
  } catch (error) {
    return jsonResponse(error.statusCode || 500, { error: error.message });
  }
};

console.info("[译范] 单文件版已启用：翻译请求由浏览器直接发送到你配置的 API。");
