import type { Button } from "@slack/types";
import { useContext, useId, useRef, useState } from "react";
import { useBlockKitConfig } from "../context";
import { Overflow } from "../elements/Overflow";
import { PlugIcon } from "../icons";
import { asObject, asString } from "../payloadValues";
import { imageUrl, safeUrl } from "../safeUrl";
import { ViewIconContext } from "../surfaces/viewIcon";
import { Text, type TextObject } from "../Text";
import { Tooltip } from "../Tooltip";
import type { BlockProps, Json } from "../types";
import { useOverflows } from "../useOverflows";
import { authProviderElement } from "./authProviderElement";

/**
 * Whether the user's account with a provider is connected to the app, with a button to connect or
 * disconnect it (extra/home/auth-provider). `connected_identity` and `connected_context` aren't
 * drawn: Slack documents them, and the recording has both, but doesn't show them.
 */
export function AuthProvider({ block, blockId }: BlockProps) {
  const json = block as Json;
  const { dispatch } = useBlockKitConfig();
  const viewIcon = useContext(ViewIconContext);
  const id = useId();
  const name = asString(asObject(json.name)?.text) ?? "";
  const describes = asObject<Json>(json.description);
  const description = asString(describes?.text) ? describes : undefined;
  const isConnected = json.is_connected === true;
  const icon = imageUrl(asString(json.icon_url)) ?? imageUrl(viewIcon);
  const [failedIcon, setFailedIcon] = useState<string>();

  const element = authProviderElement(json);
  const press = (button: Button) => {
    // Slack documents the action's ID and value, not the page it opens.
    const { type, action_id = "", text, value } = button;
    dispatch({ type, action_id, block_id: blockId, text, ...(value !== undefined && { value }) });
    const page = safeUrl(button.url);
    if (page) window.open(page, "_blank", "noopener,noreferrer");
  };

  return (
    <div
      id={id}
      className="sbk-auth-provider"
      role="group"
      aria-label={`${name} connection`}
      {...(isConnected
        ? { "aria-labelledby": `${id} ${id}-status` }
        : description && { "aria-describedby": `${id}-description` })}
    >
      <div className="sbk-auth-provider__icon">
        {icon && icon !== failedIcon && (
          <img src={icon} alt="" onError={() => setFailedIcon(icon)} />
        )}
      </div>
      <div className="sbk-auth-provider__text">
        <div className="sbk-auth-provider__title">
          <CutOffText className="sbk-auth-provider__name" text={json.name as TextObject} />
          {isConnected && <ConnectedIcon />}
        </div>
        {isConnected ? (
          <span id={`${id}-status`} className="sbk-auth-provider__status">
            Connected
          </span>
        ) : (
          description && (
            <CutOffText
              id={`${id}-description`}
              className="sbk-auth-provider__description"
              text={description as unknown as TextObject}
            />
          )
        )}
      </div>
      {element.type === "overflow" ? (
        <Overflow element={element} blockId={blockId} label={`More options for ${name}`} />
      ) : isConnected ? (
        <button
          type="button"
          className="sbk-button"
          aria-label={`Disconnect ${name}`}
          onClick={() => press(element)}
        >
          <span className="sbk-auth-provider__disconnect">
            <PlugIcon width={15} height={15} />
            Disconnect
          </span>
        </button>
      ) : (
        <button
          type="button"
          className="sbk-button sbk-button--primary"
          onClick={() => press(element)}
        >
          Connect
        </button>
      )}
    </div>
  );
}

/** A text cut off where it doesn't fit, which then shows whole in a tooltip, as in Slack. */
function CutOffText({ id, className, text }: { id?: string; className: string; text: TextObject }) {
  const ref = useRef<HTMLSpanElement>(null);
  const isCutOff = useOverflows(ref, text);
  return (
    <Tooltip label={isCutOff ? <Text text={text} /> : undefined}>
      <span ref={ref} id={id} className={className}>
        <Text text={text} />
      </span>
    </Tooltip>
  );
}

/**
 * A check cut out of a disc, after the name. Our own drawing, fitted to Slack's pixels
 * (`tools/visual/src/iconFit`).
 */
export function ConnectedIcon() {
  return (
    <svg
      className="sbk-auth-provider__connected"
      viewBox="0 0 20 20"
      width="16"
      height="16"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="8.99" fill="currentColor" />
      <path
        className="sbk-auth-provider__check"
        d="M6.7 10.38L8.41 12.82L13.17 7.2"
        fill="none"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
