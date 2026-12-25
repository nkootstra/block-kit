import {
  BlockKitProvider,
  type DirectoryEntry,
  type HomeTabView,
  Message,
  type ModalView,
  type Resolvers,
  type SlackMessageLike,
  View,
} from "@nkootstra/block-kit";
import { fixtures } from "./fixtures";
import { parsePayload } from "./payload";

/**
 * Bare render of one fixture, used by the visual comparison against Block Kit Builder:
 * `/?render=message/approval&width=512&icon=<url>`. The message is pinned to 12:00 PM UTC so it
 * matches the time frozen into the reference snapshots. A fixture whose payload is a `view`
 * (`type: "modal"` or `"home"`) renders through `<View>` instead of `<Message>` — the reference's
 * snapshot root is the modal/home chrome itself, not a message row, so it gets the full width
 * with no Builder gutter subtracted. `&theme=dark` renders it in the dark theme, for a reference
 * captured with the Builder in dark mode (`<fixture>@dark`).
 */
/**
 * The `slack_file` references show a file uploaded to the Builder's workspace: the beagle sample
 * (207,759 bytes) or, for a landscape one, the dinner table (305,371 bytes as Slack keeps it), both
 * in fixtures/assets/samples/. A reference's file URLs are redacted to these placeholders on import
 * (tools/visual/src/redact.ts, SLACK_FILE_SAMPLES), the fixtures name them, and the comparison
 * serves the sample to both sides, so they draw the same pixels. The render resolves them as an app
 * would resolve a real file through `resolvers.slackFile`.
 */
const SLACK_FILE_SIZES: Record<string, number> = {
  "https://files.slack.com/files-pri/T0000001-F0000001/file": 207_759,
  "https://files.slack.com/files-pri/T0000001-F0000002/file": 305_371,
};
/**
 * Block Kit Builder captions an image block's `image_url` with the size of the image it downloaded,
 * so the render gives the sizes of the sample images (fixtures/assets/samples/; a sample's name
 * carries its content hash, so its size never changes).
 */
const SAMPLE_BASE = "https://cdn.block-kit.dev/samples/";
const SAMPLE_BYTES: Record<string, number> = {
  "app-icon.81155d10.png": 641,
  "beagle.e3711bc4.jpg": 207_759,
  "bot-avatar.3d9f1d46.png": 598,
  "cat.da842b96.jpg": 40_951,
  "dinner-table.b8f41094.jpg": 305_583,
  "kitten-tree.6f72129c.jpg": 208_116,
  "kitten.4f40f3e3.jpg": 2282,
  "laptop-icon.4575d6fc.png": 1890,
  "mountain-lake.d12ac6fc.jpg": 42_701,
  "palm-tree.3fcaecef.jpg": 102_321,
  "plants.5b36fa8b.jpg": 221_056,
  "play-icon.24cf386c.png": 758,
  "portrait-2.bbcd2277.jpg": 2194,
  "portrait.ab6c68cb.jpg": 1886,
  "tacos.271c2dbf.jpg": 71_861,
  "video-thumbnail.d894bef5.jpg": 24_581,
  "warning-icon.491cc33b.png": 882,
};
const BUILDER_SAMPLE_FILES: Resolvers = {
  slackFile: (file) =>
    file.url && file.url in SLACK_FILE_SIZES
      ? { url: file.url, size: SLACK_FILE_SIZES[file.url] }
      : undefined,
  imageSize: (url) =>
    url.startsWith(SAMPLE_BASE) ? SAMPLE_BYTES[url.slice(SAMPLE_BASE.length)] : undefined,
};

/**
 * Block Kit Builder fills users, conversations and channels selects with the signed-in workspace's
 * members and channels. The references are redacted to placeholders ("User One", "channel-one",
 * grey avatars), so the render lists the same placeholders, in the same order, through
 * `resolvers.directory`.
 */
const GREY_AVATAR =
  "data:image/gif;base64,R0lGODlhAQABAIAAAMLCwgAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==";
