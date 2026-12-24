// The browser's names on the page: its view as a session's side entry, which a reference to a web page opens, in the
// workspace and beside a chat.

import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { PageId } from "./contract.ts";

/** The browser at one page of the session (none: what is there to open). Its name is the workspace's surface of it. */
export const BrowserPane = plugin("eysen.workspace").sidePart<PageId | undefined>("browser");
