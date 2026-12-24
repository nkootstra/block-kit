const NOT_FOUND = new Set([
  "user_not_found",
  "user_not_visible",
  "users_not_found",
  "channel_not_found",
]);

/** Slack's error code, from a `WebClient` platform error or a client that throws `Error(code)`. */
export function slackError(error: unknown): string | undefined {
  const data = (error as { data?: { error?: unknown } } | undefined)?.data;
  if (typeof data?.error === "string") return data.error;
  const message = error instanceof Error ? error.message : undefined;
  return message && /^[a-z_]+$/.test(message) ? message : undefined;
}

/** Whether Slack answered that the bot can't see this id, as opposed to not answering at all. */
export function isNotFound(error: unknown): boolean {
  return NOT_FOUND.has(slackError(error) ?? "");
}
