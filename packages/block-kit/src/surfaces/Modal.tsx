import { useMemo, useRef, useState } from "react";
import { Blocks } from "../Blocks";
import { CloseIcon } from "../icons";
import {
  type StateValues,
  type SubmitResult,
  SurfaceBinding,
  SurfaceState,
  useBlockKit,
  useCurrentState,
  useLiveView,
} from "../context";
import { OpenLayersContext } from "../openLayers";
import { buildViewClosedPayload, buildViewSubmissionPayload, type ViewLike } from "../payloads";
import type { PlainTextElement } from "@slack/types";
import { asObject, asString, inert } from "../payloadValues";
import { drawLabel, EMOJI_SIZE } from "../emoji/EmojiText";
import { imageUrl } from "../safeUrl";
import { ErrorRoundContext } from "../blocks/useOpenForErrors";
import { VALIDATION_MESSAGES, validateView } from "../validation";
import { useModalDialog } from "./useModalDialog";
import { ViewIconContext } from "./viewIcon";

/** A plain_text object's text, when it is one with a string text. */
function textOf(value: unknown): string | undefined {
  return asString(asObject(value)?.text);
}

export interface ModalView extends ViewLike {
  type: "modal";
}

export interface ModalProps {
  view: ModalView;
  /** App icon shown before the title, as in Slack's own modal chrome. */
  icon?: string;
}

const EMPTY_MODAL: ModalView = { type: "modal", blocks: [] };

/** Errors by `block_id`, and the input state they are about. */
interface ShownErrors {
  errors: Record<string, string>;
  state: StateValues;
}

/**
 * Errors for the number fields that hold text a browser can't read as a number, such as "1-2". Their
 * value is empty, so the view's state can't tell them from fields that were left empty.
 */
function unreadNumbers(body: HTMLElement | null): Record<string, string> {
  const fields = [...(body?.querySelectorAll<HTMLInputElement>('input[type="number"]') ?? [])];
  return Object.fromEntries(
    fields
      .filter((field) => field.validity.badInput)
      .map((field) => [
        field.closest("[data-block-id]")?.getAttribute("data-block-id") ?? "",
        VALIDATION_MESSAGES.number,
      ]),
  );
}

/** A Slack modal: header (icon + title + close), a scrollable body of blocks, and a close/submit footer. */
export function Modal(props: ModalProps) {
  // Around the footer too: Submit checks and sends this modal's own state.
  return (
    <SurfaceState>
      <ModalSurface {...props} />
    </SurfaceState>
  );
}

