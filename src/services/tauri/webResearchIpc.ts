import { isTauri } from "@tauri-apps/api/core";
import { invokeCommand } from "./invoke.ts";

export interface WebSourceResult {
  source_api: string;
  title: string;
  url: string;
  domain: string;
  content: string;
}

export async function webSearchOpenSources(params: {
  query: string;
  topicHint?: string;
  maxResults?: number;
}): Promise<WebSourceResult[]> {
  if (!isTauri()) return [];
  return invokeCommand<WebSourceResult[]>("web_search_open_sources", {
    query: params.query,
    topicHint: params.topicHint ?? null,
    maxResults: params.maxResults ?? 6,
  });
}

export async function webSearchByok(params: {
  provider: "tavily" | "brave" | "searxng";
  query: string;
  apiKey?: string;
  baseUrl?: string;
  maxResults?: number;
}): Promise<WebSourceResult[]> {
  if (!isTauri()) return [];
  return invokeCommand<WebSourceResult[]>("web_search_byok", {
    provider: params.provider,
    query: params.query,
    apiKey: params.apiKey ?? null,
    baseUrl: params.baseUrl ?? null,
    maxResults: params.maxResults ?? 5,
  });
}
