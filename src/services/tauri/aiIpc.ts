import { Channel } from "@tauri-apps/api/core";
import { invokeCommand } from "./invoke.ts";

export interface LocalAiProxyResponse {
  status: number;
  status_text: string;
  body: string;
}

export function localAiRequest(params: {
  url: string;
  method: "GET" | "POST" | "DELETE";
  headers: Record<string, string>;
  body?: string;
}): Promise<LocalAiProxyResponse> {
  return invokeCommand<LocalAiProxyResponse>("local_ai_request", params);
}

export function localAiStream(params: {
  url: string;
  headers: Record<string, string>;
  body: string;
  onEvent: Channel<string>;
}): Promise<LocalAiProxyResponse> {
  return invokeCommand<LocalAiProxyResponse>("local_ai_stream", params);
}
