/** The plugin running against the fakes: a fake api, a fake Helper, a fake clock, a folder of its own. */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionModule } from "@prifly/extension-api";
import * as extension from "../index";
import type { Snapchat } from "../snapchat";
import { type FakeApi, fakeApi } from "./fake-api";
import { type FakeClock, fakeClock } from "./fake-clock";
import { type FakeHelper, fakeHelper } from "./fake-helper";

// The module is what prifly imports: it must fit the contract as a whole.
export const module: ExtensionModule = extension;

export type Harness = {
  api: FakeApi;
  helper: FakeHelper;
  clock: FakeClock;
  folder: string;
  snapchat: Snapchat;
  stop: () => void;
  /** Moves time forward by hand, past the pacing gaps. */
  wait: (ms: number) => Promise<void>;
  cleanup: () => Promise<void>;
};

export type Options = {
  status?: Parameters<typeof fakeHelper>[0];
  folder?: string;
  /** No Helper at all on the api, as on a prifly that predates it. */
  noHelper?: boolean;
  /** No `api.confirm` or `api.status`, as on a prifly that predates them. */
  old?: boolean;
  /** A prifly with `api.confirmEdit` (feature "confirm-edit"): the card's text can be edited. */
  editable?: boolean;
};

export async function start(options: Options = {}): Promise<Harness> {
  const folder = options.folder ?? (await mkdtemp(join(tmpdir(), "snapchat-test-")));
  const helper = fakeHelper(options.status);
  const clock = fakeClock();
  const api = fakeApi({
    folder,
    ...(options.noHelper === true ? {} : { helper: helper.helper }),
    ...(options.old === true ? { old: true } : {}),
    ...(options.editable === true ? { editable: true } : {}),
  });
  const stop = await extension.activateWith(api.api, clock.clock);
  const snapchat = extension.running();
  if (snapchat === null) throw new Error("not running");
  return {
    api,
    helper,
    clock,
    folder,
    snapchat,
    stop,
    wait: (ms) => clock.advance(ms, async () => undefined),
    cleanup: async () => {
      stop();
      await rm(folder, { recursive: true, force: true });
    },
  };
}
