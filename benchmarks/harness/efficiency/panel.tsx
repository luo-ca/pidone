import type { ReactNode } from "react";
import type { Task } from "../../shared/contracts";

export interface PanelProps {
  project: string;
  locale: "zh" | "en";
  tasks: Task[];
  openTask(task: Task): void;
  children: ReactNode;
}

export function Panel({ children }: PanelProps) {
  return <>{children}</>;
}
