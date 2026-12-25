# Contributing

Thanks for helping out. `@nkootstra/block-kit` renders Slack Block Kit JSON in React the way Slack
does, so most changes come down to one question: does it match what Slack shows?

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Bugs**: open an issue with the Block Kit JSON, what Slack shows and what the package shows.
- **Features**: open an issue first, so we can agree on the API before you write it.
- **Security issues**: don't open an issue; follow [`SECURITY.md`](SECURITY.md).

Small fixes (typos, docs, an obvious bug) can go straight to a pull request.

## Set up and check

You need [Bun](https://bun.sh) 1.4.2 or later.

```sh
bun install
bun run check
```

`bun run check` runs what CI runs: formatting (`bun run format` fixes it), lint, the
repository rules (versions, README copies, links, placeholders), the reference check and every
workspace's build, type-check and tests, and the examples' token check. `bun install` points git at `.githooks`, so a commit
message that isn't `type(scope): subject`, or that carries AI attribution, is refused when you make
it. Each failure says what to change. Pull requests that touch rendering also run the visual
comparison against Slack; [`tools/visual/README.md`](tools/visual/README.md) explains how to run it
locally.

## What the checks can't decide

- **Slack is the reference, not our opinion of it.** For a change to how something looks, add or
  edit a fixture payload in `fixtures/` that shows it, and say in the pull request's "Slack
  reference" section which fixtures show the change and how the comparison moved. The files that
  record what Slack renders, sends and does (`*.reference.html.br`, `*.lock.json`, the visual
  and text baselines, `*.baseline.json`, `*.actions.json`, `*.behaviour.json`) are captured in Block Kit Builder by a
  maintainer: never edit them, least of all to make a check pass. To have a maintainer record how
  Slack behaves when a control is driven, add a
  [behavior probe](tools/visual/README.md#behaviour-probes) next to the fixture.
- **Nothing private.** No real names, avatars, workspace or channel names, or message contents, in
  files, commits or pull requests. Use placeholders ("Ada Lovelace", `U0123456789`,
  `name@example.com`), and check what a Block Kit Builder capture shows before you push: it fills
  selects with your workspace's members and channels. If private data reaches GitHub, tell a
  maintainer; it has to leave the history too.
- **Docs change with the code.** A change a user of the package can see updates `apps/docs`, the
  READMEs that cover it and the agent skill (`apps/docs/skills/block-kit/SKILL.md`) in the same
  pull request.
- **A pull request's title is its changelog line.** Release notes are built from titles, so write
  it for the people using the package.
- **American English** in docs, comments and messages: color, gray, behavior.
- **Images are ours.** To add a sample image, follow
  [`fixtures/assets/samples/CREDITS.md`](fixtures/assets/samples/CREDITS.md); a maintainer uploads it.

Sign your commits with an SSH or GPG key added to your GitHub account as a signing key: `main`
rejects unverified commits. Fill in the pull request template and keep its sections.

## Releases

A maintainer cuts releases from the Release workflow, which takes the version from the git tag and
publishes to npm; the docs, the landing page and the playground deploy with it. To preview a pull
request's docs, a maintainer comments `/preview` on it.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
