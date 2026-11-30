import { invokeCommand } from "./invoke";

export function isMicrosoftStoreInstall(): Promise<boolean> {
  return invokeCommand<boolean>("is_microsoft_store_install");
}
