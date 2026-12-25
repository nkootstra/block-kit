// Preloaded by browserTests.test.ts, which lists the interaction tests without running any. Loading
// Playwright takes most of the time that needs, and only a test that runs uses it.
import { mock } from "bun:test";

void mock.module("playwright", () => ({ chromium: {}, firefox: {}, webkit: {} }));
