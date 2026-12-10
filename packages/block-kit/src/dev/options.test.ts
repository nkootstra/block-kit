// @vitest-environment node
import { describe, expect, it } from "vitest";
import { type DevOptions, parseOptions, publicUrl } from "./options";

const noFile = async (path: string): Promise<string> => {
  throw new Error(`no ${path}`);
};

async function options(
  argv: string[],
  env: Record<string, string> = {},
  files: Record<string, string> = {},
): Promise<DevOptions> {
  const parsed = await parseOptions(["dev", ...argv], env, async (path) => {
    if (path in files) return files[path]!;
    return noFile(path);
  });
  if (parsed.kind !== "dev") throw new Error("expected the dev command");
  return parsed.options;
}

describe("block-kit dev's options", () => {
  it("defaults to Bolt's request URL on port 3000, serving on 4000", async () => {
    expect(await options([])).toEqual({
      port: 4000,
      host: "127.0.0.1",
      requestUrl: "http://localhost:3000/slack/events",
      signingSecret: "block-kit-dev-secret",
      signingSecretFrom: "default",
      botToken: undefined,
      appName: "Your app",
    });
  });

  it("serves on --port, and --port 0 picks a free one", async () => {
    expect((await options(["--port", "5001"])).port).toBe(5001);
    expect((await options(["--port", "0"])).port).toBe(0);
  });

  it("points --app-port at Bolt's path on localhost", async () => {
    expect((await options(["--app-port", "3001"])).requestUrl).toBe(
      "http://localhost:3001/slack/events",
    );
  });

  it("takes --request-url as given", async () => {
    expect((await options(["--request-url", "http://127.0.0.1:8080/api/slack"])).requestUrl).toBe(
      "http://127.0.0.1:8080/api/slack",
    );
  });

  it("refuses --app-port together with --request-url", async () => {
    await expect(
      options(["--app-port", "3001", "--request-url", "http://localhost:3001/x"]),
    ).rejects.toThrow("pass --app-port or --request-url, not both");
  });

  it.each([
    [["--port", "abc"], "--port must be a port number from 0 to 65535, not abc"],
    [["--port", "70000"], "--port must be a port number"],
    [["--port=-1"], "--port must be a port number"],
    [["--port", "-1"], "Option '--port' argument is ambiguous"],
    [["--port", "1.5"], "--port must be a port number"],
    [["--app-port", "0"], "--app-port must be a port number from 1 to 65535, not 0"],
    [["--app-port", ""], "--app-port must be a port number"],
    [["--request-url", "localhost:3000"], "--request-url must be an http:// or https:// URL"],
    [["--request-url", "not a url"], "--request-url must be a URL"],
    [["--signing-secret", ""], "--signing-secret can't be empty"],
    [["--porty", "1"], "Unknown option '--porty'"],
  ])("refuses %j", async (argv, message) => {
    await expect(options(argv)).rejects.toThrow(message);
  });

  it("prefers a flag, then the environment, then the config file, then the default", async () => {
    const files = {
      "dev.json": JSON.stringify({
        port: 4100,
        requestUrl: "http://localhost:3100/slack/events",
        signingSecret: "from-file",
        botToken: "xoxb-file",
        appName: "Filed app",
      }),
    };
    const env = {
      BLOCK_KIT_REQUEST_URL: "http://localhost:3200/slack/events",
      SLACK_SIGNING_SECRET: "from-env",
      SLACK_BOT_TOKEN: "xoxb-env",
    };

    expect(await options(["--config", "dev.json"], {}, files)).toMatchObject({
      port: 4100,
      requestUrl: "http://localhost:3100/slack/events",
      signingSecret: "from-file",
      signingSecretFrom: "config",
      botToken: "xoxb-file",
      appName: "Filed app",
    });
    expect(await options(["--config", "dev.json"], env, files)).toMatchObject({
      port: 4100,
      requestUrl: "http://localhost:3200/slack/events",
      signingSecret: "from-env",
      signingSecretFrom: "environment",
      botToken: "xoxb-env",
    });
    expect(
      await options(
        ["--config", "dev.json", "--app-port", "3300", "--signing-secret", "from-flag"],
        env,
        files,
      ),
    ).toMatchObject({
      requestUrl: "http://localhost:3300/slack/events",
      signingSecret: "from-flag",
      signingSecretFrom: "flag",
    });
  });

  it("reads SLACK_REQUEST_URL when BLOCK_KIT_REQUEST_URL isn't set", async () => {
    const env = { SLACK_REQUEST_URL: "http://localhost:3400/slack/events" };
    expect((await options([], env)).requestUrl).toBe("http://localhost:3400/slack/events");
    expect(
      (await options([], { ...env, BLOCK_KIT_REQUEST_URL: "http://localhost:3500/slack/events" }))
        .requestUrl,
    ).toBe("http://localhost:3500/slack/events");
  });

  it("takes appPort from the config file, but not with requestUrl beside it", async () => {
    const files = {
      "port.json": JSON.stringify({ appPort: 3600 }),
      "both.json": JSON.stringify({ appPort: 3600, requestUrl: "http://localhost:3600/x" }),
    };
    expect((await options(["--config", "port.json"], {}, files)).requestUrl).toBe(
      "http://localhost:3600/slack/events",
    );
    await expect(options(["--config", "both.json"], {}, files)).rejects.toThrow(
      "sets appPort and requestUrl: keep one",
    );
  });

  it("says what's wrong with a config file", async () => {
    await expect(options(["--config", "missing.json"])).rejects.toThrow(
      "couldn't read the config file missing.json",
    );
    await expect(options(["--config", "bad.json"], {}, { "bad.json": "{port: 1" })).rejects.toThrow(
      "bad.json isn't valid JSON",
    );
    await expect(options(["--config", "list.json"], {}, { "list.json": "[]" })).rejects.toThrow(
      "list.json must hold a JSON object",
    );
    await expect(
      options(["--config", "port.json"], {}, { "port.json": '{"port":"x"}' }),
    ).rejects.toThrow("--port must be a port number");
  });

  it("shows the help for --help, and for no or another command", async () => {
    const parse = (argv: string[]) => parseOptions(argv, {}, noFile);
    expect(await parse(["--help"])).toEqual({ kind: "help", exitCode: 0 });
    expect(await parse([])).toEqual({ kind: "help", exitCode: 1 });
    expect(await parse(["serve"])).toEqual({ kind: "help", exitCode: 1 });
  });
});

describe("block-kit dev's own URL", () => {
  it.each([
    ["127.0.0.1", "http://localhost:4000"],
    ["::1", "http://localhost:4000"],
    ["0.0.0.0", "http://localhost:4000"],
    ["::", "http://localhost:4000"],
    ["localhost", "http://localhost:4000"],
    ["192.168.1.20", "http://192.168.1.20:4000"],
    ["fe80::1", "http://[fe80::1]:4000"],
  ])("is a valid URL when listening on %s", (host, url) => {
    expect(publicUrl(host, 4000)).toBe(url);
    expect(new URL(publicUrl(host, 4000)).port).toBe("4000");
  });
});
