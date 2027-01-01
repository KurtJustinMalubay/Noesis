import { Channel, isTauri } from "@tauri-apps/api/core";
import { localAiRequest, localAiStream } from "../services/tauri/aiIpc.ts";
import {
  GEMINI_MODEL_OPTIONS,
  getAiCredentialStorageError,
  getOpenAiApiKey,
  getOpenAiPreset,
  loadAiSettings,
  type AiProvider,
} from "./keyStore.ts";
import {
  hasStructuredContent,
  parseSafeJson,
} from "./jsonSafeParser.ts";
import { fitRequestToProviderBudget } from "./tokenOptimizer.ts";
import {
  estimateAiTokens,
  recordAiUsage,
  recordGroundingUsage,
  type AiUsageFeature,
} from "./usage.ts";

export type ModelTier = "fast" | "synthesis";

export interface GeminiGroundingChunk {
  title: string;
  uri: string;
}

export interface GeminiGroundingMetadata {
  chunks: GeminiGroundingChunk[];
  queryCount: number;
  webSearchQueries: string[];
}

export interface GeminiRequestOptions {
  tier: ModelTier;
  systemInstruction: string;
  userPrompt: string;
  temperature?: number;
  maxOutputTokens?: number;
  jsonSchema?: Record<string, unknown>;
  apiKey?: string;
  modelId?: string;
  provider?: AiProvider;
  baseUrl?: string;
  openCodeUsername?: string;
  openCodePassword?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  rateLimitMode?: "retry" | "fallback" | "fail-fast";
  feature?: AiUsageFeature;
  enableGoogleSearch?: boolean;
  onGroundingMetadata?: (meta: GeminiGroundingMetadata) => void;
}

export type GeminiJsonValidator<T> = (
  value: unknown
) => T | Promise<T>;

interface GeminiGroundingPayload {
  webSearchQueries?: string[];
  groundingChunks?: Array<{
    web?: { uri?: string; title?: string };
  }>;
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    groundingMetadata?: GeminiGroundingPayload;
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

interface OpenAiApiResponse {
  choices?: Array<{
    message?: { content?: unknown };
    delta?: { content?: unknown };
  }>;
  error?: { message?: string; code?: string };
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  prompt_eval_count?: number;
  eval_count?: number;
}

interface ProviderTokenUsage {
  inputTokens: number;
  outputTokens: number;
}

interface ProviderUsagePayload {
  usageMetadata?: GeminiApiResponse["usageMetadata"];
  usage?: OpenAiApiResponse["usage"];
  prompt_eval_count?: number;
  eval_count?: number;
}

function getTokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

function getProviderTokenUsage(
  provider: AiProvider,
  payload: ProviderUsagePayload
): ProviderTokenUsage | null {
  const inputTokens =
    provider === "gemini"
      ? getTokenCount(payload.usageMetadata?.promptTokenCount)
      : getTokenCount(
          payload.usage?.prompt_tokens ?? payload.prompt_eval_count
        );
  const reportedOutputTokens =
    provider === "gemini"
      ? getTokenCount(payload.usageMetadata?.candidatesTokenCount)
      : getTokenCount(payload.usage?.completion_tokens ?? payload.eval_count);
  const totalTokens =
    provider === "gemini"
      ? getTokenCount(payload.usageMetadata?.totalTokenCount)
      : getTokenCount(payload.usage?.total_tokens);
  const outputTokens =
    reportedOutputTokens ??
    (inputTokens !== null && totalTokens !== null
      ? Math.max(0, totalTokens - inputTokens)
      : null);
  return inputTokens !== null && outputTokens !== null
    ? { inputTokens, outputTokens }
    : null;
}

function getProviderUsageFromText(
  provider: AiProvider,
  responseText: string
): ProviderTokenUsage | null {
  try {
    return getProviderTokenUsage(
      provider,
      JSON.parse(responseText) as ProviderUsagePayload
    );
  } catch {
    return null;
  }
}

function inferAiUsageFeature(opts: GeminiRequestOptions): AiUsageFeature {
  if (opts.feature) return opts.feature;
  const text = `${opts.systemInstruction}\n${opts.userPrompt}`.toLowerCase();
  if (/\b(quiz|question|mcq|rubric|grading|grade)\b/.test(text)) {
    return "quizzes";
  }
  if (/\b(tutor|socratic|explain to the student|study coach)\b/.test(text)) {
    return "tutor";
  }
  if (/\b(lesson|worked example|curriculum|concept)\b/.test(text)) {
    return "lessons";
  }
  return "other";
}

function recordResponseUsage(
  opts: GeminiRequestOptions,
  text: string,
  usage: ProviderTokenUsage | null
): void {
  const estimatedInputTokens = estimateAiTokens(
    `${opts.systemInstruction}\n${opts.userPrompt}\n${
      opts.jsonSchema ? JSON.stringify(opts.jsonSchema) : ""
    }`
  );
  recordAiUsage({
    inputTokens: usage?.inputTokens ?? estimatedInputTokens,
    outputTokens: usage?.outputTokens ?? estimateAiTokens(text),
    isEstimated: usage === null,
    feature: inferAiUsageFeature(opts),
  });
}

interface ProviderConfig {
  provider: AiProvider;
  model: string;
  endpoint: string;
  apiKey?: string;
  openCodeModel?: { providerID: string; id: string };
  openCodeUsername?: string;
  openCodePassword?: string;
}

export interface OpenCodeModelOption {
  reference: string;
  label: string;
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException("The request was aborted.", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () =>
      reject(new DOMException("The request was aborted.", "AbortError"));
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() =>
      signal.removeEventListener("abort", abort)
    );
  });
}

async function requestEndpoint(
  endpoint: string,
  init: RequestInit,
  useNativeProxy: boolean
): Promise<Response> {
  if (!useNativeProxy || !isTauri()) return fetch(endpoint, init);
  if (init.signal?.aborted) {
    throw new DOMException("The request was aborted.", "AbortError");
  }
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, name) => {
    headers[name] = value;
  });
  const result = await abortable(localAiRequest({
    url: endpoint,
    method:
      init.method === "POST"
        ? "POST"
        : init.method === "DELETE"
          ? "DELETE"
          : "GET",
    headers,
    body: typeof init.body === "string" ? init.body : undefined,
  }), init.signal ?? undefined);
  if (init.signal?.aborted) {
    throw new DOMException("The request was aborted.", "AbortError");
  }
  const bodylessStatus = [204, 205, 304].includes(result.status);
  return new Response(bodylessStatus ? null : result.body, {
    status: result.status,
    statusText: result.status_text,
    headers: { "Content-Type": "application/json" },
  });
}

async function requestNativeStream(
  endpoint: string,
  init: RequestInit,
  onEvent: (event: string) => void
): Promise<Response> {
  const channel = new Channel<string>();
  channel.onmessage = onEvent;
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, name) => {
    headers[name] = value;
  });
  const result = await abortable(localAiStream({
    url: endpoint,
    headers,
    body: typeof init.body === "string" ? init.body : "",
    onEvent: channel,
  }), init.signal ?? undefined);
  if (init.signal?.aborted) {
    throw new DOMException("The request was aborted.", "AbortError");
  }
  return new Response(result.body, {
    status: result.status,
    statusText: result.status_text,
    headers: { "Content-Type": "application/json" },
  });
}

function parseOpenCodeModelReference(
  reference: string
): { providerID: string; id: string } {
  const separator = reference.indexOf("/");
  const providerID = reference.slice(0, separator);
  const id = reference.slice(separator + 1);
  if (separator <= 0 || !id || reference.includes("#")) {
    throw new Error(
      "OpenCode model IDs must use provider/model format, or leave the model blank to use OpenCode's default."
    );
  }
  return { providerID, id };
}

