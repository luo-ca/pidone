import { readFileSync } from "node:fs";
import { inbox } from "./release/inbox.mjs";
import { replay } from "./release/review.mjs";
const items = JSON.parse(readFileSync(0, "utf8"));
const results = items.map(x => replay(x.release, x.entries, x.events));
console.log(JSON.stringify({ results, inbox: inbox(items) }));
