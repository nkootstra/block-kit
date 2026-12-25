import type { Overflow as OverflowElement, PlainTextOption } from "@slack/types";
import { useId, useRef, useState } from "react";
import { useConfirm } from "../confirm/useConfirm";
import { useBlockKitConfig } from "../context";
import { drawLabel, EMOJI_SIZE } from "../emoji/EmojiText";
import { KebabIcon } from "../icons";
import { safeUrl } from "../safeUrl";
import { asString, optionsIn } from "../payloadValues";
import type { ElementProps } from "../types";
import { useCloseWhenDisabled, useDisabled } from "./disabled";
import { useMenuNavigation } from "./useMenuNavigation";
import { Popover } from "./Popover";

export function Overflow({
  element,
  blockId,
  label = "More options",
}: ElementProps<OverflowElement> & { label?: string }) {
  const { dispatch } = useBlockKitConfig();
  const { ask, dialog, echo } = useConfirm(element.confirm);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const actionId = element.action_id ?? "";
  const idPrefix = useId();
  const disabled = useDisabled();
  useCloseWhenDisabled(() => {
    if (open) close();
  });
  const options = optionsIn(element.options);

  /** Closes the menu and hands the focus it had back to the button. */
  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  async function choose(option: PlainTextOption) {
    // The menu makes way for a confirm dialog, which hands the focus back to the button
    // (extra/actions/menu-and-radio-confirm@menu-asks).
    close();
    if (!(await ask())) return;
    dispatch({
      type: "overflow",
      action_id: actionId,
      block_id: blockId,
      // Slack sends the option's text and value; a link option's url only opens the page.
      selected_option: {
        text: option.text,
        ...(option.value !== undefined ? { value: option.value } : {}),
      },
      ...echo,
    });
    const url = safeUrl(option.url);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }

  const nav = useMenuNavigation({
    open,
    count: options.length,
    onChoose: (i) => {
      const option = options[i];
      if (option) choose(option);
    },
    onClose: close,
    onOpen: () => setOpen(true),
    listRef,
  });

  return (
    <div className="sbk-overflow" ref={rootRef} onKeyDown={nav.onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className="sbk-overflow__button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        {...disabled}
      >
        <KebabIcon />
      </button>
      {open && (
        <Popover
          anchorRef={rootRef}
          onDismiss={() => setOpen(false)}
          // Slack moves focus into the menu as it opens, so the arrow keys and Escape work there.
          onPlaced={() => listRef.current?.focus()}
        >
          <div
            className="sbk-overflow__menu"
            role="menu"
            ref={listRef}
            tabIndex={-1}
            aria-activedescendant={nav.active >= 0 ? `${idPrefix}-${nav.active}` : undefined}
          >
            {options.map((option, i) => (
              <div
                key={asString(option.value) ?? i}
                id={`${idPrefix}-${i}`}
                role="menuitem"
                className="sbk-overflow__option"
                onClick={() => choose(option)}
                {...nav.itemProps(i)}
              >
                <span className="sbk-overflow__label">
                  <span dir="auto">{drawLabel(option.text, EMOJI_SIZE)}</span>
                </span>
              </div>
            ))}
          </div>
        </Popover>
      )}
      {dialog}
    </div>
  );
}
