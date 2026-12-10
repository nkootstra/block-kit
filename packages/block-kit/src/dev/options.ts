import { parseArgs } from "node:util";

export const HELP = `Usage: block-kit dev [options]

Runs a local Slack stand-in: a browser UI that sends interactions to your app, signed like Slack
does, and a fake Web API that shows your app's replies.

Options:
  --port <port>            Port the emulator serves on (default 4000)
  --host <host>            Address to listen on (default 127.0.0.1)
  --app-port <port>        Your app's port: short for
                           --request-url http://localhost:<port>/slack/events
  --request-url <url>      Your app's request URL (default http://localhost:3000/slack/events)
  --signing-secret <secret>
                           The signing secret your app verifies (default block-kit-dev-secret)
  --bot-token <token>      The only bot token the Web API accepts (default: any xoxb- token)
  --app-name <name>        Your app's name in the UI (default "Your app")
  --config <file>          A JSON file with any of: port, host, appPort, requestUrl,
                           signingSecret, botToken, appName
  -h, --help               Show this help

Environment: BLOCK_KIT_REQUEST_URL (or SLACK_REQUEST_URL), SLACK_SIGNING_SECRET and
SLACK_BOT_TOKEN. A flag wins over the environment, which wins over the config file.
`;

/** What `--config` may set: the flags, in camelCase. */
export interface ConfigFile {
  port?: number;
  host?: string;
  appPort?: number;
  requestUrl?: string;
  signingSecret?: string;
  botToken?: string;
  appName?: string;
}

export interface DevOptions {
  port: number;
  host: string;
  requestUrl: string;
  signingSecret: string;
  /** Where the signing secret came from, for the startup message. */
  signingSecretFrom: "default" | "flag" | "environment" | "config";
  botToken?: string;
  appName: string;
}

export const DEFAULTS = {
  port: 4000,
  host: "127.0.0.1",
  appPort: 3000,
  signingSecret: "block-kit-dev-secret",
  appName: "Your app",
};

/** Bolt's default request path, which `--app-port` points at. */
export const BOLT_PATH = "/slack/events";

/**
 * The URL the emulator is reached at when it listens on `host`, for the page's address and the
 * app's `response_url`s. Loopback and wildcard addresses become `localhost`, which reaches
 * 127.0.0.1 and ::1 alike; any other IPv6 address is bracketed, as a URL needs it.
 */
export function publicUrl(host: string, port: number): string {
  const name = ["127.0.0.1", "::1", "0.0.0.0", "::"].includes(host)
    ? "localhost"
    : host.includes(":")
      ? `[${host}]`
      : host;
  return `http://${name}:${port}`;
}

export type ParsedCommand =
  | { kind: "help"; exitCode: number }
  | { kind: "dev"; options: DevOptions };

/** A user mistake in the options, reported as one line without a stack trace. */
export class OptionsError extends Error {
  override name = "OptionsError";
}

function portNumber(value: unknown, name: string, allowZero: boolean): number {
  const port = typeof value === "number" ? value : Number(value);
  const min = allowZero ? 0 : 1;
  if (value === "" || !Number.isInteger(port) || port < min || port > 65535) {
    throw new OptionsError(
      `${name} must be a port number from ${min} to 65535, not ${String(value)}`,
    );
  }
  return port;
}

function requestUrlFrom(value: string, name: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new OptionsError(
      `${name} must be a URL such as http://localhost:3000${BOLT_PATH}, not ${value}`,
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new OptionsError(`${name} must be an http:// or https:// URL, not ${value}`);
  }
  return url.href;
}

const appUrl = (port: number) => `http://localhost:${port}${BOLT_PATH}`;

/**
 * Turns the command line, the environment and the config file into the emulator's options. For
 * each option a flag wins, then the environment, then the config file, then the default.
 */
export async function parseOptions(
  argv: string[],
  env: Record<string, string | undefined>,
  readConfig: (path: string) => Promise<string>,
): Promise<ParsedCommand> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        port: { type: "string" },
        host: { type: "string" },
        "app-port": { type: "string" },
        "request-url": { type: "string" },
        "signing-secret": { type: "string" },
        "bot-token": { type: "string" },
        "app-name": { type: "string" },
        config: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    throw new OptionsError(error instanceof Error ? error.message : String(error));
  }
  const { values: flags, positionals } = parsed;
  if (flags.help) return { kind: "help", exitCode: 0 };
  if (positionals[0] !== "dev" || positionals.length > 1) return { kind: "help", exitCode: 1 };

  let file: ConfigFile = {};
  if (flags.config !== undefined) {
    let text: string;
    try {
      text = await readConfig(flags.config);
    } catch {
      throw new OptionsError(`couldn't read the config file ${flags.config}`);
    }
    try {
      file = JSON.parse(text) as ConfigFile;
    } catch {
      throw new OptionsError(`${flags.config} isn't valid JSON`);
    }
    if (typeof file !== "object" || file === null || Array.isArray(file)) {
      throw new OptionsError(`${flags.config} must hold a JSON object`);
    }
  }

  // `--app-port` and `--request-url` say the same thing, so one source may set only one of them.
  if (flags["app-port"] !== undefined && flags["request-url"] !== undefined) {
    throw new OptionsError("pass --app-port or --request-url, not both");
  }
  if (file.appPort !== undefined && file.requestUrl !== undefined) {
    throw new OptionsError(`${flags.config} sets appPort and requestUrl: keep one`);
  }
  const envUrl = env.BLOCK_KIT_REQUEST_URL || env.SLACK_REQUEST_URL;
  let requestUrl: string;
  if (flags["app-port"] !== undefined) {
    requestUrl = appUrl(portNumber(flags["app-port"], "--app-port", false));
  } else if (flags["request-url"] !== undefined) {
    requestUrl = requestUrlFrom(flags["request-url"], "--request-url");
  } else if (envUrl) {
    requestUrl = requestUrlFrom(
      envUrl,
      env.BLOCK_KIT_REQUEST_URL ? "BLOCK_KIT_REQUEST_URL" : "SLACK_REQUEST_URL",
    );
  } else if (file.appPort !== undefined) {
    requestUrl = appUrl(portNumber(file.appPort, "appPort in the config file", false));
  } else if (file.requestUrl !== undefined) {
    requestUrl = requestUrlFrom(String(file.requestUrl), "requestUrl in the config file");
  } else {
    requestUrl = appUrl(DEFAULTS.appPort);
  }

  const port = portNumber(flags.port ?? file.port ?? DEFAULTS.port, "--port", true);

  const [signingSecret, signingSecretFrom] =
    flags["signing-secret"] !== undefined
      ? [flags["signing-secret"], "flag" as const]
      : env.SLACK_SIGNING_SECRET
        ? [env.SLACK_SIGNING_SECRET, "environment" as const]
        : file.signingSecret !== undefined
          ? [file.signingSecret, "config" as const]
          : [DEFAULTS.signingSecret, "default" as const];
  if (signingSecret === "") throw new OptionsError("--signing-secret can't be empty");

  return {
    kind: "dev",
    options: {
      port,
      host: flags.host ?? file.host ?? DEFAULTS.host,
      requestUrl,
      signingSecret,
      signingSecretFrom,
      botToken: flags["bot-token"] ?? (env.SLACK_BOT_TOKEN || undefined) ?? file.botToken,
      appName: flags["app-name"] ?? file.appName ?? DEFAULTS.appName,
    },
  };
}
