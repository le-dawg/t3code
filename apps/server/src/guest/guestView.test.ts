import { describe, expect, it } from "@effect/vitest";
import {
  GuestShareId,
  IsoDateTime,
  type OrchestrationV2AppThread,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
  TrimmedNonEmptyString,
} from "@t3tools/contracts";

import { guestShareView, guestThreadModel } from "./guestView.ts";

describe("guestThreadModel", () => {
  const providers = [
    {
      instanceId: "claude-work",
      driver: "claudeAgent",
      models: [
        {
          slug: "claude-opus",
          name: "Claude Opus",
          shortName: "Opus",
          isCustom: false,
          capabilities: null,
        },
      ],
    },
  ] as unknown as Parameters<typeof guestThreadModel>[1];

  it("names the model as the owner's picker does, or by its id when it is not listed", () => {
    const selection = (instanceId: string, model: string) =>
      ({ instanceId, model }) as Parameters<typeof guestThreadModel>[0];
    expect(guestThreadModel(selection("claude-work", "claude-opus"), providers)).toEqual({
      driver: "claudeAgent",
      name: "Claude Opus",
      shortName: "Opus",
    });
    expect(guestThreadModel(selection("removed", "gpt-5"), providers)).toEqual({
      driver: null,
      name: "gpt-5",
    });
  });
});

describe("guestShareView", () => {
  const baseThread = (overrides?: Partial<OrchestrationV2AppThread>): OrchestrationV2AppThread =>
    ({
      id: ThreadId.make("t-1"),
      projectId: null,
      title: "Thread",
      modelSelection: { instanceId: ProviderInstanceId.make("claude-work"), model: "claude-opus" },
      runtimeMode: "auto-accept-edits",
      guestShare: {
        id: GuestShareId.make("share-1"),
        host: TrimmedNonEmptyString.make("host.t3.test"),
        createdAt: IsoDateTime.make("2026-01-01T00:00:00.000Z"),
        expiresAt: IsoDateTime.make("2026-01-02T00:00:00.000Z"),
        guestName: TrimmedNonEmptyString.make("Sam"),
        messages: [],
      },
      ...overrides,
    }) as OrchestrationV2AppThread;

  const model = { driver: ProviderDriverKind.make("claudeAgent"), name: "Claude Opus" };

  it("omits policy fields for legacy shares without policy", () => {
    expect(guestShareView(baseThread(), model)).toEqual({
      shareId: "share-1",
      title: "Thread",
      guestName: "Sam",
      expiresAt: "2026-01-02T00:00:00.000Z",
      messages: [],
      model,
    });
  });

  it("computes live auto-approval status and clamped mode for trusted links", () => {
    const view = guestShareView(
      baseThread({
        runtimeMode: "full-access",
        guestShare: {
          id: GuestShareId.make("share-1"),
          host: TrimmedNonEmptyString.make("host.t3.test"),
          createdAt: IsoDateTime.make("2026-01-01T00:00:00.000Z"),
          expiresAt: IsoDateTime.make("2026-01-02T00:00:00.000Z"),
          guestName: TrimmedNonEmptyString.make("Sam"),
          messages: [],
          policy: {
            approvalPolicy: "trusted_auto",
            maxAutoApprovedTurns: 5,
            autoApprovedTurnsUsed: 1,
            maxRuntimeMode: "full-access",
          },
        },
      }),
      model,
      { autoApprovalEnabled: true, maxRuntimeMode: "auto-accept-edits" },
    );
    expect(view).toEqual({
      shareId: "share-1",
      title: "Thread",
      guestName: "Sam",
      expiresAt: "2026-01-02T00:00:00.000Z",
      messages: [],
      model,
      approvalPolicy: "trusted_auto",
      autoApprovalStatus: "mode_ceiling",
      maxAutoApprovedTurns: 5,
      autoApprovedTurnsUsed: 1,
      maxRuntimeMode: "auto-accept-edits",
    });
  });
});
