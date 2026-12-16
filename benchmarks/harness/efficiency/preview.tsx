import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Panel } from "./src/web/components/panel";
import type { Task } from "./src/shared/contracts";

const start = Date.parse("2025-12-31T23:00:00-05:00");
function item(id: string, time: number, end: number | null, tags: string[], ms?: number, parent?: string): Task {
  return { id, title: id + ",计划;A", tags, relatedTaskId: parent ?? null, deletedAt: null,
    createdAt: new Date(time).toISOString(), updatedAt: new Date(end ?? time).toISOString(),
    status: end ? "completed" : "paused",
    elapsed: ms == null ? undefined : { state:"recorded", revision:2, accumulatedMs:ms, runningSince:null }
  } as Task;
}
const hour = 3600000;
const tasks = [
  item("A", start, start+2*hour, ["red","blue"], 1000),
  item("B", start+hour, start+2*hour, ["red"], 3000, "A"),
  item("C", start+hour, null, ["red"]),
  { ...item("X", start+hour, start+2*hour, ["red"], 88000), deletedAt:"2026-02-01" },
  item("DST",Date.parse("2026-03-08T01:30-05:00"),Date.parse("2026-03-08T03:30-04:00"),["blue"],3600000),
  ...Array.from({length:1000}, (_,i) => item("N"+i, start, start+hour, ["gray"], 1000)),
];
const other = [item("OTHER",start,start+hour,["green"],42)];
function Preview() {
  const [project, select] = useState("alpha");
  const [locale, language] = useState<"zh"|"en">("zh");
  const [current, open] = useState<Task>();
  return <>
    <nav>
      <button id="alpha" onClick={()=>select("alpha")}>Alpha</button>
      <button id="beta" onClick={()=>select("beta")}>Beta</button>
      <button id="language" onClick={()=>language(locale==="zh"?"en":"zh")}>中文 / English</button>
      <output id="details">{current?.id}</output>
    </nav>
    <Panel project={project} locale={locale} tasks={project==="alpha"?tasks:other} openTask={open}>
      <section id="original">PiDone</section>
    </Panel>
  </>;
}
createRoot(document.getElementById("root")!).render(<Preview/>);
