import { asObject } from "../payloadValues";
import { HomeTab, type HomeTabView } from "./HomeTab";
import { Modal, type ModalView } from "./Modal";
import { ViewIconContext } from "./viewIcon";

export type AnyView = ModalView | HomeTabView;

export interface ViewProps {
  view: AnyView;
  /**
   * App icon shown before the modal title, and by an `auth_provider` block without an `icon_url`.
   * The Home tab shows it only in that block.
   */
  icon?: string;
}

/** Dispatches a Slack `view` payload (as from `views.open`/`views.publish`) to `<Modal>` or `<HomeTab>`. */
export function View({ view, icon }: ViewProps) {
  if (asObject(view) === undefined) return null;
  if (view.type === "home") {
    return (
      <ViewIconContext.Provider value={icon}>
        <HomeTab view={view} />
      </ViewIconContext.Provider>
    );
  }
  return <Modal view={view} icon={icon} />;
}
