import { createContext } from "react";

/** Whether the blocks are those of an attachment, where Slack cuts the long text of a section. */
export const AttachmentContext = createContext(false);