function getProviderConfig(opts: GeminiRequestOptions): ProviderConfig {
  const settings = loadAiSettings();
  const provider = opts.provider ?? settings.provider;
  if (provider === "opencode") {
    const rawBaseUrl = opts.baseUrl ?? settings.openCodeBaseUrl;
    let serverUrl: URL;
    try {
      serverUrl = new URL(rawBaseUrl);
    } catch {
      throw new Error(`Invalid OpenCode server URL: ${rawBaseUrl}`);
    }
    if (serverUrl.protocol !== "http:" && serverUrl.protocol !== "https:") {
      throw new Error("OpenCode server URL must use HTTP or HTTPS.");
    }
    if (serverUrl.username || serverUrl.password) {
      throw new Error(
        "Enter OpenCode server credentials in Settings, not in the server URL."
      );
    }
    const openCodePassword =
      opts.openCodePassword ?? settings.openCodePassword;
    if (openCodePassword) {
      const credentialError =
        getAiCredentialStorageError(openCodePassword);
      if (credentialError) throw new Error(credentialError);
    }
    const modelReference =
      opts.modelId?.trim() || settings.openCodeModel.trim();
    const model = modelReference
      ? parseOpenCodeModelReference(modelReference)
      : undefined;
    return {
      provider,
      model: modelReference || "OpenCode default model",
      endpoint: serverUrl.origin,
      openCodeModel: model,
      openCodeUsername:
        opts.openCodeUsername ?? settings.openCodeUsername,
      openCodePassword,
    };
  }
  const model =
    opts.modelId ??
    (provider === "openai-compatible"
      ? opts.tier === "fast"
        ? settings.openAiFastModel || settings.localModel
        : settings.openAiSynthesisModel || settings.localModel
      : opts.tier === "fast"
        ? settings.fastModel
        : settings.synthesisModel);
  if (!model.trim()) {
    throw new Error(
      provider === "openai-compatible"
        ? "Set an OpenAI-compatible model name in Settings before making a request."
        : "Set a Gemini model in Settings before making a request."
    );
  }

  if (provider === "gemini") {
    const apiKey = opts.apiKey ?? settings.apiKey;
    if (apiKey) {
      const credentialError = getAiCredentialStorageError(apiKey);
      if (credentialError) throw new Error(credentialError);
    }
    if (!apiKey.trim()) {
      throw new Error(
        "Missing Gemini API key. Open Settings to paste your personal API key."
      );
    }
    return {
      provider,
      model,
      apiKey,
      endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent`,
    };
  }

  const baseUrl = opts.baseUrl ?? settings.localBaseUrl;
  let endpoint: URL;
  try {
    endpoint = new URL(baseUrl);
  } catch {
    throw new Error(`Invalid OpenAI-compatible base URL: ${baseUrl}`);
  }
  if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") {
    throw new Error("OpenAI-compatible base URL must use HTTP or HTTPS.");
  }
  const basePath = endpoint.pathname.replace(/\/+$/, "");
  if (/\/v\d+\/chat\/completions$/i.test(basePath)) {
    endpoint.pathname = basePath;
  } else {
    const apiPath = !basePath
      ? "/v1"
      : /\/v\d+$/i.test(basePath)
        ? basePath
        : `${basePath}/v1`;
    endpoint.pathname = `${apiPath}/chat/completions`;
  }
  endpoint.search = "";
  endpoint.hash = "";
  const apiKey = (opts.apiKey ?? getOpenAiApiKey(settings)).trim();
  if (apiKey) {
    const credentialError = getAiCredentialStorageError(apiKey);
    if (credentialError) throw new Error(credentialError);
  }
  const preset = getOpenAiPreset(settings.openAiPreset);
  if (!opts.baseUrl && preset.requiresApiKey && !apiKey) {
    throw new Error(
      `Missing ${preset.label} API key. Open Settings to paste your API key.`
    );
  }
  return {
    provider,
    model,
    endpoint: endpoint.toString(),
    apiKey: apiKey || undefined,
  };
}

function getOpenAiHeaders(
  endpoint: string,
  apiKey?: string,
  extra?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...extra,
  };
  if (apiKey?.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  if (endpoint.toLowerCase().includes("openrouter.ai")) {
    headers["X-Title"] = "Noesis";
  }
  return headers;
}

function getOpenCodeHeaders(config: ProviderConfig): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (config.openCodePassword) {
    const credentials = new TextEncoder().encode(
      `${config.openCodeUsername || "opencode"}:${config.openCodePassword}`
    );
    const binary = Array.from(credentials, (byte) =>
      String.fromCharCode(byte)
    ).join("");
    headers.Authorization = `Basic ${btoa(binary)}`;
  }
  return headers;
}

function getOpenCodeEndpoint(config: ProviderConfig, path: string): string {
  return new URL(`/api${path}`, `${config.endpoint}/`).toString();
}

export async function fetchOpenCodeModels(
  baseUrl: string,
  username = "opencode",
  password?: string
): Promise<OpenCodeModelOption[]> {
  let serverUrl: URL;
  try {
    serverUrl = new URL(baseUrl);
  } catch {
    throw new Error(`Invalid OpenCode server URL: ${baseUrl}`);
  }
  if (serverUrl.protocol !== "http:" && serverUrl.protocol !== "https:") {
    throw new Error("OpenCode server URL must use HTTP or HTTPS.");
  }
  if (serverUrl.username || serverUrl.password) {
    throw new Error(
      "Enter OpenCode server credentials in Settings, not in the server URL."
    );
  }
  const config: ProviderConfig = {
    provider: "opencode",
    model: "OpenCode model list",
    endpoint: serverUrl.origin,
    openCodeUsername: username,
    openCodePassword: password,
  };
  const response = await requestEndpoint(
    getOpenCodeEndpoint(config, "/model"),
    { method: "GET", headers: getOpenCodeHeaders(config) },
    true
  );
  const responseText = await response.text();
  if (!response.ok) {
    throw new AiApiError(
      "opencode",
      config.model,
      response.status,
      response.statusText,
      responseText
    );
  }
  let payload: unknown;
  try {
    payload = JSON.parse(responseText) as unknown;
  } catch {
    throw new Error("OpenCode returned an invalid model list.");
  }
  const models = Array.isArray(payload)
    ? payload
    : payload &&
        typeof payload === "object" &&
        Array.isArray((payload as Record<string, unknown>).data)
      ? ((payload as Record<string, unknown>).data as unknown[])
      : null;
  if (!models) {
    throw new Error("OpenCode's model response did not contain a model list.");
  }
  const options: OpenCodeModelOption[] = [];
  for (const model of models) {
    if (!model || typeof model !== "object") continue;
    const item = model as Record<string, unknown>;
    if (
      item.enabled === false ||
      (typeof item.type === "string" && item.type !== "chat")
    ) {
      continue;
    }
    const providerID =
      typeof item.providerID === "string" ? item.providerID.trim() : "";
    const id = typeof item.id === "string" ? item.id.trim() : "";
    if (!providerID || !id) continue;
    const reference = `${providerID}/${id}`;
    if (reference.length > 240) continue;
    const name =
      typeof item.name === "string" && item.name.trim() ? item.name.trim() : id;
    options.push({ reference, label: `${name} (${reference})` });
  }
  return options;
}

function formatOpenCodePrompt(opts: GeminiRequestOptions): string {
  const sections = [
    "Text-only Noesis request. Answer directly; no coding/agent actions.",
    `Instructions:\n${opts.systemInstruction}`,
    `Input:\n${opts.userPrompt}`,
  ];
  if (opts.jsonSchema) {
    sections.push(
      `Schema:\n${JSON.stringify(opts.jsonSchema)}\nValid JSON only, no fences/prose.`
    );
  }
  const outputLimit =
    opts.maxOutputTokens ?? getLocalOutputTokenBudget();
  sections.push(`Target <=${outputLimit} output tokens; stay concise.`);
  return sections.join("\n\n");
}

async function openCodeRequest(
  config: ProviderConfig,
  path: string,
  method: "GET" | "POST" | "DELETE",
  signal: AbortSignal,
  body?: Record<string, unknown>
): Promise<Response> {
  const response = await requestEndpoint(
    getOpenCodeEndpoint(config, path),
    {
      method,
      headers: getOpenCodeHeaders(config),
      body: body ? JSON.stringify(body) : undefined,
      signal,
    },
    true
  );
  if (!response.ok) {
    throw new AiApiError(
      "opencode",
      config.model,
      response.status,
      response.statusText,
      await response.text()
    );
  }
  return response;
}

function getOpenCodeSession(
  responseText: string
): { id: string; toolsDisabled: boolean } {
  let payload: unknown;
  try {
    payload = JSON.parse(responseText) as unknown;
  } catch {
    throw new Error("OpenCode returned an invalid session response.");
  }
  if (!payload || typeof payload !== "object") {
    throw new Error("OpenCode returned an invalid session response.");
  }
  const data = (payload as Record<string, unknown>).data;
  const session =
    data && typeof data === "object"
      ? (data as Record<string, unknown>)
      : undefined;
  const id = session?.id;
  if (typeof id !== "string" || !id.trim()) {
    throw new Error("OpenCode did not return a session ID.");
  }
  const permissions = session && Array.isArray(session.permissions)
    ? session.permissions
    : [];
  const toolsDisabled =
    permissions.length === 1 &&
    Boolean(permissions[0]) &&
    typeof permissions[0] === "object" &&
    (permissions[0] as Record<string, unknown>).action === "*" &&
    (permissions[0] as Record<string, unknown>).resource === "*" &&
    (permissions[0] as Record<string, unknown>).effect === "deny";
  return { id, toolsDisabled };
}

function getOpenCodeAssistantText(responseText: string): string {
  let payload: unknown;
  try {
    payload = JSON.parse(responseText) as unknown;
  } catch {
    throw new Error("OpenCode returned an invalid message response.");
  }
  if (!payload || typeof payload !== "object") {
    throw new Error("OpenCode returned an invalid message response.");
  }
  const data = (payload as Record<string, unknown>).data;
  if (!Array.isArray(data)) {
    throw new Error("OpenCode's message response did not contain a message list.");
  }
  const assistant = data.find(
    (message): message is Record<string, unknown> =>
      Boolean(message) &&
      typeof message === "object" &&
      (message as Record<string, unknown>).type === "assistant"
  );
  if (!assistant) {
    throw new Error("OpenCode finished without returning an assistant message.");
  }
  if (assistant.error) {
    const detail =
      typeof assistant.error === "string"
        ? assistant.error
        : JSON.stringify(assistant.error);
    const normalized = detail.toLowerCase();
    if (/quota|resource_exhausted|usage limit|billing/.test(normalized)) {
      throw new Error(
        "The model configured in OpenCode has reached its usage quota. Check that provider's usage or billing limits, or wait for the quota to reset."
      );
    }
    if (/401|403|unauthorized|permission denied|invalid api key/.test(normalized)) {
      throw new Error(
        "The model provider configured in OpenCode rejected its credentials. Check that provider's API key in OpenCode."
      );
    }
    throw new Error(
      "The model configured in OpenCode returned an error. Check its provider and model status in OpenCode, then try again."
    );
  }
  const content = Array.isArray(assistant.content) ? assistant.content : [];
  const text = content
    .filter(
      (part): part is Record<string, unknown> =>
        Boolean(part) &&
        typeof part === "object" &&
        (part as Record<string, unknown>).type === "text"
    )
    .map((part) => (typeof part.text === "string" ? part.text : ""))
    .join("");
  if (!text.trim()) {
    throw new Error("OpenCode finished without returning text. Try again.");
  }
  return text;
}

async function generateOpenCodeText(
  opts: GeminiRequestOptions,
  config: ProviderConfig,
  signal: AbortSignal
): Promise<string> {
  let sessionId: string | undefined;
  let responseText = "";
  let requestError: unknown;
  try {
    const createResponse = await openCodeRequest(
      config,
      "/session",
      "POST",
      signal,
      {
        title: "Noesis temporary generation",
        permissions: [{ action: "*", resource: "*", effect: "deny" }],
        ...(config.openCodeModel ? { model: config.openCodeModel } : {}),
      }
    );
    const session = getOpenCodeSession(await createResponse.text());
    sessionId = session.id;
    if (!session.toolsDisabled) {
      throw new Error(
        "OpenCode did not confirm that all session tools are disabled. No prompt was sent."
      );
    }
    const prompt = formatOpenCodePrompt(opts);
    const promptResponse = await openCodeRequest(
      config,
      `/session/${encodeURIComponent(sessionId)}/prompt`,
      "POST",
      signal,
      { text: prompt }
    );
    await promptResponse.text();
    await openCodeRequest(
      config,
      `/experimental/session/${encodeURIComponent(sessionId)}/wait`,
      "POST",
      signal
    );
    const messagesUrl = new URL(
      getOpenCodeEndpoint(
        config,
        `/session/${encodeURIComponent(sessionId)}/message`
      )
    );
    messagesUrl.searchParams.set("type", "assistant");
    messagesUrl.searchParams.set("order", "desc");
    messagesUrl.searchParams.set("limit", "20");
    const messagesResponse = await requestEndpoint(
      messagesUrl.toString(),
      { method: "GET", headers: getOpenCodeHeaders(config), signal },
      true
    );
    if (!messagesResponse.ok) {
      throw new AiApiError(
        "opencode",
        config.model,
        messagesResponse.status,
        messagesResponse.statusText,
        await messagesResponse.text()
      );
    }
    responseText = await messagesResponse.text();
  } catch (error) {
    requestError = error;
  }

  let cleanupError: unknown;
  if (sessionId) {
    const cleanupController = new AbortController();
    const cleanupTimeout = setTimeout(
      () => cleanupController.abort(),
      5000
    );
    try {
      const deleteResponse = await requestEndpoint(
        getOpenCodeEndpoint(
          config,
          `/session/${encodeURIComponent(sessionId)}`
        ),
        {
          method: "DELETE",
          headers: getOpenCodeHeaders(config),
          signal: cleanupController.signal,
        },
        true
      );
      if (!deleteResponse.ok && deleteResponse.status !== 404) {
        throw new AiApiError(
          "opencode",
          config.model,
          deleteResponse.status,
          deleteResponse.statusText,
          await deleteResponse.text()
        );
      }
    } catch (error) {
      cleanupError = error;
    } finally {
      clearTimeout(cleanupTimeout);
    }
  }

  if (cleanupError) {
    const cleanupMessage =
      `Noesis could not delete temporary OpenCode session ${sessionId}. ` +
      "Delete it manually in OpenCode before continuing.";
    const requestMessage =
      requestError instanceof Error ? ` ${requestError.message}` : "";
    throw new Error(`${cleanupMessage}${requestMessage}`);
  }
  if (requestError) throw requestError;

  const text = getOpenCodeAssistantText(responseText);
  recordResponseUsage(opts, text, null);
  return text;
}

export function isLocalAiSettings(settings = loadAiSettings()): boolean {
  return (
    (settings.provider === "openai-compatible" &&
      isLocalAiEndpoint(settings.localBaseUrl)) ||
    settings.provider === "opencode"
  );
}

export function isLocalAiEndpoint(baseUrl: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(baseUrl).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "0.0.0.0" ||
    hostname === "::1" ||
    /^f[cd][0-9a-f]{2}:/i.test(hostname) ||
    /^fe[89ab][0-9a-f]:/i.test(hostname)
  ) {
    return true;
  }

  const octets = hostname.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }
  return (
    octets[0] === 10 ||
    octets[0] === 127 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168) ||
    (octets[0] === 169 && octets[1] === 254)
  );
}

function getTemperature(opts: GeminiRequestOptions): number {
  const settings = loadAiSettings();
  const provider = opts.provider ?? settings.provider;
  const temperature =
    opts.temperature ??
    (provider !== "gemini"
      ? settings.localTemperature
      : settings.creativityPreset === "focused"
        ? 0.2
        : settings.creativityPreset === "exploratory"
          ? 0.75
          : 0.4);
  if (
    provider === "openai-compatible" &&
    opts.jsonSchema &&
    isLocalAiEndpoint(opts.baseUrl ?? settings.localBaseUrl)
  ) {
    return Math.min(0.25, temperature);
  }
  return temperature;
}

function getErrorDetail(responseText: string, statusText: string): string {
  try {
    const body = JSON.parse(responseText) as {
      error?: { message?: string; status?: string };
    };
    if (body.error?.message) return body.error.message;
  } catch {
    // Keep the response body as a useful diagnostic when it is not JSON.
  }
  return responseText.trim() || statusText || "Unknown error";
}

function formatApiError(
  provider: AiProvider,
  model: string,
  status: number | string,
  statusText: string,
  responseText: string
): string {
  const providerName =
    provider === "gemini"
      ? "Gemini"
      : provider === "opencode"
        ? "OpenCode"
        : "Your AI provider";
  const detail = getErrorDetail(responseText, statusText).toLowerCase();
  const numericStatus = Number(status);
  if (provider === "opencode") {
    if (numericStatus === 401 || numericStatus === 403) {
      return "OpenCode rejected the server credentials. Check the username and password in Settings.";
    }
    if (numericStatus === 404) {
      return "The OpenCode API endpoint was not found. Start OpenCode with `opencode serve` and check its server URL in Settings.";
    }
    if (numericStatus === 429) {
      return /quota|resource_exhausted|usage limit|billing/.test(detail)
        ? "The model configured in OpenCode has reached its usage quota. Check that provider's usage or billing limits, or wait for the quota to reset."
        : "OpenCode is receiving requests too quickly. Wait a moment, then try again.";
    }
    if ([500, 502, 503, 504].includes(numericStatus)) {
      return "OpenCode or its configured model is temporarily unavailable. Try again in a minute.";
    }
    return "OpenCode couldn't complete the request. Check that its server and configured model are available, then try again.";
  }
  const modelUnavailable =
    numericStatus === 404 ||
    /model.{0,30}(not found|not available|not supported)|unknown model/.test(
      detail
    );

  if (modelUnavailable) {
    return `${providerName} model "${model}" isn't available for this API project. Check the model name in Settings or choose another supported model.`;
  }

  if (numericStatus === 429) {
    if (/quota|resource_exhausted|usage limit|billing/.test(detail)) {
      return provider === "gemini"
        ? "You've reached your Gemini API quota. Check usage and limits in Google AI Studio, or wait for the quota to reset before trying again. Gemini app subscription limits are separate from API limits."
        : "You've reached your AI provider's usage quota. Check its usage or billing page, or wait for the quota to reset before trying again.";
    }
    return `${providerName} is receiving requests too quickly. Wait a moment, then try again.`;
  }

  if (numericStatus === 401 || numericStatus === 403) {
    return `${providerName} rejected the API key or project access. Check the key in Settings and make sure the API is enabled for its project.`;
  }

  if (numericStatus === 400 || numericStatus === 413) {
    return `${providerName} couldn't process this request. Try a shorter prompt or select a different model.`;
  }

  if ([500, 502, 503, 504].includes(numericStatus)) {
    return `${providerName} is temporarily unavailable. Try again in a minute.`;
  }

  return `${providerName} couldn't complete the request. Try again. If it keeps happening, check your API key and model settings.`;
}

class AiApiError extends Error {
  readonly provider: AiProvider;
  readonly model: string;
  readonly status: number | string;

  constructor(
    provider: AiProvider,
    model: string,
    status: number | string,
    statusText: string,
    responseText: string
  ) {
    super(formatApiError(provider, model, status, statusText, responseText));
    this.name = "AiApiError";
    this.provider = provider;
    this.model = model;
    this.status = status;
  }
}

const MAX_TRANSIENT_RETRIES = 2;
const RETRYABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);
const LOCAL_CONTEXT_SAFETY_TOKENS = 128;
const LOCAL_MIN_INPUT_TOKENS = 384;
const GEMINI_OVERLOAD_COOLDOWN_MS = 60_000;
const overloadedGeminiModels = new Map<string, number>();

