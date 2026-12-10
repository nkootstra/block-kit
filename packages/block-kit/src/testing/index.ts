// The `@nkootstra/block-kit/testing` entry: renders blocks or a view into the test's DOM (jsdom or
// happy-dom), drives its elements the way a user does, and records the payloads Slack would send.
// It imports the components from `@nkootstra/block-kit` itself, never from src/, so the main
// entry's bundle stays as it is and a test renders the same components the app does.
export { type BoltAppLike, boltTransport, sendToBolt } from "./bolt";
export type { Target } from "./locate";
export {
  type BlockKitTester,
  cleanup,
  type InteractionPayload,
  type InteractOptions,
  type RenderBlocksOptions,
  type RenderOptions,
  renderBlocks,
  renderView,
  SubmitBlockedError,
  type SelectOptions,
  type TypeOptions,
  type ViewClosedPayload,
  type ViewSubmissionPayload,
} from "./render";
