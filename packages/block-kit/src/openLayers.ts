import { createContext } from "react";

/**
 * The menus and calendars open in a modal, oldest first, each as the function that closes it. The
 * modal's Escape closes the newest one before the modal itself, wherever the focus is.
 */
export const OpenLayersContext = createContext<Set<() => void> | null>(null);

/** Whether the block around it is hidden, past the ones an attachment shows. */
export const HiddenBlockContext = createContext(false);
