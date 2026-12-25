# block-kit

`@nkootstra/block-kit` renders Slack Block Kit JSON in React, pixel-for-pixel the way Slack does.
Bun + Turborepo.

`bun run check` runs every merge gate except the visual comparison against Slack, which CI runs on
pull requests. The commit hook checks the message. Their errors say what to fix. What they can't
check:

- **Slack is the reference.** The files that record what Slack renders, sends and does
  (`fixtures/**/*.reference.html.br`, `*.lock.json`, the visual and text baselines, `*.baseline.json`,
  `*.actions.json`, `*.behaviour.json`) change only through the capture tooling in `tools/visual`,
  run by a maintainer. Never edit them by hand or to make a check pass; add or change fixture
  payloads and probes instead.
- **Nothing private** reaches the repository or GitHub: real names, avatars, workspace and channel
  names, message contents. Rewrite what you're given with placeholders ("Ada Lovelace",
  `U0123456789`, `name@example.com`) before it goes in a file, a commit or a pull request. If some
  did reach GitHub, stop and tell the maintainer; it has to leave the history too.
- **Docs change with the code.** A change a user of the package can see updates `apps/docs`, the
  READMEs that cover it and the agent skill (`apps/docs/skills/block-kit/SKILL.md`) in the same
  pull request.
- **Icons are our own drawings,** in our own construction. Measure their size and place from how Slack
  draws them; never take over a path or a glyph outline, not even rounded.
- **American English** in docs, comments and messages: color, gray, behavior.
- **A PR title is its changelog line**, read by people using the package.
- **Releases and deploys run from GitHub Actions**, by a maintainer. Don't publish, tag or deploy.
