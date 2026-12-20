import { createHash } from "node:crypto";
import { uuid } from "./privacy";
export function identity(v: unknown, s: unknown) {
  if (
    typeof v !== "string" ||
    typeof s !== "string" ||
    !uuid.test(v) ||
    !uuid.test(s)
  )
    return null;
  const hash = (x: string) => createHash("sha256").update(x).digest("hex");
  return { visitor_key: "anon:" + hash(v), session_key: hash(s) };
}