export function getLocalOutputTokenBudget(requestedOutputTokens?: number): number {
  const settings = loadAiSettings();
  const configuredOutputLimit = Math.min(
    settings.localMaxOutputTokens,
    settings.localContextWindowTokens -
      LOCAL_CONTEXT_SAFETY_TOKENS -
      LOCAL_MIN_INPUT_TOKENS
  );
  return Math.max(
    1,
    Math.min(
      requestedOutputTokens ?? settings.localMaxOutputTokens,
      configuredOutputLimit
    )
  );
}

export function isTransientGeminiApiError(error: unknown): boolean {
  if (error instanceof AiApiError) {
    return (
      error.provider === "gemini" &&
      typeof error.status === "number" &&
      RETRYABLE_HTTP_STATUSES.has(error.status)
    );
  }
  return (
    error instanceof Error &&
    /Gemini API Error \((?:429|500|502|503|504)\)/.test(error.message)
  );
}

function getDefaultTimeoutMs(
  provider: AiProvider,
  tier: ModelTier
): number {
  if (provider !== "gemini") {
    return tier === "synthesis" ? 300_000 : 120_000;
  }
  return tier === "synthesis" ? 180_000 : 60_000;
}

function prepareRequestOptions(
  opts: GeminiRequestOptions,
  provider: AiProvider
): GeminiRequestOptions {
  if (provider === "gemini") {
    return {
      ...opts,
      ...fitRequestToProviderBudget(
        opts.systemInstruction,
        opts.userPrompt,
        provider,
        opts.jsonSchema
      ),
    };
  }

  const settings = loadAiSettings();
  const contextWindowTokens = settings.localContextWindowTokens;
  const maxOutputTokens = getLocalOutputTokenBudget(opts.maxOutputTokens);
  const inputBudget = Math.max(
    1,
    contextWindowTokens - LOCAL_CONTEXT_SAFETY_TOKENS - maxOutputTokens
  );
  return {
    ...opts,
    ...fitRequestToProviderBudget(
      opts.systemInstruction,
      opts.userPrompt,
      provider,
      opts.jsonSchema,
      inputBudget
    ),
    maxOutputTokens,
  };
}

