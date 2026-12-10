import { defineConfig } from "blume";
import { filesystem, githubReleases } from "blume/sources";
import { fidelityMarkdown } from "./components/fidelity-markdown";
import { slackChanges } from "./data/slack-changes";
import { renderSlackChangesMarkdown } from "./data/slack-changes-render";

export default defineConfig({
  title: "Block Kit for React",
  description: "Render Slack Block Kit JSON in React, pixel-for-pixel the way Slack does.",
  // The logo's blue, as block-kit.dev uses it: a deeper shade on white so links clear 4.5:1, the
  // logo's own on the dark page.
  theme: { accent: { light: "#3565fd", dark: "#4e78fd" }, radius: "md", mode: "system" },
  // Zoom would hijack clicks on images inside previews (emoji, image blocks).
  markdown: { imageZoom: false },
  // Without an analytics adapter the "Was this page helpful?" answers aren't recorded anywhere.
  feedback: false,
  // Leaves out the `X-Powered-By: Blume` header, which tells nobody reading the docs anything.
  poweredBy: false,
  // Dates each page from its last commit; CI checks out the full history for it.
  lastModified: "git",
  // Each GitHub release becomes a page under /changelog, listed newest first at /changelog with an
  // RSS feed. The notes come from the release's PR titles; set GITHUB_TOKEN to avoid GitHub's
  // anonymous rate limit. patches/blume@2.2.7.patch builds each release page's meta description
  // from those titles without their conventional-commit type, author and PR link. docs/changelog/index.mdx owns the /changelog page so it can link the
  // Upgrading guide; keep its description in step with `changelog.description` below.
  content: {
    sources: [
      filesystem(),
      githubReleases({ prefix: "changelog", owner: "nkootstra", repo: "block-kit" }),
    ],
  },
  changelog: {
    title: "Changelog",
    description:
      "What changed in each release of @nkootstra/block-kit, the React renderer for Slack Block Kit, newest first, each linking the pull requests behind it.",
  },
  // A tab owns the section under its path, so the release pages stay out of the docs sidebar (and
  // out of the last docs page's "next" link) while /changelog, its RSS feed, llms.txt, the sitemap
  // and search still list every release (https://github.com/haydenbleasel/blume/issues/336).
  navigation: {
    tabs: [
      { label: "Docs", path: "/" },
      { label: "Changelog", path: "/changelog" },
      // What Slack itself changed in Block Kit, from data/slack-changes.ts, with its own feed at
      // /slack-changes/rss.xml (scripts/slack-changes-feed.ts).
      { label: "Slack changes", path: "/slack-changes" },
    ],
    // The playground renders pasted JSON without installing anything. Header actions hide on
    // phones, so the home page links it too.
    actions: [{ href: "https://play.block-kit.dev", label: "Playground" }],
  },
  // Publishes skills/*/SKILL.md for agents at /.well-known/agent-skills/. The Markdown components
  // give the Fidelity page's numbers and the /slack-changes list to the pages' Markdown copies,
  // llms-full.txt and the MCP server, rather than their bare component tags.
  agents: {
    skills: "./skills",
    markdownComponents: {
      Fidelity: fidelityMarkdown,
      SlackChanges: () => renderSlackChangesMarkdown(slackChanges),
    },
  },
  // Tells search engines and agents what the site documents: a free, MIT-licensed library.
  seo: {
    // Cited as the publisher of the site and of every page in their JSON-LD.
    organization: {
      name: "Niels Kootstra",
      url: "https://github.com/nkootstra",
      logo: "/icon.svg",
      sameAs: ["https://github.com/nkootstra"],
    },
    software: {
      license: "MIT",
      price: 0,
      sameAs: [
        "https://www.npmjs.com/package/@nkootstra/block-kit",
        "https://github.com/nkootstra/block-kit",
      ],
    },
  },
  github: { owner: "nkootstra", repo: "block-kit", dir: "apps/docs" },
  // Workers doesn't expose the site's URL at build time the way Pages did, so name it for the
  // sitemap, canonical links and Open Graph images.
  deployment: { site: "https://docs.block-kit.dev" },
});