function ModalSurface({ view: viewGiven, icon }: ModalProps) {
  // A host may pass a view straight from a payload: one that isn't an object shows an empty modal.
  const viewProp = asObject<ModalView>(viewGiven) ?? EMPTY_MODAL;
  const { state, identity, onSubmit, onClose, views, stackedView, respond } = useBlockKit();
  const currentState = useCurrentState();
  // A modal opened through `views`: the X closes the whole stack (Slack's `is_cleared`), the
  // footer's close button goes back one view, and Submit applies the app's `response_action`.
  // Any other modal is standalone: `views.update` can still swap its content.
  const stacked = stackedView?.view.id === viewProp.id && viewProp.id !== undefined;
  const { view: liveView, update } = useLiveView(viewProp, !stacked);
  const view = inert(liveView);
  const [appErrors, setAppErrors] = useState<Record<string, string>>({});
  // An error hides once its field changes.
  const current = (shown: ShownErrors | undefined) =>
    Object.fromEntries(
      Object.entries(shown?.errors ?? {}).filter(([id]) => state[id] === shown?.state[id]),
    );
  // Slack's own pre-submit checks.
  const [checked, setChecked] = useState<ShownErrors>();
  // What the app answered with, and the values it was shown next to.
  const answered = (stacked && stackedView?.errors) || appErrors;
  const [fromApp, setFromApp] = useState<ShownErrors>({ errors: answered, state });
  if (fromApp.errors !== answered) setFromApp({ errors: answered, state });
  const round = useMemo(() => ({ checked, answered }), [checked, answered]);
  // Compared by content: the modal re-renders on every input change, and a new errors object would
  // re-render every block in it.
  const errorsJson = JSON.stringify({ ...current(fromApp), ...current(checked) });
  const errors = useMemo<Record<string, string>>(() => JSON.parse(errorsJson), [errorsJson]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [openLayers] = useState(() => new Set<() => void>());
  const body = useMemo(
    () => (
      <OpenLayersContext.Provider value={openLayers}>
        <ViewIconContext.Provider value={icon}>
          <Blocks blocks={view.blocks} />
        </ViewIconContext.Provider>
      </OpenLayersContext.Provider>
    ),
    [view.blocks, openLayers, icon],
  );

  // Stacked modals are an app's own views, so they report `view_closed` only when it asked to
  // (`notify_on_close`), as Slack does. A standalone modal always reports it: its host needs to
  // know to hide it.
  const notify = !stacked || view.notify_on_close === true;
  const dismiss = () => {
    const isCleared = stacked && view.previous_view_id != null;
    if (notify)
      onClose?.(buildViewClosedPayload({ view, state: currentState(), identity, isCleared }));
    if (stacked) views.clear();
  };
  const back = () => {
    if (notify) onClose?.(buildViewClosedPayload({ view, state: currentState(), identity }));
    if (stacked && view.id) respond?.(view.id, undefined);
  };
  // Slack sends nothing for another press while the app still has to answer the first
  // (contexts/plain_text_input/modal-input@submit-twice). The view that waits, as another one the
  // modal shows meanwhile is a submission of its own. `liveView`, since `inert` may return a copy.
  const submitting = useRef<ModalView>(undefined);
  const submit = async () => {
    if (submitting.current === liveView) return;
    const state = currentState();
    const invalid = { ...validateView(view.blocks, state), ...unreadNumbers(bodyRef.current) };
    setChecked({ errors: invalid, state });
    if (Object.keys(invalid).length > 0) return;

    setAppErrors({});
    let result: SubmitResult;
    submitting.current = liveView;
    try {
      result = await onSubmit?.(buildViewSubmissionPayload({ view, state, identity }), { views });
    } catch (error) {
      // The app couldn't be reached or failed: like Slack, leave the modal open to retry. Logged, as
      // nothing on the page says so.
      console.error("block-kit: onSubmit failed, so the modal stays open.", error);
      return;
    } finally {
      if (submitting.current === liveView) submitting.current = undefined;
    }
    if (stacked && view.id) {
      respond?.(view.id, result);
      return;
    }
    if (!result) return;
    // A copy, so the same object returned again counts as a new answer.
    if (result.response_action === "errors") setAppErrors({ ...result.errors });
    else if (result.response_action === "update") update(result.view);
    else if (result.response_action === "push") views.push(result.view);
    else if (result.response_action === "clear") views.clear();
  };

  const title = textOf(view.title);
  const { ref, titleId, dialogProps } = useModalDialog(stacked, title, dismiss, openLayers);

  return (
    <div ref={ref} className="sbk-root sbk-modal" data-surface="modal" {...dialogProps}>
      <div className="sbk-modal__header">
        <div className="sbk-modal__title-row">
          {icon && <img className="sbk-modal__icon" src={imageUrl(icon)} alt="" />}
          <h2 id={titleId} className="sbk-modal__title">
            <span dir="auto">{drawLabel(asObject<PlainTextElement>(view.title), EMOJI_SIZE)}</span>
          </h2>
        </div>
        <button type="button" className="sbk-modal__close" aria-label="Close" onClick={dismiss}>
          <CloseIcon width="20" height="20" />
        </button>
      </div>
      <div className="sbk-modal__body" ref={bodyRef}>
        <SurfaceBinding container={{ type: "view", view }} errors={errors}>
          <ErrorRoundContext.Provider value={round}>{body}</ErrorRoundContext.Provider>
        </SurfaceBinding>
      </div>
      <div className="sbk-modal__footer">
        {/* Slack always offers a way out: "Close" without the text of a `close` (extra/modal/no-buttons). */}
        <button
          type="button"
          className="sbk-modal__button sbk-modal__button--secondary"
          onClick={back}
        >
          <span dir="auto">
            {textOf(view.close)
              ? drawLabel(asObject<PlainTextElement>(view.close), EMOJI_SIZE)
              : "Close"}
          </span>
        </button>
        {view.submit && (
          <button
            type="button"
            className="sbk-modal__button sbk-modal__button--primary"
            onClick={submit}
          >
            <span dir="auto">{drawLabel(asObject<PlainTextElement>(view.submit), EMOJI_SIZE)}</span>
          </button>
        )}
      </div>
    </div>
  );
}