async function withRequestTimeout<T>(
  opts: GeminiRequestOptions,
  config: ProviderConfig,
  request: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const timeoutMs = Math.max(
    1,
    opts.timeoutMs ?? getDefaultTimeoutMs(config.provider, opts.tier)
  );
  const controller = new AbortController();
  let timedOut = false;
  const abortFromCaller = () => controller.abort();
  if (opts.signal?.aborted) {
    throw new DOMException("The request was aborted.", "AbortError");
  }
  opts.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await request(controller.signal);
  } catch (error) {
    if (timedOut) {
      const target =
        config.provider === "gemini"
          ? "Gemini"
          : config.provider === "opencode"
            ? "OpenCode server"
            : isLocalAiEndpoint(config.endpoint)
              ? "your local AI server"
              : "your AI provider";
      const cleanupWarning =
        error instanceof Error &&
        error.message.startsWith(
          "Noesis could not delete temporary OpenCode session"
        )
          ? ` ${error.message}`
          : "";
      throw new Error(
        `${target} took too long to respond. Try again shortly.${
          config.provider === "opencode"
            ? " Make sure `opencode serve` is running."
            : config.provider === "openai-compatible" &&
                isLocalAiEndpoint(config.endpoint)
            ? " Make sure the server is running."
            : ""
        }${cleanupWarning}`
      );
    }
    if (opts.signal?.aborted) {
      if (
        error instanceof Error &&
        error.message.startsWith(
          "Noesis could not delete temporary OpenCode session"
        )
      ) {
        throw new Error(`Request cancelled. ${error.message}`);
      }
      throw new DOMException("The request was aborted.", "AbortError");
    }
    if (error instanceof TypeError) {
      const message =
        config.provider === "gemini"
          ? "Couldn't connect to Gemini. Check your internet connection and try again."
          : config.provider === "opencode"
            ? "Couldn't connect to OpenCode. Make sure `opencode serve` is running and the server URL in Settings is correct."
            : isLocalAiEndpoint(config.endpoint)
              ? "Couldn't connect to your local AI server. Make sure it's running and the server URL in Settings is correct."
              : "Couldn't connect to your AI provider. Check your internet connection and provider settings.";
      throw new Error(
        message
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    opts.signal?.removeEventListener("abort", abortFromCaller);
  }
}

function getRetryDelay(response: Response, attempt: number): number {
  const retryAfter = response.headers.get("Retry-After");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) {
      return Math.min(30_000, Math.max(0, seconds * 1000));
    }
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) {
      return Math.min(30_000, Math.max(0, retryAt - Date.now()));
    }
  }
  return Math.min(8000, 1000 * 2 ** attempt);
}

