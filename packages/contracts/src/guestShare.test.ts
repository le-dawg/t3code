import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  AuthAccessWriteScope,
  clampGuestRuntimeMode,
  computeGuestShareAutoApprovalStatus,
  DEFAULT_GUEST_SHARE_POLICY,
  DEFAULT_SERVER_SETTINGS,
  GuestMessageId,
  GuestRedeemRequest,
  GuestShareCreateInput,
  GuestShareId,
  IsoDateTime,
  ProjectId,
  requiredScopesForServerSettingsPatch,
  resolveGuestSharePolicy,
  ServerSettings,
  ThreadGuestShare,
  ThreadId,
  TrimmedNonEmptyString,
} from "./index.ts";

const isRedeem = Schema.is(GuestRedeemRequest);
const decodeLegacyShare = Schema.decodeUnknownSync(ThreadGuestShare);
const decodeCreate = Schema.decodeUnknownSync(GuestShareCreateInput);
const decodeServerSettings = Schema.decodeUnknownSync(ServerSettings);

describe("GuestRedeemRequest", () => {
  it("accepts a one-line name and rejects names that break the attribution line", () => {
    expect(isRedeem({ credential: "invite", name: "Maya Chen" })).toBe(true);
    expect(isRedeem({ credential: "invite", name: "Maya Chen", passphrase: "correct horse" })).toBe(
      true,
    );
    expect(isRedeem({ credential: "invite", name: "Maya Chen", passphrase: "   " })).toBe(true);
    for (const name of [
      "Maya\nowner",
      "Maya owner",
      "Maya owner",
      "Maya\u0007",
      "Theo\u202E (owner)",
      "Theo\u2066x",
    ]) {
      expect(isRedeem({ credential: "invite", name })).toBe(false);
    }
  });
});

describe("Trusted guest share policy & backward compatibility", () => {
  it("decodes legacy shares without policy and defaults to manual policy", () => {
    const legacyShare = decodeLegacyShare({
      id: "share-legacy",
      host: "host.t3.test",
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-02T00:00:00.000Z",
      guestName: "Sam",
      messages: [
        {
          id: "msg-legacy",
          text: "Hi",
          status: "sent",
          submittedAt: "2026-01-01T00:01:00.000Z",
        },
      ],
    });
    expect(legacyShare.policy).toBeUndefined();
    expect(resolveGuestSharePolicy(legacyShare)).toEqual(DEFAULT_GUEST_SHARE_POLICY);
  });

  it("validates GuestShareCreateInput bounds and ServerSettings defaults", () => {
    expect(
      decodeCreate({
        threadId: ThreadId.make("t-1"),
        approvalPolicy: "trusted_auto",
        maxAutoApprovedTurns: 10,
        maxRuntimeMode: "auto-accept-edits",
        passphrase: "secret phrase",
      }),
    ).toMatchObject({
      approvalPolicy: "trusted_auto",
      maxAutoApprovedTurns: 10,
      maxRuntimeMode: "auto-accept-edits",
      passphrase: "secret phrase",
    });
    expect(() =>
      decodeCreate({ threadId: ThreadId.make("t-1"), maxAutoApprovedTurns: 0 }),
    ).toThrow();
    expect(() =>
      decodeCreate({ threadId: ThreadId.make("t-1"), maxAutoApprovedTurns: 51 }),
    ).toThrow();
    expect(() =>
      decodeCreate({ threadId: ThreadId.make("t-1"), maxRuntimeMode: "full-access" as any }),
    ).toThrow();
    expect(() =>
      decodeServerSettings({ guestSharingAutoApprovalMaxRuntimeMode: "full-access" as any }),
    ).toThrow();
    expect(() => decodeCreate({ threadId: ThreadId.make("t-1"), passphrase: "  " })).toThrow();

    const settings = decodeServerSettings({});
    expect(settings.guestSharingAutoApprovalEnabled).toBe(false);
    expect(settings.guestSharingAutoApprovalDefaultMaxTurns).toBe(5);
    expect(settings.guestSharingAutoApprovalMaxRuntimeMode).toBe("auto-accept-edits");
    expect(DEFAULT_SERVER_SETTINGS.guestSharingAutoApprovalMaxRuntimeMode).toBe(
      "auto-accept-edits",
    );
  });

  it("enforces runtime ceiling, turn budget, and access scopes", () => {
    expect(clampGuestRuntimeMode("full-access", "auto-accept-edits")).toBe("auto-accept-edits");
    expect(clampGuestRuntimeMode("approval-required", "auto-accept-edits")).toBe(
      "approval-required",
    );

    const trustedShare = {
      id: GuestShareId.make("share-1"),
      host: TrimmedNonEmptyString.make("host.t3.test"),
      createdAt: IsoDateTime.make("2026-01-01T00:00:00.000Z"),
      expiresAt: IsoDateTime.make("2026-01-02T00:00:00.000Z"),
      guestName: null,
      messages: [
        {
          id: GuestMessageId.make("m-1"),
          text: "hello",
          status: "sent" as const,
          submittedAt: IsoDateTime.make("2026-01-01T00:00:10.000Z"),
        },
      ],
      policy: {
        approvalPolicy: "trusted_auto" as const,
        maxAutoApprovedTurns: 2,
        autoApprovedTurnsUsed: 1,
        maxRuntimeMode: "auto-accept-edits" as const,
      },
    };
    expect(
      computeGuestShareAutoApprovalStatus({
        share: trustedShare,
        threadRuntimeMode: "auto-accept-edits",
        autoApprovalEnabled: true,
        globalMaxRuntimeMode: "auto-accept-edits",
      }),
    ).toBe("active");
    expect(
      computeGuestShareAutoApprovalStatus({
        share: trustedShare,
        threadRuntimeMode: "full-access",
        autoApprovalEnabled: true,
        globalMaxRuntimeMode: "auto-accept-edits",
      }),
    ).toBe("mode_ceiling");
    expect(
      computeGuestShareAutoApprovalStatus({
        share: {
          policy: { ...trustedShare.policy, autoApprovedTurnsUsed: 2 },
        },
        threadRuntimeMode: "auto-accept-edits",
        autoApprovalEnabled: true,
        globalMaxRuntimeMode: "auto-accept-edits",
      }),
    ).toBe("budget_exhausted");
    expect(
      computeGuestShareAutoApprovalStatus({
        share: trustedShare,
        threadRuntimeMode: "auto-accept-edits",
        autoApprovalEnabled: false,
        globalMaxRuntimeMode: "auto-accept-edits",
      }),
    ).toBe("disabled");

    expect(
      requiredScopesForServerSettingsPatch({ guestSharingAutoApprovalEnabled: true }),
    ).toContain(AuthAccessWriteScope);
    expect(
      requiredScopesForServerSettingsPatch({
        projectSettingsOverrides: {
          [ProjectId.make("p-1")]: { guestSharingAutoApprovalMaxRuntimeMode: "auto" },
        },
      }),
    ).toContain(AuthAccessWriteScope);
    expect(
      requiredScopesForServerSettingsPatch({
        projectSettingsOverrides: {
          [ProjectId.make("p-1")]: { guestSharingAutoApprovalEnabled: null },
        },
      }),
    ).toContain(AuthAccessWriteScope);
  });
});
