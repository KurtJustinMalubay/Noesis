import { invokeCommand } from "./invoke";

export interface KokoroStatus {
  modelReady: boolean;
  downloadedVoices: string[];
  modelSizeBytes: number;
  dataDir: string;
}

export interface KokoroDownloadProgressPayload {
  stage: string;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
  voice: string;
}

export function getKokoroModelStatus(): Promise<KokoroStatus> {
  return invokeCommand<KokoroStatus>("kokoro_model_status");
}

export function warmupKokoroVoice(voice: string): Promise<void> {
  return invokeCommand<void>("kokoro_warmup", { voice });
}

export function downloadKokoroModel(voice: string): Promise<KokoroStatus> {
  return invokeCommand<KokoroStatus>("kokoro_download_model", { voice });
}

export function deleteKokoroModels(): Promise<void> {
  return invokeCommand<void>("kokoro_delete_models");
}

export function speakWithKokoro(params: {
  text: string;
  voice: string;
  speed: number;
}): Promise<void> {
  return invokeCommand<void>("kokoro_speak", params);
}

export function stopKokoroSpeech(): Promise<void> {
  return invokeCommand<void>("kokoro_stop");
}
