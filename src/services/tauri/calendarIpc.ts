import { invokeCommand } from "./invoke";

export function toggleMiniAgendaWindow(): Promise<void> {
  return invokeCommand<void>("toggle_mini_agenda_window");
}

export function closeMiniAgendaWindow(): Promise<void> {
  return invokeCommand<void>("close_mini_agenda_window");
}
