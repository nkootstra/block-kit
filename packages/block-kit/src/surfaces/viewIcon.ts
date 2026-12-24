import { createContext } from "react";

/** The app's icon of the view around it, which an `auth_provider` block without one shows. */
export const ViewIconContext = createContext<string | undefined>(undefined);