function waitForRetry(delay: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("The request was aborted.", "AbortError"));
  }
  if (delay === 0) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, delay);
    const abort = () => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      reject(new DOMException("The request was aborted.", "AbortError"));
    };
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}

async function fetchWithTransientRetry(
  endpoint: string,
  init: RequestInit,
  useNativeProxy = false,
  rateLimitMode: GeminiRequestOptions["rateLimitMode"] = "retry"
): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    let response: Response;
    try {
      response = await requestEndpoint(endpoint, init, useNativeProxy);
    } catch (error) {
      if (init.signal?.aborted) {
        throw new DOMException("The request was aborted.", "AbortError");
      }
      if (attempt >= MAX_TRANSIENT_RETRIES || !(error instanceof TypeError)) {
        throw error;
      }
      await waitForRetry(attempt === 0 ? 600 : 1200, init.signal ?? undefined);
      continue;
    }

    const retryLimit =
      response.status === 429 && rateLimitMode !== "retry"
        ? 0
        : response.status === 503
          ? 4
          : MAX_TRANSIENT_RETRIES;
    if (
      response.ok ||
      !RETRYABLE_HTTP_STATUSES.has(response.status) ||
      attempt >= retryLimit
    ) {
      return response;
    }

    const delay = getRetryDelay(response, attempt);
    await response.body?.cancel();
    await waitForRetry(delay, init.signal ?? undefined);
  }
}

function getGeminiModelCooldown(model: string): number | null {
  const cooldownUntil = overloadedGeminiModels.get(model);
  if (!cooldownUntil) return null;
  if (cooldownUntil <= Date.now()) {
    overloadedGeminiModels.delete(model);
    return null;
  }
  return cooldownUntil;
}

function isGeminiModelCoolingDown(model: string): boolean {
  return getGeminiModelCooldown(model) !== null;
}

function markGeminiModelOverloaded(model: string): void {
  overloadedGeminiModels.set(model, Date.now() + GEMINI_OVERLOAD_COOLDOWN_MS);
}

function getFallbackGeminiModel(
  opts: GeminiRequestOptions,
  currentModel: string
): string | undefined {
  const settings = loadAiSettings();
  const configuredFallback =
    opts.tier === "fast" ? settings.synthesisModel : settings.fastModel;
  const defaultFallbacks =
    opts.tier === "synthesis"
      ? ["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-3.1-flash-lite"]
      : ["gemini-4-hydrogen", "gemini-3.1-flash-lite", "gemini-3.8-flash"];
  return [
    configuredFallback,
    ...defaultFallbacks,
    ...GEMINI_MODEL_OPTIONS.map(({ id }) => id),
  ].find(
    (model) =>
      model.trim() &&
      model !== currentModel &&
      !isGeminiModelCoolingDown(model)
  );
}

function isRetryableGeminiError(error: unknown): error is AiApiError {
  return (
    error instanceof AiApiError &&
    error.provider === "gemini" &&
    typeof error.status === "number" &&
    RETRYABLE_HTTP_STATUSES.has(error.status)
  );
}

export function isRateLimitApiError(error: unknown): boolean {
  if (error instanceof AiApiError) {
    return error.status === 429;
  }
  return (
    error instanceof Error &&
    /API Error \(429\)|quota|rate limit|requests too quickly|too many requests/i.test(
      error.message
    )
  );
}

async function withConfiguredFallback<T>(
  opts: GeminiRequestOptions,
  request: (requestOptions: GeminiRequestOptions) => Promise<T>
): Promise<T> {
  if ((opts.provider ?? loadAiSettings().provider) !== "gemini" || opts.modelId) {
    return request(opts);
  }

  const currentModel = getProviderConfig(opts).model;
  let primaryError: unknown;
  const cooldownUntil = getGeminiModelCooldown(currentModel);
  if (cooldownUntil !== null) {
    const remainingSeconds = Math.ceil(
      (cooldownUntil - Date.now()) / 1000
    );
    primaryError = new Error(
      `Gemini model ${currentModel} is temporarily paused after an overload. Try again in about ${remainingSeconds} seconds.`
    );
  } else {
    try {
      return await request(opts);
    } catch (error) {
      if (!isRetryableGeminiError(error)) throw error;
      if (error.status === 429 && opts.rateLimitMode === "fail-fast") {
        throw error;
      }
      if (error.status === 503) markGeminiModelOverloaded(currentModel);
      primaryError = error;
    }
  }

  const fallbackModel = getFallbackGeminiModel(opts, currentModel);
  if (!fallbackModel) throw primaryError;

  try {
    return await request({ ...opts, modelId: fallbackModel });
  } catch (fallbackError) {
    if (
      fallbackError instanceof AiApiError &&
      fallbackError.provider === "gemini" &&
      fallbackError.status === 503
    ) {
      markGeminiModelOverloaded(fallbackModel);
    }
    const primaryDetail =
      primaryError instanceof Error ? primaryError.message : String(primaryError);
    const fallbackDetail =
      fallbackError instanceof Error
        ? fallbackError.message
        : String(fallbackError);
    throw new Error(
      `${primaryDetail} Automatic fallback to ${fallbackModel} also failed: ${fallbackDetail}`
    );
  }
}

function getGeminiRequestBody(opts: GeminiRequestOptions): Record<string, unknown> {
  const generationConfig: Record<string, unknown> = {
    temperature: getTemperature(opts),
  };
  if (opts.maxOutputTokens !== undefined) {
    generationConfig.maxOutputTokens = opts.maxOutputTokens;
  }
  if (opts.jsonSchema) {
    generationConfig.responseMimeType = "application/json";
    generationConfig.responseSchema = opts.jsonSchema;
  }

  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: opts.systemInstruction }] },
    contents: [{ role: "user", parts: [{ text: opts.userPrompt }] }],
    generationConfig,
  };
  if (opts.enableGoogleSearch && !opts.jsonSchema) {
    body.tools = [{ google_search: {} }];
  }
  return body;
}

