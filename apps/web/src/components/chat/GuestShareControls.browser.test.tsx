import "~/index.css";

import { render } from "../../../test/render";
import { DEFAULT_SERVER_SETTINGS, EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import * as Atom from "effect/reactivity/Atom";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

const mockState = vi.hoisted(() => ({
  environmentId: "env-guest-controls",
  projectId: "project-guest-controls",
  threadId: "thread-guest-controls",
  createGuestShare: vi.fn(async (_input: unknown) => ({
    _tag: "Success" as const,
    value: { url: "https://env.t3.test/guest#share-1.sig" },
  })),
  runtimeMode: "full-access" as "full-access" | "auto-accept-edits",
  autoApprovalEnabled: true,
}));

vi.mock(import("~/state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  useQuietThreadProjection: (() => ({
    projection: {
      thread: {
        id: mockState.threadId,
        projectId: mockState.projectId,
        runtimeMode: mockState.runtimeMode,
        guestShare: null,
      },
    },
  })) as never,
}));

vi.mock(import("~/state/server"), async (importOriginal) => {
  const contracts = await import("@t3tools/contracts");
  return {
    ...(await importOriginal()),
    environmentServerConfigsAtom: Atom.make(
      new Map([
        [
          mockState.environmentId,
          {
            settings: {
              ...contracts.DEFAULT_SERVER_SETTINGS,
              guestSharingEnabled: true,
              guestSharingAutoApprovalEnabled: mockState.autoApprovalEnabled,
              guestSharingAutoApprovalDefaultMaxTurns: 5,
              guestSharingAutoApprovalMaxRuntimeMode: "auto-accept-edits",
            },
          },
        ],
      ]),
    ) as never,
    serverEnvironment: {
      createGuestShare: {
        permissionAtom: () => Atom.make(true),
      },
    } as never,
  };
});

vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => mockState.createGuestShare) as never,
}));

vi.mock(import("~/state/use-orchestration-command"), () => ({
  useOrchestrationCommand: (() => async () => ({ _tag: "Success" })) as never,
}));

import { AppAtomRegistryProvider, appAtomRegistry } from "~/rpc/atomRegistry";
import { guestShareDialogThreadAtom } from "./guestShareDialogState";
import { GuestShareDialogHost } from "./GuestShareControls";

const environmentId = EnvironmentId.make(mockState.environmentId);
const projectId = ProjectId.make(mockState.projectId);
const threadId = ThreadId.make(mockState.threadId);
void projectId;
void DEFAULT_SERVER_SETTINGS;

describe("GuestShareDialog", () => {
  it("configures trusted_auto, warns when thread mode exceeds ceiling, and forwards passphrase", async () => {
    mockState.createGuestShare.mockClear();
    mockState.runtimeMode = "full-access";
    mockState.autoApprovalEnabled = true;

    appAtomRegistry.set(guestShareDialogThreadAtom, {
      environmentId,
      threadId,
    });

    try {
      await using _screen = await render(
        <AppAtomRegistryProvider>
          <GuestShareDialogHost />
        </AppAtomRegistryProvider>,
        { router: false },
      );

      await page.getByRole("combobox", { name: "Approval policy" }).click();
      await page.getByRole("option", { name: "Trusted auto-approval" }).click();

      await expect
        .element(page.getByRole("status"))
        .toMatchTextContent(/above the Auto-accept edits ceiling/i);

      const turnsInput = page.getByRole("textbox", { name: "Auto-approved turn limit" });
      await userEvent.clear(turnsInput);
      await userEvent.type(turnsInput, "4");

      await userEvent.type(page.getByLabelText("Passphrase"), "open sesame");
      await userEvent.click(page.getByRole("button", { name: "Create link" }));

      await vi.waitFor(() => {
        expect(mockState.createGuestShare).toHaveBeenCalledTimes(1);
      });
      expect(mockState.createGuestShare).toHaveBeenCalledWith({
        environmentId,
        input: {
          threadId,
          approvalPolicy: "trusted_auto",
          maxAutoApprovedTurns: 4,
          maxRuntimeMode: "auto-accept-edits",
          passphrase: "open sesame",
        },
      });
    } finally {
      appAtomRegistry.set(guestShareDialogThreadAtom, null);
    }
  });
});