// Redaction numbers members by Slack ID, the signed-in one first, so the numbers don't follow the
// Builder's list order (you, a member, Slackbot, the agent).
const BUILDER_USERS: DirectoryEntry[] = [
  {
    type: "user",
    id: "USER_ONE",
    name: "User One",
    self: true,
    presence: "snoozed",
    avatarUrl: GREY_AVATAR,
  },
  {
    type: "user",
    id: "USER_FOUR",
    name: "User Four",
    realName: "User Four",
    presence: "active",
    avatarUrl: GREY_AVATAR,
  },
  {
    type: "user",
    id: "USER_THREE",
    name: "User Three",
    realName: "User Three",
    presence: "slackbot",
    avatarUrl: GREY_AVATAR,
  },
  {
    type: "user",
    id: "USER_TWO",
    name: "User Two",
    badge: "AGENT",
    bot: true,
    presence: "active",
    avatarUrl: GREY_AVATAR,
  },
];
const CHANNEL_NAMES = ["one", "two", "three", "four", "five", "six", "seven"];
const channel = (n: number, isPrivate: boolean): DirectoryEntry => ({
  type: "channel",
  id: `CHANNEL_${CHANNEL_NAMES[n - 1]!.toUpperCase()}`,
  name: `channel-${CHANNEL_NAMES[n - 1]}`,
  private: isPrivate,
});

/**
 * The members a reference's open list shows, as `directoryOrder` (tools/visual) wrote them:
 * `User Two:badge=AGENT:presence=active`, flags after the name for the signed-in member (`you`),
 * a badge, a full name after the presence icon (`real`) and the presence icon. Every avatar is the
 * gray placeholder, Slackbot's too: redaction swaps each one the reference shows for it.
 */
function listedUser(entry: string): DirectoryEntry {
  const [name = "", ...flags] = entry.split(":");
  const flag = (key: string) => flags.find((f) => f.startsWith(`${key}=`))?.slice(key.length + 1);
  const presence =
    { dnd: "snoozed", away_dnd: "away_snoozed" }[flag("presence") ?? ""] ?? flag("presence");
  const badge = flag("badge");
  return {
    type: "user",
    id: name.toUpperCase().replace(/ /g, "_"),
    name,
    ...(flags.includes("real") ? { realName: name } : {}),
    ...(flags.includes("you") ? { self: true } : {}),
    ...(badge ? { badge, bot: true } : {}),
    ...(presence === "active" ||
    presence === "away" ||
    presence === "snoozed" ||
    presence === "away_snoozed" ||
    presence === "slackbot"
      ? { presence }
      : {}),
    avatarUrl: GREY_AVATAR,
  };
}

/** The channels a reference's open list shows, `channel-one:private` for a private one. */
function listedChannel(entry: string): DirectoryEntry {
  const [name = "", ...flags] = entry.split(":");
  return {
    type: "channel",
    id: name.toUpperCase().replace(/-/g, "_"),
    name,
    private: flags.includes("private"),
  };
}

const builderDirectory = (
  source: string,
  listedUsers: DirectoryEntry[],
  listedChannels: DirectoryEntry[],
): DirectoryEntry[] => {
  const users = listedUsers.length > 0 ? listedUsers : BUILDER_USERS;
  const defaults = [1, 2, 3, 4, 5, 6, 7].map((n) =>
    channel(n, source === "conversations" && n <= 4),
  );
  // The channels the list shows, with the Builder workspace's seven behind them, and any the list
  // shows beyond the seven (a workspace with more channels).
  const channels = [
    ...listedChannels,
    ...defaults.filter((d) => !listedChannels.some((l) => l.name === d.name)),
  ];
  return source === "users"
    ? users
    : source === "channels"
      ? channels.slice(0, Math.max(3, listedChannels.length))
      : [...users, ...channels];
};

/**
 * The Builder lists members and channels by the workspace's recent activity, and redaction numbers
 * them as they appear, so the order and which channels are private differ between capture
 * sessions. `&directory=User One,channel-one:private,…` (what a reference's open list shows, read
 * by the comparison) lists the placeholders in that order, with those channels private; names it
 * leaves out follow, as above. `icon` is the Builder's default app icon (the message's, `&icon=`).
 */
