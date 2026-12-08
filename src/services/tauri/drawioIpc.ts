import { invokeCommand } from "./invoke";

export const DRAWIO_DOWNLOAD_SIZE_BYTES = 54_288_848;

export interface DrawioRuntimeStatus {
  installed: boolean;
  version: string;
  downloadSizeBytes: number;
  installedSizeBytes: number;
  baseUrl: string;
}

export interface DrawioDownloadProgressPayload {
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
}

export function getDrawioRuntimeStatus(): Promise<DrawioRuntimeStatus> {
  return invokeCommand<DrawioRuntimeStatus>("drawio_runtime_status");
}

export function downloadDrawioRuntime(): Promise<DrawioRuntimeStatus> {
  return invokeCommand<DrawioRuntimeStatus>("drawio_download_runtime");
}
