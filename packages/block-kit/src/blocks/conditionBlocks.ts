import { objectsIn } from "../payloadValues";
import type { Json } from "../types";

/** This library only ever renders as Slack's desktop client, matching the Builder's preview. */
const CLIENT = "desktop";

interface ConditionClause {
  type: string;
  op?: "=" | "!=";
  value?: string;
}

function matches(condition: ConditionClause): boolean {
  if (condition.type !== "client") return false;
  const isEqual = condition.value === CLIENT;
  return condition.op === "!=" ? !isEqual : isEqual;
}

/** The blocks a `condition` shows: the first case whose conditions all match, else `default`. */
export function shownBlocks(condition: Json): Json[] {
  const matched = objectsIn(condition.cases).find((c) =>
    objectsIn<ConditionClause>(c.conditions).every(matches),
  );
  return objectsIn<Json>(matched?.blocks ?? condition.default);
}