function builderResolvers(
  listed: string[],
  icon: string | undefined,
  slackbot: boolean,
  lookingUp: boolean,
): Resolvers {
  const order = listed.map((entry) => entry.split(":")[0]!);
  // A list that shows members shows the ones its rows describe; one that shows none keeps the
  // Builder workspace's four.
  const listedUsers = listed.filter((entry) => entry.startsWith("User ")).map(listedUser);
  const listedChannels = listed.filter((entry) => entry.startsWith("channel-")).map(listedChannel);
  const rank = (entry: DirectoryEntry) => {
    const at = order.indexOf(entry.name);
    return at === -1 ? order.length : at;
  };
  // A list that shows channels shows every one the select offers (the Builder workspace has seven),
  // so a channel it leaves out is one its filter hides: public where it lists private ones only.
  const listsChannels = order.some((name) => name.startsWith("channel-"));
  const shown = (entry: DirectoryEntry): DirectoryEntry =>
    entry.type === "channel" && listsChannels
      ? {
          ...entry,
          private: listed.some(
            (l) => l.split(":").slice(1).includes("private") && l.split(":")[0] === entry.name,
          ),
        }
      : entry;
  return {
    ...BUILDER_SAMPLE_FILES,
    // The Builder's workspace has none of the fixtures' made-up members: once its lookup settles, a
    // contact card for one shows "This content could not be displayed.", as a renderer does when its
    // user resolver doesn't know the id. Every workspace has Slackbot, whose name can still be loading
    // in a reference (`&slackbot` says that it shows it). One taken before the lookup settled draws
    // people as loading (`&looking-up`), as a renderer without a user resolver does.
    ...(lookingUp
      ? {}
      : {
          user: (id: string) => (slackbot && id === "USLACKBOT" ? "Slackbot" : undefined),
        }),
    // Nor does it know their apps, so a work object shows its default app icon.
    app: () => (icon ? { iconUrl: icon } : undefined),
    directory: (source) =>
      listed.length === 0
        ? builderDirectory(source, [], [])
        : builderDirectory(source, listedUsers, listedChannels)
            .map(shown)
            .toSorted((a, b) => rank(a) - rank(b)),
  };
}

/**
 * A reference's workspace name is redacted to "Workspace" (a contact card's meta line), so the
 * render names the workspace the same. The user is the default of every payload: naming them leaves
 * out what is for someone else, as Slack does (extra/actions/labelled).
 */
const BUILDER_IDENTITY = {
  teamName: "Workspace",
  user: { id: "U00000000", username: "user", name: "user", team_id: "T00000000" },
};

export function RenderOnly({ params }: { params: URLSearchParams }) {
  const name = params.get("render") ?? "";
  // Left unset for light, so the existing references render exactly as before.
  const theme = params.get("theme") === "dark" ? ("dark" as const) : undefined;
  const fixture = fixtures.find((f) => f.name === name);
  // `?hold`: actions never finish, as in the Builder while a `holdActions` probe holds its
  // blocks.actionsPreview request, so the spinner a pending action shows stays up.
  const onAction = params.has("hold") ? () => new Promise<never>(() => {}) : undefined;
  const resolvers = builderResolvers(
    params.get("directory")?.split(",") ?? [],
    params.get("icon") ?? undefined,
    params.has("slackbot"),
    params.has("looking-up"),
  );
  if (!fixture) return <p>Unknown fixture {name}</p>;

  let raw: unknown;
  try {
    raw = JSON.parse(fixture.json);
  } catch (err) {
    return <p>{(err as Error).message}</p>;
  }
  const viewType =
    raw && typeof raw === "object" && "type" in raw ? (raw as { type: unknown }).type : undefined;

  if (viewType === "modal" || viewType === "home") {
    const view = { id: "V00000000", ...(raw as object) } as ModalView | HomeTabView;
    const width = Number(params.get("width")) || undefined;
    return (
      <BlockKitProvider
        timeZone="Europe/Amsterdam"
        surface={viewType}
        theme={theme}
        resolvers={resolvers}
        identity={BUILDER_IDENTITY}
        onAction={onAction}
      >
        <div id="sbk-render" style={{ width }}>
          <View view={view} icon={params.get("icon") ?? undefined} />
        </div>
      </BlockKitProvider>
    );
  }

  // The Builder previews an attachment on its own, without the message's blocks.
  const attachments =
    raw && typeof raw === "object" && "attachments" in raw && !("blocks" in raw)
      ? (raw as SlackMessageLike).attachments
      : undefined;
  const result = attachments ? undefined : parsePayload(fixture.json);
  if (result && !result.ok) return <p>{result.error}</p>;
  // Builder keeps 36px free at the right of each message for its block menus, and 12px of an
  // attachment, whose block menus are at its left.
  const width = Number(params.get("width")) - (attachments ? 12 : 36) || undefined;
  return (
    // References were captured in Europe/Amsterdam; their message time was pinned to 12:00 PM.
    <BlockKitProvider
      timeZone="Europe/Amsterdam"
      theme={theme}
      resolvers={resolvers}
      identity={BUILDER_IDENTITY}
      onAction={onAction}
    >
      <div id="sbk-render" style={{ width }}>
        <Message
          blocks={result?.blocks}
          message={
            attachments && {
              username: "Your App",
              icon_url: params.get("icon") ?? undefined,
              attachments,
            }
          }
          app={{ name: "Your App", iconUrl: params.get("icon") ?? undefined }}
          ts={43_200}
          timeZone="UTC"
        />
      </div>
    </BlockKitProvider>
  );
}