function toStandardJsonSchema(
  schema: Record<string, unknown>
): { schema: Record<string, unknown>; strict: boolean } {
  let strict = true;
  const convert = (node: Record<string, unknown>): Record<string, unknown> => {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === "type" && typeof value === "string") {
        result[key] = value.toLowerCase();
      } else if (
        key === "properties" &&
        value &&
        typeof value === "object" &&
        !Array.isArray(value)
      ) {
        const props: Record<string, unknown> = {};
        for (const [propKey, propVal] of Object.entries(
          value as Record<string, unknown>
        )) {
          props[propKey] =
            propVal && typeof propVal === "object" && !Array.isArray(propVal)
              ? convert(propVal as Record<string, unknown>)
              : propVal;
        }
        result[key] = props;
      } else if (
        key === "items" &&
        value &&
        typeof value === "object" &&
        !Array.isArray(value)
      ) {
        result[key] = convert(value as Record<string, unknown>);
      } else {
        result[key] = value;
      }
    }
    if (result.type === "object") {
      if (!("additionalProperties" in result)) {
        result.additionalProperties = false;
      }
      if (
        result.properties &&
        typeof result.properties === "object" &&
        !Array.isArray(result.properties)
      ) {
        const allKeys = Object.keys(result.properties as Record<string, unknown>);
        const explicitRequired = Array.isArray(result.required)
          ? result.required.filter((entry): entry is string => typeof entry === "string")
          : null;
        if (!explicitRequired) {
          result.required = allKeys;
        } else if (explicitRequired.length < allKeys.length) {
          strict = false;
          result.required = explicitRequired;
        }
      }
    }
    return result;
  };
  return { schema: convert(schema), strict };
}

function getOpenAiRequestBody(
  opts: GeminiRequestOptions,
  model: string,
  stream: boolean
): Record<string, unknown> {
  const settings = loadAiSettings();
  const standardSchema = opts.jsonSchema
    ? toStandardJsonSchema(opts.jsonSchema)
    : null;
  return {
    model,
    messages: [
      { role: "system", content: opts.systemInstruction },
      { role: "user", content: opts.userPrompt },
    ],
    temperature: getTemperature(opts),
    top_p: settings.localTopP,
    max_tokens: opts.maxOutputTokens,
    response_format: standardSchema
      ? {
          type: "json_schema",
          json_schema: {
            name: "noesis_response",
            strict: standardSchema.strict,
            schema: standardSchema.schema,
          },
        }
      : undefined,
    stream,
  };
}

function getOpenAiFallbackBody(
  opts: GeminiRequestOptions,
  model: string,
  stream: boolean
): Record<string, unknown> {
  const body = getOpenAiRequestBody(opts, model, stream);
  const completionTokens = body.max_completion_tokens;
  delete body.top_p;
  delete body.response_format;
  delete body.max_completion_tokens;
  if (opts.jsonSchema && Array.isArray(body.messages)) {
    const standardSchema = toStandardJsonSchema(opts.jsonSchema).schema;
    body.messages = (
      body.messages as Array<{ role: string; content: string }>
    ).map((message) =>
      message.role === "system"
        ? {
            ...message,
            content: `${message.content}\nReturn valid JSON matching schema: ${JSON.stringify(standardSchema)}`,
          }
        : message
    );
  }
  if (body.max_tokens === undefined && typeof completionTokens === "number") {
    body.max_tokens = completionTokens;
  }
  return body;
}

function shouldRetryWithoutJsonMode(
  opts: GeminiRequestOptions,
  config: ProviderConfig,
  status: number
): boolean {
  return (
    config.provider === "openai-compatible" &&
    (status === 400 ||
      (status === 422 &&
        Boolean(opts.jsonSchema) &&
        isLocalAiEndpoint(config.endpoint)))
  );
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) =>
      part && typeof part === "object" && "text" in part
        ? String(part.text ?? "")
        : ""
    )
    .join("");
}

function extractGeminiGroundingMetadata(
  payload: GeminiApiResponse
): GeminiGroundingMetadata | null {
  const raw = payload.candidates?.[0]?.groundingMetadata;
  if (!raw || typeof raw !== "object") return null;
  const webSearchQueries = Array.isArray(raw.webSearchQueries)
    ? raw.webSearchQueries.filter((q): q is string => typeof q === "string" && Boolean(q.trim()))
    : [];
  const chunks: GeminiGroundingChunk[] = [];
  const seenUris = new Set<string>();
  if (Array.isArray(raw.groundingChunks)) {
    for (const chunk of raw.groundingChunks) {
      const uri = typeof chunk?.web?.uri === "string" ? chunk.web.uri.trim() : "";
      if (!uri || seenUris.has(uri)) continue;
      if (!/^https?:\/\//i.test(uri)) continue;
      seenUris.add(uri);
      const title =
        typeof chunk?.web?.title === "string" && chunk.web.title.trim()
          ? chunk.web.title.trim()
          : uri;
      chunks.push({ title, uri });
    }
  }
  const queryCount = webSearchQueries.length;
  if (queryCount === 0 && chunks.length === 0) return null;
  return { chunks, queryCount, webSearchQueries };
}

function mergeGroundingMetadata(
  current: GeminiGroundingMetadata | null,
  incoming: GeminiGroundingMetadata | null
): GeminiGroundingMetadata | null {
  if (!incoming) return current;
  if (!current) return incoming;
  const seenUris = new Set(current.chunks.map((c) => c.uri));
  const mergedChunks = [...current.chunks];
  for (const chunk of incoming.chunks) {
    if (seenUris.has(chunk.uri)) continue;
    seenUris.add(chunk.uri);
    mergedChunks.push(chunk);
  }
  const mergedQueries = Array.from(
    new Set([...current.webSearchQueries, ...incoming.webSearchQueries])
  );
  return {
    chunks: mergedChunks,
    webSearchQueries: mergedQueries,
    queryCount: Math.max(mergedQueries.length, current.queryCount, incoming.queryCount),
  };
}

function getResponseText(
  provider: AiProvider,
  responseText: string
): {
  text: string;
  error?: string;
  usage: ProviderTokenUsage | null;
  grounding?: GeminiGroundingMetadata | null;
} {
  if (provider === "gemini") {
    const data = JSON.parse(responseText) as GeminiApiResponse;
    return {
      text:
        data.candidates?.[0]?.content?.parts
          ?.map((part) => part.text ?? "")
          .join("") ?? "",
      error: data.error?.message,
      usage: getProviderTokenUsage(provider, data),
      grounding: extractGeminiGroundingMetadata(data),
    };
  }

  const data = JSON.parse(responseText) as OpenAiApiResponse;
  return {
    text: extractTextContent(data.choices?.[0]?.message?.content),
    error: data.error?.message,
    usage: getProviderTokenUsage(provider, data),
    grounding: null,
  };
}

async function generateGeminiTextOnce(
  opts: GeminiRequestOptions
): Promise<string> {
  const provider = opts.provider ?? loadAiSettings().provider;
  const requestOptions = prepareRequestOptions(opts, provider);
  const config = getProviderConfig(requestOptions);
  if (config.provider === "opencode") {
    return withRequestTimeout(requestOptions, config, (signal) =>
      generateOpenCodeText(requestOptions, config, signal)
    );
  }
  const isGemini = config.provider === "gemini";
  return withRequestTimeout(requestOptions, config, async (signal) => {
    const headers = isGemini
      ? {
          "Content-Type": "application/json",
          "x-goog-api-key": config.apiKey!,
        }
      : getOpenAiHeaders(config.endpoint, config.apiKey);
    let response = await fetchWithTransientRetry(
      config.endpoint,
      {
        method: "POST",
        headers,
        body: JSON.stringify(
          isGemini
            ? getGeminiRequestBody(requestOptions)
            : getOpenAiRequestBody(requestOptions, config.model, false)
        ),
        signal,
      },
      !isGemini,
      requestOptions.rateLimitMode
    );
    if (shouldRetryWithoutJsonMode(requestOptions, config, response.status)) {
      const fallbackResponse = await fetchWithTransientRetry(
        config.endpoint,
        {
          method: "POST",
          headers: getOpenAiHeaders(config.endpoint, config.apiKey),
          body: JSON.stringify(
            getOpenAiFallbackBody(requestOptions, config.model, false)
          ),
          signal,
        },
        true,
        requestOptions.rateLimitMode
      );
      response = fallbackResponse;
    }
    const responseText = await response.text();

    if (!response.ok) {
      throw new AiApiError(
        config.provider,
        config.model,
        response.status,
        response.statusText,
        responseText
      );
    }

    let result: {
      text: string;
      error?: string;
      usage: ProviderTokenUsage | null;
      grounding?: GeminiGroundingMetadata | null;
    };
    try {
      result = getResponseText(config.provider, responseText);
    } catch {
      throw new Error(
        `${config.provider === "gemini" ? "Gemini" : "Your AI provider"} returned a response in an unexpected format. Try again, or choose another model if this keeps happening.`
      );
    }
    if (result.error) {
      throw new Error(
        formatApiError(
          config.provider,
          config.model,
          response.status,
          response.statusText,
          JSON.stringify({ error: { message: result.error } })
        )
      );
    }
    if (!result.text) {
      throw new Error(
        `${config.provider === "gemini" ? "Gemini" : "Your AI provider"} returned no answer. Try again.`
      );
    }
    recordResponseUsage(requestOptions, result.text, result.usage);
    if (result.grounding) {
      if (result.grounding.queryCount > 0) {
        recordGroundingUsage(result.grounding.queryCount);
      }
      requestOptions.onGroundingMetadata?.(result.grounding);
    }
    return result.text;
  });
}

export async function generateGeminiText(
  opts: GeminiRequestOptions
): Promise<string> {
  return withConfiguredFallback(opts, generateGeminiTextOnce);
}

function getStreamText(
  provider: AiProvider,
  model: string,
  payloadText: string
): string {
  const payload = JSON.parse(payloadText) as GeminiApiResponse &
    OpenAiApiResponse;
  if (payload.error) {
    throw new AiApiError(
      provider,
      model,
      (payload as GeminiApiResponse).error?.code ?? "stream",
      "",
      JSON.stringify({
        error: {
          message:
            payload.error.message ??
            payload.error.status ??
            "Unknown streaming error",
        },
      })
    );
  }
  if (provider === "gemini") {
    return (
      payload.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? "")
        .join("") ?? ""
    );
  }
  return extractTextContent(payload.choices?.[0]?.delta?.content);
}

