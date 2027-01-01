import {
  fetchOpenCodeModels,
  fetchLocalModels,
  generateGeminiJson,
  generateGeminiText,
  getLocalOutputTokenBudget,
  isRateLimitApiError,
  parseGeminiJson,
  parseOrRepairGeminiJson,
  streamGeminiText,
} from "../src/ai/geminiClient.ts";
import {
  GEMINI_MODEL_OPTIONS,
  loadAiSettings,
} from "../src/ai/keyStore.ts";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) =>
      key === "noesis.ai.settings.v1" ? storedAiSettings : null,
    setItem: () => {},
  },
});

const originalFetch = globalThis.fetch;
let storedAiSettings: string | null = null;
const receivedChunks: string[] = [];
let requestedUrl = "";
let requestedHeaders = new Headers();

function makeResponse(data: string): Response {
  const encoder = new TextEncoder();
  const byteStream = new ReadableStream<Uint8Array>({
    start(controller) {
      const bytes = encoder.encode(data);
      for (let offset = 0; offset < bytes.length; offset += 7) {
        controller.enqueue(bytes.slice(offset, offset + 7));
      }
      controller.close();
    },
  });
  return new Response(byteStream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

async function run(): Promise<void> {
  try {
    const defaultLocalSettings = loadAiSettings();
    assert(
      defaultLocalSettings.localContextWindowTokens === 4096 &&
        defaultLocalSettings.localMaxOutputTokens === 2048 &&
        getLocalOutputTokenBudget(3584) === 2048,
      "local defaults should leave enough response budget for lessons and multi-question quizzes"
    );

    const repairedJson = parseGeminiJson<{
      lesson_markdown: string;
      flashcards: Array<{ front: string; back: string }>;
    }>(
      '```json\n{"lesson_markdown":"# Lesson\nUse \\Sigma^* and printf("hello");\n```c\nint *pt = 0;\n```","flashcards":[]}\n```'
    );
    assert(
      repairedJson.lesson_markdown.includes("\\Sigma^*") &&
        repairedJson.lesson_markdown.includes('printf("hello")') &&
        repairedJson.lesson_markdown.includes("int *pt = 0;"),
      "fenced JSON should recover LaTeX backslashes, embedded quotes, and control characters"
    );

    assert(
      GEMINI_MODEL_OPTIONS.some(
        (model) => model.id === "gemini-4-hydrogen"
      ),
      "Gemini 4 Hydrogen should be available in the shared model list"
    );

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => {
      requestedUrl = String(input);
      requestedHeaders = new Headers(init?.headers);
      return makeResponse(
        [
          `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "Hello " }] } }] })}\n\n`,
          `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "world." }] } }] })}\n\n`,
        ].join("")
      );
    }) as typeof fetch;

    const streamed = await streamGeminiText(
      {
        tier: "fast",
        apiKey: "test-key",
        systemInstruction: "Test",
        userPrompt: "Stream",
      },
      (chunk) => receivedChunks.push(chunk)
    );
    assert(streamed === "Hello world.", "SSE text chunks should concatenate");
    assert(
      receivedChunks.join("") === streamed,
      "Each text delta should be delivered to the live callback"
    );
    assert(
      requestedUrl.includes(":streamGenerateContent?alt=sse"),
      "Gemini streaming endpoint should request SSE"
    );
    assert(
      requestedHeaders.get("x-goog-api-key") === "test-key" &&
        !requestedUrl.includes("key="),
      "Gemini API keys should be sent only through the request header"
    );

    globalThis.fetch = (async () =>
      makeResponse(
        `data: malformed-json\n\ndata: ${JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Recovered partial" }] } }],
        })}`
      )) as typeof fetch;
    const recovered = await streamGeminiText(
      {
        tier: "fast",
        apiKey: "test-key",
        systemInstruction: "Test",
        userPrompt: "Recover",
      },
      () => {}
    );
    assert(
      recovered === "Recovered partial",
      "Malformed events and a final unterminated SSE event should not discard valid text"
    );

    let requestBody: Record<string, unknown> | null = null;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requestedUrl = String(input);
      requestedHeaders = new Headers(init?.headers);
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Model OK" }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    const generated = await generateGeminiText({
      tier: "fast",
      modelId: "custom-fast-model",
      maxOutputTokens: 123,
      apiKey: "test-key",
      systemInstruction: "Test",
      userPrompt: "Model",
    });
    assert(generated === "Model OK", "JSON generation should return model text");
    assert(
      requestedUrl.includes("/models/custom-fast-model:generateContent"),
      "custom model IDs should be used in the request endpoint"
    );
    assert(
      !requestedUrl.includes("?") &&
        requestedHeaders.get("x-goog-api-key") === "test-key",
      "Gemini generation should use a clean endpoint and key header"
    );
    assert(
      JSON.stringify(requestBody).includes('"maxOutputTokens":123'),
      "generation requests should include the configured output token limit"
    );

    let structuredRequestBody: Record<string, unknown> | null = null;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      structuredRequestBody = JSON.parse(String(init?.body)) as Record<
        string,
        unknown
      >;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '{"lesson_markdown":"# Structured","mermaid_diagram":"","flashcards":[]}',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    const structured = await generateGeminiJson<{
      lesson_markdown: string;
      mermaid_diagram: string;
      flashcards: unknown[];
    }>({
      tier: "synthesis",
      apiKey: "test-key",
      systemInstruction: "Return JSON.",
      userPrompt: "Structured output",
      jsonSchema: {
        type: "OBJECT",
        properties: { lesson_markdown: { type: "STRING" } },
      },
    });
    const structuredConfig = structuredRequestBody?.generationConfig as
      | Record<string, unknown>
      | undefined;
    assert(
      structured.lesson_markdown === "# Structured" &&
        structuredConfig?.responseMimeType === "application/json" &&
        structuredConfig?.responseSchema !== undefined,
      "Gemini structured requests should enforce JSON MIME type and schema"
    );
    let validationRequestCount = 0;
    globalThis.fetch = (async () => {
      validationRequestCount += 1;
      const text =
        validationRequestCount === 1
          ? '{"value":"invalid"}'
          : '{"value":"valid"}';
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    const validated = await generateGeminiJson<{ value: string }>(
      {
        tier: "fast",
        apiKey: "test-key",
        systemInstruction: "Return JSON.",
        userPrompt: "Validated output",
        jsonSchema: {
          type: "OBJECT",
          properties: { value: { type: "STRING" } },
          required: ["value"],
        },
      },
      (value) => {
        if (
          !value ||
          typeof value !== "object" ||
          !("value" in value) ||
          value.value !== "valid"
        ) {
          throw new Error("value must be valid");
        }
        return { value: value.value };
      }
    );
    assert(
      validated.value === "valid" && validationRequestCount === 2,
      "structured responses should be runtime-validated and receive at most one repair"
    );

    storedAiSettings = JSON.stringify({
      provider: "gemini",
      apiKey: "test-key",
      fastModel: "gemini-4-hydrogen",
      synthesisModel: "gemini-3.5-flash-lite",
    });
    const retryUrls: string[] = [];
    let unavailableAttempts = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      retryUrls.push(url);
      if (
        url.includes("/models/gemini-3.5-flash-lite:") &&
        unavailableAttempts < 4
      ) {
        unavailableAttempts += 1;
        return new Response(
          JSON.stringify({
            error: { code: 503, status: "UNAVAILABLE", message: "Overloaded" },
          }),
          { status: 503, headers: { "Retry-After": "0" } }
        );
      }
      return makeResponse(
        `data: ${JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Fallback succeeded" }] } }],
        })}\n\n`
      );
    }) as typeof fetch;
    const fallbackReply = await streamGeminiText(
      {
        tier: "synthesis",
        apiKey: "test-key",
        systemInstruction: "Test",
        userPrompt: "Recover from service unavailable",
      },
      () => {}
    );
    assert(
      fallbackReply === "Fallback succeeded" &&
        unavailableAttempts === 4 &&
        retryUrls.length === 5 &&
        retryUrls.every((url) =>
          url.includes("/models/gemini-3.5-flash-lite:")
        ),
      "generation should retry the selected model before switching to an alternate"
    );

    storedAiSettings = JSON.stringify({
      provider: "gemini",
      apiKey: "test-key",
      fastModel: "gemini-3.5-flash-lite",
      synthesisModel: "gemini-3.5-flash-lite",
    });
    const sameModelUrls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      sameModelUrls.push(url);
      if (url.includes("/models/gemini-3.5-flash-lite:")) {
        return new Response(
          JSON.stringify({
            error: { code: 503, status: "UNAVAILABLE", message: "Overloaded" },
          }),
          { status: 503, headers: { "Retry-After": "0" } }
        );
      }
      return makeResponse(
        `data: ${JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Alternate model succeeded" }] } }],
        })}\n\n`
      );
    }) as typeof fetch;
    const alternateModelReply = await streamGeminiText(
      {
        tier: "synthesis",
        apiKey: "test-key",
        systemInstruction: "Test",
        userPrompt: "Recover when both configured models match",
      },
      () => {}
    );
    assert(
      alternateModelReply === "Alternate model succeeded" &&
        sameModelUrls.some((url) => url.includes("/models/gemini-3.8-flash:")) &&
        sameModelUrls.some((url) =>
          url.includes("/models/gemini-3.5-flash-lite:")
        ),
      "an overloaded model should be retried before using a distinct supported fallback"
    );

    storedAiSettings = JSON.stringify({
      provider: "gemini",
      apiKey: "test-key",
      fastModel: "gemini-4-hydrogen",
      synthesisModel: "gemini-3.5-flash-lite",
    });
    const apiError = JSON.stringify({
      error: { code: 404, message: "Model not found" },
    });
    globalThis.fetch = (async () =>
      new Response(apiError, {
        status: 404,
        statusText: "Not Found",
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;
    try {
      await generateGeminiText({
        tier: "fast",
        modelId: "gemini-4-hydrogen",
        apiKey: "test-key",
        systemInstruction: "Test",
        userPrompt: "Fail",
      });
      throw new Error("Expected Gemini API failure.");
    } catch (error) {
      assert(
        error instanceof Error &&
          error.message.includes(
            'Gemini model "gemini-4-hydrogen" isn\'t available for this API project'
          ) &&
          error.message.includes("choose another supported model"),
        "API failures should explain model access problems and what to do next"
      );
    }

    try {
      await streamGeminiText(
        {
          tier: "fast",
          modelId: "gemini-4-hydrogen",
          apiKey: "test-key",
          systemInstruction: "Test",
          userPrompt: "Fail stream",
        },
        () => {}
      );
      throw new Error("Expected Gemini streaming API failure.");
    } catch (error) {
      assert(
        error instanceof Error &&
          error.message.includes(
            'Gemini model "gemini-4-hydrogen" isn\'t available for this API project'
          ) &&
          error.message.includes("choose another supported model"),
        "stream failures should explain model access problems and what to do next"
      );
    }

    storedAiSettings = JSON.stringify({
      provider: "gemini",
      apiKey: "test-key",
      fastModel: "gemini-4-hydrogen",
      synthesisModel: "gemini-3.5-flash-lite",
    });
    let quotaRequestCount = 0;
    globalThis.fetch = (async () => {
      quotaRequestCount += 1;
      return new Response(
        JSON.stringify({
          error: {
            code: 429,
            status: "RESOURCE_EXHAUSTED",
            message: "You exceeded your current quota.",
          },
        }),
        {
          status: 429,
          statusText: "Too Many Requests",
          headers: { "Content-Type": "application/json" },
        }
      );
    }) as typeof fetch;
    try {
      await streamGeminiText(
        {
          tier: "fast",
          provider: "gemini",
          apiKey: "test-key",
          rateLimitMode: "fail-fast",
          systemInstruction: "Test",
          userPrompt: "Quota",
        },
        () => {}
      );
      throw new Error("Expected Gemini quota failure.");
    } catch (error) {
      assert(
        error instanceof Error &&
          error.message.includes("You've reached your Gemini API quota") &&
          error.message.includes("Google AI Studio") &&
          error.message.includes("subscription limits are separate") &&
          !error.message.includes("RESOURCE_EXHAUSTED") &&
          quotaRequestCount === 1,
        "fail-fast Gemini quota failures should be surfaced after one request without fallback attempts"
      );
    }
    quotaRequestCount = 0;
    try {
      await parseOrRepairGeminiJson(
        {
          tier: "fast",
          provider: "gemini",
          apiKey: "test-key",
          rateLimitMode: "fail-fast",
          systemInstruction: "Test",
          userPrompt: "Repair this response",
          jsonSchema: {
            type: "OBJECT",
            properties: { lessonMarkdown: { type: "STRING" } },
            required: ["lessonMarkdown"],
          },
        },
        "not JSON"
      );
      throw new Error("Expected Gemini quota failure during JSON repair.");
    } catch (error) {
      assert(
        isRateLimitApiError(error) && quotaRequestCount === 1,
        "JSON repair should preserve quota errors instead of hiding them as parse failures"
      );
    }
    assert(
      isRateLimitApiError(
        new Error("Gemini API quota exceeded while repairing JSON")
      ),
      "wrapped quota messages should be recognized as rate-limit failures"
    );
    let invalidRepairRequestCount = 0;
    globalThis.fetch = (async () => {
      invalidRepairRequestCount += 1;
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "still not JSON" }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    try {
      await parseOrRepairGeminiJson(
        {
          tier: "fast",
          provider: "gemini",
          apiKey: "test-key",
          rateLimitMode: "fail-fast",
          systemInstruction: "Test",
          userPrompt: "Repair this response",
          jsonSchema: {
            type: "OBJECT",
            properties: { lessonMarkdown: { type: "STRING" } },
            required: ["lessonMarkdown"],
          },
        },
        "also not JSON"
      );
      throw new Error("Expected invalid JSON repair failure.");
    } catch (error) {
      assert(
        error instanceof Error &&
          error.message.includes("automatic repair failed") &&
          error.message.includes("initial parse error") &&
          invalidRepairRequestCount === 1,
        "JSON repair failures should report both parse stages without making extra repair requests"
      );
    }
    storedAiSettings = JSON.stringify({
      provider: "gemini",
      apiKey: "test-key",
      fastModel: "gemini-4-neon",
      synthesisModel: "gemini-3.1-flash-lite",
    });
    const rateLimitFallbackModels: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      rateLimitFallbackModels.push(url);
      if (url.includes("/models/gemini-4-neon:")) {
        return new Response(
          JSON.stringify({
            error: { code: 429, message: "Too many requests." },
          }),
          { status: 429, statusText: "Too Many Requests" }
        );
      }
      return makeResponse(
        `data: ${JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Alternate model worked" }] } }],
        })}\n\n`
      );
    }) as typeof fetch;
    const rateLimitFallbackReply = await streamGeminiText(
      {
        tier: "fast",
        provider: "gemini",
        apiKey: "test-key",
        rateLimitMode: "fallback",
        systemInstruction: "Test",
        userPrompt: "Recover once on a rate limit",
      },
      () => {}
    );
    assert(
      rateLimitFallbackReply === "Alternate model worked" &&
        rateLimitFallbackModels.length === 2 &&
        rateLimitFallbackModels[0].includes(
          "/models/gemini-4-neon:"
        ) &&
        rateLimitFallbackModels[1].includes(
          "/models/gemini-3.1-flash-lite:"
        ),
      `bounded Gemini rate-limit fallback should try one alternate model without retrying the primary; reply=${rateLimitFallbackReply}; urls=${rateLimitFallbackModels.join(", ")}`
    );

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: { code: 505, message: "Unsupported HTTP version" },
        }),
        {
          status: 505,
          statusText: "HTTP Version Not Supported",
          headers: { "Content-Type": "application/json" },
        }
      )) as typeof fetch;
    try {
      await generateGeminiText({
        tier: "synthesis",
        modelId: "custom/synthesis model",
        apiKey: "test-key",
        systemInstruction: "Test",
        userPrompt: "505",
      });
      throw new Error("Expected Gemini HTTP 505 failure.");
    } catch (error) {
      assert(
        error instanceof Error &&
          error.message.includes(
            "Gemini couldn't complete the request. Try again."
          ),
        "unclassified provider errors should use plain language and a next step"
      );
    }

    const abortController = new AbortController();
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const requestSignal = init?.signal;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const sendPartial = () => {
            controller.enqueue(
              new TextEncoder().encode(
                `data: ${JSON.stringify({
                  candidates: [{ content: { parts: [{ text: "Partial" }] } }],
                })}\n\n`
              )
            );
          };
          if (requestSignal?.aborted) {
            controller.error(new DOMException("Aborted", "AbortError"));
            return;
          }
          sendPartial();
          requestSignal?.addEventListener(
            "abort",
            () => controller.error(new DOMException("Aborted", "AbortError")),
            { once: true }
          );
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    }) as typeof fetch;
    const abortableStream = streamGeminiText(
      {
        tier: "fast",
        apiKey: "test-key",
        systemInstruction: "Test",
        userPrompt: "Stop",
        signal: abortController.signal,
      },
      () => {}
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    abortController.abort();
    try {
      await abortableStream;
      throw new Error("Expected an aborted Gemini stream.");
    } catch (error) {
      assert(
        abortController.signal.aborted &&
          error instanceof Error &&
          error.name === "AbortError",
        "an abort signal should stop an active SSE response"
      );
    }

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true }
        );
      })) as typeof fetch;
    try {
      await generateGeminiText({
        tier: "fast",
        systemInstruction: "Test timeout",
        userPrompt: "Wait forever",
        timeoutMs: 20,
      });
      throw new Error("Expected the AI request to time out.");
    } catch (error) {
      assert(
        error instanceof Error &&
          error.message.includes("took too long to respond") &&
          error.message.includes("Try again"),
        "non-responsive AI endpoints should fail with a clear, bounded timeout message"
      );
    }

    globalThis.fetch = (async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                `data: ${JSON.stringify({
                  candidates: [{ content: { parts: [{ text: "Partial" }] } }],
                })}\n\n`
              )
            );
            setTimeout(() => controller.error(new Error("connection lost")), 0);
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } }
      )) as typeof fetch;
    try {
      await streamGeminiText(
        {
          tier: "fast",
          systemInstruction: "Test stream recovery",
          userPrompt: "Fail after a partial answer",
        },
        () => {}
      );
      throw new Error("Expected the partial stream to fail.");
    } catch (error) {
      assert(
        error instanceof Error && error.message.includes("connection lost"),
        "a stream interrupted after partial output must not resolve as success"
      );
    }

    storedAiSettings = JSON.stringify({
      provider: "openai-compatible",
      apiKey: "saved-gemini-secret",
      localBaseUrl: "http://localhost:11434/v1",
      localModel: "qwen2.5",
      localContextWindowTokens: 2048,
      localMaxOutputTokens: 1200,
    });
    let localRequestBody: Record<string, unknown> | null = null;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requestedUrl = String(input);
      requestedHeaders = new Headers(init?.headers);
      localRequestBody = JSON.parse(String(init?.body)) as Record<
        string,
        unknown
      >;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Local model OK" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    const localText = await generateGeminiText({
      tier: "fast",
      systemInstruction: "Test",
      userPrompt: "Local",
      maxOutputTokens: 77,
    });
    assert(localText === "Local model OK", "local chat completions should parse");
    assert(
      requestedUrl === "http://localhost:11434/v1/chat/completions",
      "local base URLs should resolve to the OpenAI-compatible chat endpoint"
    );
    assert(
      !requestedHeaders.has("x-goog-api-key") &&
        !requestedHeaders.has("Authorization") &&
        localRequestBody?.model === "qwen2.5" &&
        localRequestBody?.max_tokens === 77 &&
        localRequestBody?.temperature === 0.4 &&
        localRequestBody?.top_p === 0.9,
      "local requests should use the configured model without a Gemini key"
    );

    let discoveryHeaders = new Headers();
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      discoveryHeaders = new Headers(init?.headers);
      return new Response(
        JSON.stringify({ data: [{ id: "qwen2.5" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    const discoveredModels = await fetchLocalModels(
      "http://127.0.0.1:11434/v1"
    );
    assert(
      discoveredModels[0] === "qwen2.5" &&
        !discoveryHeaders.has("Authorization"),
      "local model discovery must not forward a saved Gemini key"
    );

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      localRequestBody = JSON.parse(String(init?.body)) as Record<
        string,
        unknown
      >;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Local bounded output" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    await generateGeminiText({
      tier: "synthesis",
      systemInstruction: "Long system context ".repeat(100),
      userPrompt: "Long user context ".repeat(300),
      maxOutputTokens: 2100,
    });
    const localMessages = localRequestBody?.messages as
      | Array<{ content: string }>
      | undefined;
    assert(
      localRequestBody?.max_tokens === 1200 &&
        Math.ceil(
          (localMessages?.reduce((sum, message) => sum + message.content.length, 0) ??
            0) / 4
        ) <= 720,
        "configured local output and input budgets should fit a 2048-token context"
    );

    storedAiSettings = JSON.stringify({
      provider: "openai-compatible",
      localBaseUrl: "http://localhost:11434/v1",
      localModel: "qwen2.5",
      localContextWindowTokens: 4096,
      localMaxOutputTokens: 1600,
      localTemperature: 0.7,
      localTopP: 0.8,
    });
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      localRequestBody = JSON.parse(String(init?.body)) as Record<
        string,
        unknown
      >;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Customized local model OK" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    await generateGeminiText({
      tier: "synthesis",
      systemInstruction: "Long system context ".repeat(1000),
      userPrompt: "Long user context ".repeat(5000),
      maxOutputTokens: 2400,
    });
    const customizedMessages = localRequestBody?.messages as
      | Array<{ content: string }>
      | undefined;
    assert(
      localRequestBody?.max_tokens === 1600 &&
        localRequestBody?.temperature === 0.7 &&
        localRequestBody?.top_p === 0.8 &&
        Math.ceil(
          (customizedMessages?.reduce(
            (sum, message) => sum + message.content.length,
            0
          ) ?? 0) / 4
        ) <= 2368,
      "custom local context, output, and sampling settings should govern request construction"
    );

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      localRequestBody = JSON.parse(String(init?.body)) as Record<
        string,
        unknown
      >;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Temperature override OK" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    await generateGeminiText({
      tier: "fast",
      systemInstruction: "Test",
      userPrompt: "Override",
      temperature: 0.1,
    });
    assert(
      localRequestBody?.temperature === 0.1 &&
        localRequestBody?.top_p === 0.8,
      "request-specific temperature should override the local default without changing top-p"
    );

    const localChunks: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requestedUrl = String(input);
      requestedHeaders = new Headers(init?.headers);
      return makeResponse(
        [
          `data: ${JSON.stringify({ choices: [{ delta: { content: "Local " } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: { content: "stream." } }] })}\n\n`,
          "data: [DONE]\n\n",
        ].join("")
      );
    }) as typeof fetch;
    const localStream = await streamGeminiText(
      {
        tier: "fast",
        systemInstruction: "Test",
        userPrompt: "Stream",
      },
      (chunk) => localChunks.push(chunk)
    );
    assert(
      localStream === "Local stream." &&
        localChunks.join("") === localStream &&
        requestedUrl.endsWith("/chat/completions") &&
        !requestedHeaders.has("Authorization"),
      "OpenAI-compatible SSE deltas should stream progressively"
    );

    let repairCalls = 0;
    globalThis.fetch = (async () => {
      repairCalls += 1;
      const content =
        repairCalls === 1 ? "not valid json" : '{"repaired":true}';
      return new Response(
        JSON.stringify({ choices: [{ message: { content } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    const repaired = await generateGeminiJson<{ repaired: boolean }>({
      tier: "fast",
      systemInstruction: "Return JSON.",
      userPrompt: "Test repair",
      jsonSchema: {
        type: "OBJECT",
        properties: { repaired: { type: "BOOLEAN" } },
      },
    });
    assert(
      repaired.repaired && repairCalls === 2,
      "invalid local model JSON should trigger one automatic repair request"
    );

    storedAiSettings = JSON.stringify({
      provider: "openai-compatible",
      localBaseUrl: "http://192.168.1.25:1234/v1",
      localModel: "local-model",
      localTemperature: 0.9,
    });
    const structuredLocalBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      structuredLocalBodies.push(
        JSON.parse(String(init?.body)) as Record<string, unknown>
      );
      if (structuredLocalBodies.length === 1) {
        return new Response("Unsupported response_format", { status: 422 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"repaired":true}' } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    const localJsonModeResult = await generateGeminiJson<{
      repaired: boolean;
    }>({
      tier: "fast",
      systemInstruction: "Return JSON.",
      userPrompt: "Structured local request",
      temperature: 0.8,
      jsonSchema: {
        type: "OBJECT",
        properties: { repaired: { type: "BOOLEAN" } },
      },
    });
    const primaryMessages = structuredLocalBodies[0].messages as
      | Array<{ role: string; content: string }>
      | undefined;
    const fallbackMessages = structuredLocalBodies[1].messages as
      | Array<{ role: string; content: string }>
      | undefined;
    assert(
      localJsonModeResult.repaired &&
        structuredLocalBodies.length === 2 &&
        structuredLocalBodies[0].temperature === 0.25 &&
        structuredLocalBodies[0].response_format !== undefined &&
        !primaryMessages?.some(
          (message) =>
            message.role === "system" && message.content.includes('"repaired"')
        ) &&
        structuredLocalBodies[1].response_format === undefined &&
        fallbackMessages?.some(
          (message) =>
            message.role === "system" &&
            message.content.includes('"repaired"') &&
            message.content.includes("valid JSON")
        ),
      "structured local requests should avoid double schema injection on primary request and add schema text only on fallback"
    );

    storedAiSettings = JSON.stringify({
      provider: "gemini",
      apiKey: "test-key",
      fastModel: "gemini-4-hydrogen",
      synthesisModel: "gemini-3.5-flash-lite",
    });
    let geminiRepairCalls = 0;
    globalThis.fetch = (async () => {
      geminiRepairCalls += 1;
      const text =
        geminiRepairCalls === 1
          ? "not valid json"
          : '{"repaired":true}';
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;
    const repairedGemini = await generateGeminiJson<{
      repaired: boolean;
    }>({
      tier: "fast",
      systemInstruction: "Return JSON.",
      userPrompt: "Test cloud repair",
      jsonSchema: {
        type: "OBJECT",
        properties: { repaired: { type: "BOOLEAN" } },
      },
    });
    assert(
      repairedGemini.repaired && geminiRepairCalls === 2,
      "malformed Gemini structured output should receive one bounded repair request"
    );

    storedAiSettings = JSON.stringify({
      provider: "opencode",
      openCodeBaseUrl: "http://127.0.0.1:4096",
      openCodeModel: "google/gemini-2.0-flash",
      openCodeUsername: "opencode",
      openCodePassword: "test-password",
      localContextWindowTokens: 4096,
      localMaxOutputTokens: 512,
    });
    const openCodeRequests: Array<{
      url: string;
      method: string;
      headers: Headers;
      body?: Record<string, unknown>;
    }> = [];
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : undefined;
      openCodeRequests.push({
        url,
        method,
        headers: new Headers(init?.headers),
        body,
      });
      if (url.endsWith("/api/session") && method === "POST") {
        return new Response(
          JSON.stringify({
            data: {
              id: "ses_noesis_test",
              permissions: [{ action: "*", resource: "*", effect: "deny" }],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/prompt") && method === "POST") {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/wait") && method === "POST") {
        return new Response(null, { status: 204 });
      }
      if (url.includes("/message?") && method === "GET") {
        return new Response(
          JSON.stringify({
            data: [
              {
                type: "assistant",
                content: [{ type: "text", text: "OpenCode answer" }],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/ses_noesis_test") && method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected OpenCode request: ${method} ${url}`);
    }) as typeof fetch;
    const openCodeChunks: string[] = [];
    const openCodeAnswer = await streamGeminiText(
      {
        provider: "opencode",
        tier: "fast",
        systemInstruction: "Teach the concept clearly.",
        userPrompt: "Explain fractions.",
        maxOutputTokens: 128,
        jsonSchema: {
          type: "OBJECT",
          properties: { answer: { type: "STRING" } },
        },
      },
      (chunk) => openCodeChunks.push(chunk)
    );
    const openCodeCreate = openCodeRequests.find(
      (request) => request.url.endsWith("/api/session")
    );
    const openCodePrompt = openCodeRequests.find(
      (request) => request.url.endsWith("/prompt")
    );
    const openCodePermissions = openCodeCreate?.body?.permissions as
      | Array<{ action?: string; resource?: string; effect?: string }>
      | undefined;
    const openCodeSelectedModel = openCodeCreate?.body?.model as
      | { providerID?: string; id?: string }
      | undefined;
    const openCodePromptText = String(openCodePrompt?.body?.text ?? "");
    assert(
      openCodeAnswer === "OpenCode answer" &&
        openCodeChunks.join("") === openCodeAnswer &&
        openCodeRequests.some((request) => request.url.endsWith("/wait")) &&
        openCodeRequests.some(
          (request) =>
            request.url.endsWith("/ses_noesis_test") &&
            request.method === "DELETE"
        ),
      "OpenCode should wait for a text response, emit it, and delete its temporary session"
    );
    assert(
      openCodePermissions?.length === 1 &&
        openCodePermissions[0].action === "*" &&
        openCodePermissions[0].resource === "*" &&
        openCodePermissions[0].effect === "deny",
      "OpenCode sessions must deny all agent tools"
    );
    assert(
      openCodePromptText.includes("Teach the concept clearly.") &&
        openCodePromptText.includes("Explain fractions.") &&
        openCodePromptText.includes('"answer"') &&
        openCodePromptText.includes("<=128 output tokens") &&
          openCodePrompt?.headers.get("Authorization")?.startsWith("Basic ") &&
          openCodeSelectedModel?.providerID === "google" &&
          openCodeSelectedModel.id === "gemini-2.0-flash",
      "OpenCode requests should forward instructions, schema, output guidance, and Basic Auth"
    );

    let openCodeModelHeaders: Headers | undefined;
    globalThis.fetch = (async (
        input: RequestInfo | URL,
        init?: RequestInit
    ) => {
        assert(
          String(input) === "http://127.0.0.1:4096/api/model" &&
            init?.method === "GET",
          "OpenCode model discovery should call GET /api/model"
        );
        openCodeModelHeaders = new Headers(init?.headers);
        return new Response(
          JSON.stringify({
            data: [
              {
                providerID: "google",
                id: "gemini-2.0-flash",
                name: "Gemini 2.0 Flash",
                enabled: true,
                type: "chat",
              },
              {
                providerID: "disabled",
                id: "model",
                name: "Disabled model",
                enabled: false,
                type: "chat",
              },
              {
                providerID: "google",
                id: "image-model",
                name: "Image model",
                enabled: true,
                type: "image",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
    }) as typeof fetch;
    const openCodeModels = await fetchOpenCodeModels(
        "http://127.0.0.1:4096",
        "student",
        "server-password"
    );
    assert(
        openCodeModels.length === 1 &&
          openCodeModels[0].reference === "google/gemini-2.0-flash" &&
          openCodeModelHeaders?.get("Authorization") ===
            "Basic c3R1ZGVudDpzZXJ2ZXItcGFzc3dvcmQ=",
        "OpenCode model discovery should include enabled chat models and authenticate with Basic Auth"
    );

    let unconfirmedToolPromptSent = false;
    let unconfirmedToolSessionDeleted = false;
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/api/session") && method === "POST") {
        return new Response(
          JSON.stringify({ data: { id: "ses_noesis_unconfirmed" } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/prompt") && method === "POST") {
        unconfirmedToolPromptSent = true;
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/ses_noesis_unconfirmed") && method === "DELETE") {
        unconfirmedToolSessionDeleted = true;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected OpenCode safety request: ${method} ${url}`);
    }) as typeof fetch;
    let unconfirmedToolError = "";
    try {
      await generateGeminiText({
        provider: "opencode",
        tier: "fast",
        systemInstruction: "Reply briefly.",
        userPrompt: "Do not send unless tools are denied.",
      });
    } catch (error) {
      unconfirmedToolError =
        error instanceof Error ? error.message : String(error);
    }
    assert(
      unconfirmedToolError.includes("did not confirm") &&
        !unconfirmedToolPromptSent &&
        unconfirmedToolSessionDeleted,
      "OpenCode must confirm deny-all session permissions before receiving a prompt"
    );

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/api/session") && method === "POST") {
        return new Response(
          JSON.stringify({
            data: {
              id: "ses_noesis_cleanup_error",
              permissions: [{ action: "*", resource: "*", effect: "deny" }],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/prompt") && method === "POST") {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/wait") && method === "POST") {
        return new Response(null, { status: 204 });
      }
      if (url.includes("/message?") && method === "GET") {
        return new Response(
          JSON.stringify({
            data: [
              {
                type: "assistant",
                content: [{ type: "text", text: "Temporary answer" }],
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/ses_noesis_cleanup_error") && method === "DELETE") {
        return new Response(
          JSON.stringify({ error: { message: "temporary failure" } }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected OpenCode cleanup request: ${method} ${url}`);
    }) as typeof fetch;
    let openCodeCleanupError = "";
    try {
      await generateGeminiText({
        provider: "opencode",
        tier: "fast",
        systemInstruction: "Reply briefly.",
        userPrompt: "Check session cleanup.",
      });
    } catch (error) {
      openCodeCleanupError =
        error instanceof Error ? error.message : String(error);
    }
    assert(
      openCodeCleanupError.includes("could not delete temporary OpenCode session") &&
        openCodeCleanupError.includes("ses_noesis_cleanup_error"),
      "OpenCode must surface a failed temporary-session deletion instead of returning success"
    );

    let openCodeErrorSessionDeleted = false;
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/api/session") && method === "POST") {
        return new Response(
          JSON.stringify({
            data: {
              id: "ses_noesis_error",
              permissions: [{ action: "*", resource: "*", effect: "deny" }],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/prompt") && method === "POST") {
        return new Response(
          JSON.stringify({ error: { message: "unauthorized" } }),
          { status: 401, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/ses_noesis_error") && method === "DELETE") {
        openCodeErrorSessionDeleted = true;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected OpenCode error request: ${method} ${url}`);
    }) as typeof fetch;
    let openCodeAuthError = "";
    try {
      await generateGeminiText({
        provider: "opencode",
        tier: "fast",
        systemInstruction: "Reply briefly.",
        userPrompt: "Test authentication.",
      });
    } catch (error) {
      openCodeAuthError =
        error instanceof Error ? error.message : String(error);
    }
    assert(
      openCodeAuthError.includes("Check the username and password") &&
        openCodeErrorSessionDeleted,
      "OpenCode authentication failures should be clear and still delete the temporary session"
    );

    storedAiSettings = JSON.stringify({
      fastModel: "gemini-2.5-flash-lite",
      synthesisModel: "gemini-2.5-flash",
    });
    const migratedSettings = loadAiSettings();
    assert(
      migratedSettings.fastModel === "gemini-3.5-flash-lite" &&
        migratedSettings.synthesisModel === "gemini-3.5-flash-lite",
      "deprecated saved model preferences should migrate to the Flash-Lite default"
    );
    console.log("✓ Gemini SSE chunking and recovery tests passed!");
  } finally {
    globalThis.fetch = originalFetch;
  }
}

run().catch((error) => {
  console.error("Streaming test failed:", error);
  process.exitCode = 1;
});
