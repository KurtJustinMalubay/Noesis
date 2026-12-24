import { invokeCommand } from "./invoke";

export function toggleMiniAgendaWindow(): Promise<boolean> {
  return invokeCommand<boolean>("toggle_mini_agenda_window");
}

export function closeMiniAgendaWindow(): Promise<void> {
  return invokeCommand<void>("close_mini_agenda_window");
}
