import { classModifier } from "../payloadValues";
import type { ConfirmationDialog } from "@slack/types";
import { type KeyboardEvent, type RefObject, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useBlockKitConfig } from "../context";
import { shortcodeText, typedText } from "../emoji/EmojiText";
import { CloseIcon } from "../icons";
import { MrkdwnSpan } from "../Mrkdwn";
import { Text } from "../Text";
import { useOverlayClose } from "../useOverlayClose";

export interface ConfirmDialogProps {
  confirm: ConfirmationDialog;
  onConfirm: () => void;
  onDeny: () => void;
}

/** The text of a `confirm`. `formatting` draws *bold* and the like instead of leaving it as typed. */
export function ConfirmText({
  confirm,
  formatting,
}: {
  confirm: ConfirmationDialog;
  formatting: boolean;
}) {
  return confirm.text?.type === "mrkdwn" ? (
    <MrkdwnSpan
      text={confirm.text.text}
      verbatim={confirm.text.verbatim}
      dir="auto"
      formatting={formatting}
    />
  ) : (
    <Text text={confirm.text} />
  );
}

/** The two buttons that answer a `confirm`. */
export function ConfirmActions({
  confirm,
  denyRef,
  onConfirm,
  onDeny,
}: ConfirmDialogProps & { denyRef?: RefObject<HTMLButtonElement | null> }) {
  const confirmStyle = classModifier(confirm.style) ?? "primary";
  return (
    <div className="sbk-confirm__actions">
      <button
        ref={denyRef}
        type="button"
        className="sbk-confirm__button sbk-confirm__button--deny"
        data-text={typedText(confirm.deny)}
        onClick={onDeny}
      >
        {shortcodeText(confirm.deny) ?? "Cancel"}
      </button>
      <button
        type="button"
        className={`sbk-confirm__button sbk-confirm__button--${confirmStyle}`}
        data-text={typedText(confirm.confirm)}
        onClick={onConfirm}
      >
        {shortcodeText(confirm.confirm) ?? "Confirm"}
      </button>
    </div>
  );
}

/**
 * Slack's confirmation dialog (`c-dialog`): blocks the triggering action until the user confirms or
 * denies. Escape, the close button and a click on the overlay all deny.
 *
 * Slack marks it `role="dialog"`; this keeps `alertdialog`, the role WAI-ARIA gives a dialog that
 * interrupts to ask for a confirmation, so screen readers announce its text on open. Focus starts
 * on the dialog itself, stays inside while it's open, and goes back to whatever opened it when it
 * closes.
 */
export function ConfirmDialog({ confirm, onConfirm, onDeny }: ConfirmDialogProps) {
  const { theme } = useBlockKitConfig();
  const titleId = useId();
  const textId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  const overlay = useOverlayClose(onDeny);

  // Slack focuses the dialog itself, so the first Tab reaches the close button
  // (extra/actions/more-elements@confirm-focus-tab-1).
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      onDeny();
      return;
    }
    if (event.key !== "Tab") return;
    const buttons = [...(dialogRef.current?.querySelectorAll("button") ?? [])];
    const first = buttons[0];
    const last = buttons.at(-1);
    const atStart =
      document.activeElement === first || document.activeElement === dialogRef.current;
    if (event.shiftKey && atStart) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  const node = (
    <div className="sbk-confirm__overlay" role="presentation" data-theme={theme} {...overlay}>
      {/* A modal dialog handles its own keys: Escape denies and Tab stays inside it. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={dialogRef}
        className="sbk-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={confirm.title ? titleId : undefined}
        aria-label={confirm.title ? undefined : (shortcodeText(confirm.confirm) ?? "Confirm")}
        aria-describedby={textId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="sbk-confirm__header">
          {confirm.title && (
            <h2 id={titleId} className="sbk-confirm__title" data-text={typedText(confirm.title)}>
              {shortcodeText(confirm.title)}
            </h2>
          )}
          <button type="button" className="sbk-confirm__close" aria-label="Close" onClick={onDeny}>
            <CloseIcon width="20" height="20" />
          </button>
        </div>
        <div id={textId} className="sbk-confirm__text">
          {/* Slack leaves *bold* and the like as typed here (extra/actions/button-confirm@confirm). */}
          <ConfirmText confirm={confirm} formatting={false} />
        </div>
        <ConfirmActions confirm={confirm} onConfirm={onConfirm} onDeny={onDeny} />
      </div>
    </div>
  );
  // Portal to <body> so the dialog stacks above the message surface; falls back to inline
  // rendering when `document` isn't available (e.g. non-DOM test renderers).
  return typeof document !== "undefined" ? createPortal(node, document.body) : node;
}
