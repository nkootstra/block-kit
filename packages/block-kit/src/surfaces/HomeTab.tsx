import { Blocks } from "../Blocks";
import { SurfaceScope, useLiveView } from "../context";
import type { ViewLike } from "../payloads";
import { asObject, inert } from "../payloadValues";

export interface HomeTabView extends ViewLike {
  type: "home";
}

export interface HomeTabProps {
  view: HomeTabView;
}

const EMPTY_HOME: HomeTabView = { type: "home", blocks: [] };

/** A Slack Home tab: just its blocks, laid out full width like Slack's App Home. */
export function HomeTab({ view: viewGiven }: HomeTabProps) {
  // A host may pass a view straight from a payload: one that isn't an object shows an empty tab.
  const viewProp = asObject<HomeTabView>(viewGiven) ?? EMPTY_HOME;
  // `views.publish` (or `views.update`) from an action swaps the content, as it would in Slack.
  const { view: liveView } = useLiveView(viewProp);
  const view = inert(liveView);

  return (
    <div className="sbk-root sbk-home" data-surface="home">
      <div className="sbk-home__menu">
        <span className="sbk-home__tab">
          <HomeIcon /> Home
        </span>
      </div>
      <div className="sbk-home__content">
        <div className="sbk-home__blocks">
          <SurfaceScope container={{ type: "view", view }}>
            <Blocks blocks={view.blocks} />
          </SurfaceScope>
        </div>
      </div>
    </div>
  );
}

/** A filled house with a small window, like the glyph on Slack's Home tab. */
function HomeIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden>
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M9.3 1.71a1.25 1.25 0 0 1 1.4 0l7.5 5.04a.75.75 0 0 1-.7 1.3H17v6.55c0 2.1-1.7 3.9-3.8 3.9H6.8C4.7 18.5 3 16.7 3 14.6V8.05h-.5a.75.75 0 0 1-.7-1.3zM11.5 10a.5.5 0 0 0-.5.5v2a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-2a.5.5 0 0 0-.5-.5z"
      />
    </svg>
  );
}
