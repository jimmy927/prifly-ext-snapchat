/**
 * What stands between the reader and their chats right now, as a line for a tool's error and for the
 * status line. The plugin never signs in for the reader and never asks for a password.
 */

import type { Readiness } from "./helper";

export type ProblemKey = "helper" | "user-scripts" | "sign-in";
export type Access = "unknown" | "signed-in" | "signed-out";

export type Problem = {
  key: ProblemKey;
  /** One line, also the status line. */
  title: string;
  detail: string;
};

/** The words every tool says when the reader is not signed in. */
export const SIGNED_OUT =
  "Not signed in: sign in to web.snapchat.com in your Chrome (with the prifly Helper loaded), then try again.";

const HELPER: Problem = {
  key: "helper",
  title: "Set up the prifly Helper",
  detail:
    "Snapchat is read in your own browser through the prifly Helper: install it in Chrome or Edge and pair it in Settings → Browser Helper.",
};

const SCRIPTS: Problem = {
  key: "user-scripts",
  title: "Switch on user scripts for the prifly Helper",
  detail:
    "In your browser, open the Helper on the extensions page and switch on Allow user scripts.",
};

export const SIGN_IN: Problem = {
  key: "sign-in",
  title: "Sign in to web.snapchat.com in your Chrome",
  detail: SIGNED_OUT,
};

export function problemOf(readiness: Readiness, access: Access): Problem | null {
  if (readiness === "no-user-scripts") return SCRIPTS;
  if (readiness !== "ready") return HELPER;
  return access === "signed-out" ? SIGN_IN : null;
}

/** A line saying why Snapchat cannot be read, for a tool's error. */
export function whyNot(problem: Problem): string {
  return problem.key === "sign-in" ? SIGNED_OUT : `${problem.title}. ${problem.detail}`;
}

/** What a send says when the message may or may not have gone out. */
export const NOT_KNOWN =
  "It is not known whether the message went out. Read the conversation before sending again.";
