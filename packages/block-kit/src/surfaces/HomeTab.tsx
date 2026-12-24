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

/** Our own drawing of a filled house: a roof line past the walls, over a body with a window. */
function HomeIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden>
      <path
        d="M2.25 7.25 9.44 2.4a1 1 0 0 1 1.12 0l7.19 4.85"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M3 6.75 10 2l7 4.75v7.95a3.8 3.8 0 0 1-3.8 3.8H6.8A3.8 3.8 0 0 1 3 14.7zM12 10h1a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1z"
      />
    </svg>
  );
}