async function streamGeminiTextOnce(
  opts: GeminiRequestOptions,
  onChunk: (text: string) => void
): Promise<string> {
  const provider = opts.provider ?? loadAiSettings().provider;
  const requestOptions = prepareRequestOptions(opts, provider);
  const config = getProviderConfig(requestOptions);
  if (config.provider === "opencode") {
    return withRequestTimeout(requestOptions, config, async (signal) => {
      const text = await generateOpenCodeText(
        requestOptions,
        config,
        signal
      );
      onChunk(text);
      return text;
    });
  }
  const isGemini = config.provider === "gemini";
  const endpoint = isGemini
    ? config.endpoint.replace(":generateContent", ":streamGenerateContent") +
      "?alt=sse"
    : config.endpoint;
  return withRequestTimeout(requestOptions, config, async (signal) => {
    const headers = isGemini
      ? {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          "x-goog-api-key": config.apiKey!,
        }
      : getOpenAiHeaders(config.endpoint, config.apiKey, {
          Accept: "text/event-stream",
        });
    if (!isGemini && isTauri()) {
      const resultChunks: string[] = [];
      let streamError: unknown = null;
      let streamUsage: ProviderTokenUsage | null = null;
      const handleEvent = (event: string) => {
        if (signal.aborted || !event || event === "[DONE]") return;
        streamUsage =
          getProviderUsageFromText(config.provider, event) ?? streamUsage;
        try {
          const text = getStreamText(config.provider, config.model, event);
          if (text) {
            resultChunks.push(text);
            onChunk(text);
          }
        } catch (error) {
          if (!(error instanceof SyntaxError)) streamError = error;
        }
      };
      let response = await requestNativeStream(
        endpoint,
        {
          method: "POST",
          headers,
          body: JSON.stringify(
            getOpenAiRequestBody(requestOptions, config.model, true)
          ),
          signal,
        },
        handleEvent
      );
      if (shouldRetryWithoutJsonMode(requestOptions, config, response.status)) {
        const fallbackResponse = await requestEndpoint(
          endpoint,
          {
            method: "POST",
            headers: getOpenAiHeaders(config.endpoint, config.apiKey),
            body: JSON.stringify(
              getOpenAiFallbackBody(requestOptions, config.model, false)
            ),
            signal,
          },
          true
        );
        response = fallbackResponse;
        resultChunks.length = 0;
      }
      if (!response.ok) {
        throw new AiApiError(
          config.provider,
          config.model,
          response.status,
          response.statusText,
          await response.text()
        );
      }
      if (streamError) throw streamError;
      if (resultChunks.length > 0) {
        const text = resultChunks.join("");
        recordResponseUsage(requestOptions, text, streamUsage);
        return text;
      }

      const responseText = await response.text();
      let result: {
        text: string;
        error?: string;
        usage: ProviderTokenUsage | null;
      };
      try {
        result = getResponseText(config.provider, responseText);
      } catch {
        throw new Error(
          "Your AI provider returned a response in an unexpected format. Check the selected model and try again."
        );
      }
      if (result.error || !result.text) {
        throw new Error(
          formatApiError(
            config.provider,
            config.model,
            response.status,
            response.statusText,
            JSON.stringify({ error: { message: result.error ?? "Empty response" } })
          )
        );
      }
      recordResponseUsage(requestOptions, result.text, result.usage);
      onChunk(result.text);
      return result.text;
    }

    let response = await fetchWithTransientRetry(
      endpoint,
      {
        method: "POST",
        headers,
        body: JSON.stringify(
          isGemini
            ? getGeminiRequestBody(requestOptions)
            : getOpenAiRequestBody(requestOptions, config.model, true)
        ),
        signal,
      },
      !isGemini,
      requestOptions.rateLimitMode
    );
    if (shouldRetryWithoutJsonMode(requestOptions, config, response.status)) {
      const fallbackResponse = await fetchWithTransientRetry(
        endpoint,
        {
          method: "POST",
          headers: getOpenAiHeaders(config.endpoint, config.apiKey),
          body: JSON.stringify(
            getOpenAiFallbackBody(
              requestOptions,
              config.model,
              true
            )
          ),
          signal,
        },
        true,
        requestOptions.rateLimitMode
      );
      response = fallbackResponse;
    }
    if (!response.ok) {
      const responseText = await response.text();
      throw new AiApiError(
        config.provider,
        config.model,
        response.status,
        response.statusText,
        responseText
      );
    }
    if (!response.body) {
      throw new Error(
        `${config.provider === "gemini" ? "Gemini" : "Local AI"} streaming response did not include a readable body.`
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const resultChunks: string[] = [];
    let resultLength = 0;
    let streamUsage: ProviderTokenUsage | null = null;
    const streamGrounding: { value: GeminiGroundingMetadata | null } = {
      value: null,
    };

    const consumeEvent = (event: string) => {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .join("\n");
      if (!data || data === "[DONE]") return;
      streamUsage =
        getProviderUsageFromText(config.provider, data) ?? streamUsage;
      if (isGemini) {
        try {
          const parsed = JSON.parse(data) as GeminiApiResponse;
          streamGrounding.value = mergeGroundingMetadata(
            streamGrounding.value,
            extractGeminiGroundingMetadata(parsed)
          );
        } catch {
          // Ignore malformed chunk JSON here; getStreamText reports non-syntax errors.
        }
      }
      let text: string;
      try {
        text = getStreamText(config.provider, config.model, data);
      } catch (error) {
        if (error instanceof SyntaxError) return;
        if (error instanceof AiApiError) throw error;
        throw new Error(
          formatApiError(
            config.provider,
            config.model,
            "stream",
            "",
            JSON.stringify({
              error: {
                message:
                  error instanceof Error ? error.message : "Unknown stream error",
              },
            })
          )
        );
      }
      if (text) {
        resultChunks.push(text);
        resultLength += text.length;
        onChunk(text);
      }
    };

    const STREAM_IDLE_TIMEOUT_MS = 35_000;
    try {
      while (true) {
        let idleTimer: ReturnType<typeof setTimeout> | undefined;
        const readPromise = reader.read();
        const timeoutPromise = new Promise<never>((_, reject) => {
          idleTimer = setTimeout(() => {
            reject(
              new Error(
                `${config.provider === "gemini" ? "Gemini" : "Your AI provider"} stopped responding before finishing. Try again.`
              )
            );
          }, STREAM_IDLE_TIMEOUT_MS);
        });
        let readResult: ReadableStreamReadResult<Uint8Array>;
        try {
          readResult = await Promise.race([readPromise, timeoutPromise]);
        } finally {
          if (idleTimer !== undefined) clearTimeout(idleTimer);
        }
        const { done, value } = readResult;
        buffer += decoder.decode(value, { stream: !done });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? "";
        for (const event of events) consumeEvent(event);
        if (done) {
          if (buffer.trim()) consumeEvent(buffer);
          break;
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (resultLength === 0) {
      throw new Error(
        `${config.provider === "gemini" ? "Gemini" : "Local AI"} returned an empty streaming response for model ${config.model}.`
      );
    }
    const text = resultChunks.join("");
    recordResponseUsage(requestOptions, text, streamUsage);
    if (streamGrounding.value) {
      if (streamGrounding.value.queryCount > 0) {
        recordGroundingUsage(streamGrounding.value.queryCount);
      }
      requestOptions.onGroundingMetadata?.(streamGrounding.value);
    }
    return text;
  });
}

export async function streamGeminiText(
  opts: GeminiRequestOptions,
  onChunk: (text: string) => void
): Promise<string> {
  return withConfiguredFallback(opts, (requestOptions) =>
    streamGeminiTextOnce(requestOptions, onChunk)
  );
}

export function parseGeminiJson<T>(raw: string): T {
  return parseSafeJson<T>(raw);
}

function parseStructuredJson<T>(
  raw: string,
  schema: Record<string, unknown>
): T {
  return parseSafeJson<T>(raw, {
    expectArray: String(schema.type).toUpperCase() === "ARRAY",
  });
}

export async function generateGeminiJson<T>(
  opts: GeminiRequestOptions & { jsonSchema: Record<string, unknown> },
  validate?: GeminiJsonValidator<T>
): Promise<T> {
  const raw = await generateGeminiText(opts);
  return parseOrRepairGeminiJson<T>(opts, raw, validate);
}

export async function parseOrRepairGeminiJson<T>(
  opts: GeminiRequestOptions & { jsonSchema: Record<string, unknown> },
  raw: string,
  validate?: GeminiJsonValidator<T>
): Promise<T> {
  const parseAndValidate = async (text: string): Promise<T> => {
    const parsed = parseStructuredJson<unknown>(text, opts.jsonSchema);
    if (!hasStructuredContent(parsed)) {
      throw new Error("The model returned no valid structured items.");
    }
    return validate ? await validate(parsed) : (parsed as T);
  };
  const describe = (error: unknown) =>
    error instanceof Error ? error.message : String(error);
  try {
    return await parseAndValidate(raw);
  } catch (initialError) {
    const config = getProviderConfig(opts);
    try {
      const repaired = await generateGeminiText({
        ...opts,
        temperature: 0,
        maxOutputTokens: Math.min(
          opts.maxOutputTokens ?? 1200,
          config.provider !== "gemini"
            ? loadAiSettings().localMaxOutputTokens
            : 2400
        ),
        systemInstruction:
          "Fix invalid JSON to match schema. Valid compact JSON only. Escape quotes/newlines. No fences/prose.",
        userPrompt: `Error: ${describe(initialError)}\nRaw:\n${raw}`,
      });
      return await parseAndValidate(repaired);
    } catch (repairError) {
      if (isRateLimitApiError(repairError)) throw repairError;
      const providerLabel =
        config.provider === "gemini"
          ? "Gemini"
          : config.provider === "opencode"
            ? "OpenCode"
            : "Local AI";
      throw new Error(
        `${providerLabel} model ${config.model} returned invalid JSON and automatic repair failed: ${describe(repairError)} (initial parse error: ${describe(initialError)})`
      );
    }
  }
}

export async function testGeminiConnection(options: {
  apiKey?: string;
  modelId?: string;
  provider?: AiProvider;
  baseUrl?: string;
  openCodeUsername?: string;
  openCodePassword?: string;
} = {}): Promise<void> {
  const response = await generateGeminiText({
    tier: "fast",
    ...options,
    systemInstruction: "Reply with OK only.",
    userPrompt: "Connection test",
    temperature: 0,
  });
  if (!response.trim()) {
    throw new Error("AI connection test returned an empty response.");
  }
}

export async function fetchLocalModels(
  baseUrl: string,
  apiKey?: string
): Promise<string[]> {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error(`Invalid OpenAI-compatible base URL: ${baseUrl}`);
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("OpenAI-compatible base URL must use HTTP or HTTPS.");
  }
  let path = url.pathname.replace(/\/+$/, "");
  path = path.replace(/\/chat\/completions$/i, "");
  if (!path.endsWith("/models")) {
    if (!/\/v\d+$/i.test(path)) path += "/v1";
    path += "/models";
  }
  url.pathname = path;
  url.search = "";
  url.hash = "";

  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey?.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  const response = await requestEndpoint(
    url.toString(),
    { method: "GET", headers },
    true
  );
  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(
      `Model discovery failed (${response.status}): ${getErrorDetail(
        responseText,
        response.statusText
      )}`
    );
  }
  let payload: unknown;
  try {
    payload = JSON.parse(responseText) as unknown;
  } catch (error) {
    throw new Error(
      `Local model discovery returned invalid JSON: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  if (!payload || typeof payload !== "object") {
    throw new Error("Local model discovery response must be an object.");
  }
  const record = payload as Record<string, unknown>;
  const models = Array.isArray(record.data)
    ? record.data
    : Array.isArray(record.models)
      ? record.models
      : null;
  if (!models) throw new Error("Local model response did not contain a model list.");
  return models
    .map((model) => {
      if (typeof model === "string") return model.trim();
      if (model && typeof model === "object") {
        const item = model as Record<string, unknown>;
        const id = item.id ?? item.name;
        return typeof id === "string" ? id.trim() : "";
      }
      return "";
    })
    .filter((model, index, list) => Boolean(model) && list.indexOf(model) === index);
}

export const fetchOpenAiModels = fetchLocalModels;
