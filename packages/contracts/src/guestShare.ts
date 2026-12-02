import * as Schema from "effect/Schema";

import { ChatAttachment } from "./chatAttachment.ts";
import { isRuntimeModeAbove, RuntimeMode } from "./providerPolicy.ts";
import {
  GuestMessageId,
  GuestShareId,
  IsoDateTime,
  ThreadId,
  TrimmedNonEmptyString,
  TrimmedString,
} from "./baseSchemas.ts";

/**
 * A guest share lets one unauthenticated browser watch a thread over T3 Connect and propose
 * messages the owner must send or dismiss. The thread projection holds this public state; the
 * credentials are derived from the share id with a server key and never stored.
 */
export const GUEST_SHARE_TTL_MS = 24 * 60 * 60 * 1000;
export const GUEST_MESSAGE_MAX_LENGTH = 4_000;
export const GUEST_NAME_MAX_LENGTH = 40;
export const GUEST_PENDING_MESSAGE_LIMIT = 3;
/** Resolved messages kept so the guest can see what happened to what they sent. */
export const GUEST_RESOLVED_MESSAGE_LIMIT = 20;
/** Files a guest can attach to one message, and their total size. */
export const GUEST_MESSAGE_MAX_ATTACHMENTS = 4;
export const GUEST_MESSAGE_MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** Total size of the files in a share's waiting messages, so a guest cannot fill the disk. */
export const GUEST_PENDING_ATTACHMENT_BYTES_LIMIT = 20 * 1024 * 1024;

export const GUEST_SHARE_AUTO_APPROVAL_DEFAULT_MAX_TURNS = 5;
export const GUEST_SHARE_AUTO_APPROVAL_MIN_TURNS = 1;
export const GUEST_SHARE_AUTO_APPROVAL_MAX_TURNS = 50;

export const GuestAutoApprovalMaxRuntimeMode = Schema.Literals([
  "approval-required",
  "auto-accept-edits",
  "auto",
]);
export type GuestAutoApprovalMaxRuntimeMode = typeof GuestAutoApprovalMaxRuntimeMode.Type;

export const GUEST_SHARE_DEFAULT_MAX_RUNTIME_MODE: GuestAutoApprovalMaxRuntimeMode =
  "auto-accept-edits";
export const GUEST_PASSPHRASE_MAX_LENGTH = 200;
export const GUEST_PASSPHRASE_MAX_ATTEMPTS = 5;
export const GUEST_PASSPHRASE_LOCKOUT_MS = 5 * 60 * 1000;

export const GuestShareApprovalPolicy = Schema.Literals(["manual", "trusted_auto"]);
export type GuestShareApprovalPolicy = typeof GuestShareApprovalPolicy.Type;

export const GuestShareAutoApprovalStatus = Schema.Literals([
  "manual",
  "active",
  "budget_exhausted",
  "mode_ceiling",
  "disabled",
]);
export type GuestShareAutoApprovalStatus = typeof GuestShareAutoApprovalStatus.Type;

export const GuestSharePolicy = Schema.Struct({
  approvalPolicy: GuestShareApprovalPolicy,
  maxAutoApprovedTurns: Schema.Int.check(
    Schema.isBetween({
      minimum: GUEST_SHARE_AUTO_APPROVAL_MIN_TURNS,
      maximum: GUEST_SHARE_AUTO_APPROVAL_MAX_TURNS,
    }),
  ),
  autoApprovedTurnsUsed: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  maxRuntimeMode: GuestAutoApprovalMaxRuntimeMode,
});
export type GuestSharePolicy = typeof GuestSharePolicy.Type;

export const GuestPassphrase = Schema.NonEmptyString.check(
  Schema.isMaxLength(GUEST_PASSPHRASE_MAX_LENGTH),
  Schema.makeFilter((value) => value.trim().length > 0, {
    description: "a non-blank passphrase",
  }),
);
export type GuestPassphrase = typeof GuestPassphrase.Type;

export const DEFAULT_GUEST_SHARE_POLICY: GuestSharePolicy = {
  approvalPolicy: "manual",
  maxAutoApprovedTurns: GUEST_SHARE_AUTO_APPROVAL_DEFAULT_MAX_TURNS,
  autoApprovedTurnsUsed: 0,
  maxRuntimeMode: GUEST_SHARE_DEFAULT_MAX_RUNTIME_MODE,
};

export function resolveGuestSharePolicy(
  share: { readonly policy?: GuestSharePolicy | undefined } | null | undefined,
): GuestSharePolicy {
  return share?.policy ?? DEFAULT_GUEST_SHARE_POLICY;
}

export function clampGuestRuntimeMode(
  mode: RuntimeMode,
  ceiling: GuestAutoApprovalMaxRuntimeMode,
): GuestAutoApprovalMaxRuntimeMode {
  return isRuntimeModeAbove(mode, ceiling) ? ceiling : (mode as GuestAutoApprovalMaxRuntimeMode);
}

export function computeGuestShareAutoApprovalStatus(input: {
  readonly share: { readonly policy?: GuestSharePolicy | undefined };
  readonly threadRuntimeMode: RuntimeMode;
  readonly autoApprovalEnabled: boolean;
  readonly globalMaxRuntimeMode: GuestAutoApprovalMaxRuntimeMode;
}): GuestShareAutoApprovalStatus {
  const policy = resolveGuestSharePolicy(input.share);
  if (policy.approvalPolicy !== "trusted_auto") return "manual";
  if (!input.autoApprovalEnabled) return "disabled";
  const effectiveCeiling = clampGuestRuntimeMode(policy.maxRuntimeMode, input.globalMaxRuntimeMode);
  if (isRuntimeModeAbove(input.threadRuntimeMode, effectiveCeiling)) return "mode_ceiling";
  if (policy.autoApprovedTurnsUsed >= policy.maxAutoApprovedTurns) return "budget_exhausted";
  return "active";
}

export const ThreadGuestMessageStatus = Schema.Literals(["pending", "sent", "dismissed"]);
export type ThreadGuestMessageStatus = typeof ThreadGuestMessageStatus.Type;

export const ThreadGuestMessage = Schema.Struct({
  id: GuestMessageId,
  text: Schema.String,
  status: ThreadGuestMessageStatus,
  submittedAt: IsoDateTime,
  /** The thread's attachments, deleted if the message is dismissed. Absent on older messages. */
  attachments: Schema.optional(Schema.Array(ChatAttachment)),
  /** True when auto-approved under a trusted guest link without manual owner confirmation. */
  autoApproved: Schema.optional(Schema.Boolean),
});
export type ThreadGuestMessage = typeof ThreadGuestMessage.Type;

export const ThreadGuestShare = Schema.Struct({
  id: GuestShareId,
  /** The T3 Connect tunnel hostname the link points at. Guest routes require it to still serve. */
  host: TrimmedNonEmptyString,
  createdAt: IsoDateTime,
  expiresAt: IsoDateTime,
  /** Set once, when the guest redeems the link. */
  guestName: Schema.NullOr(TrimmedNonEmptyString),
  messages: Schema.Array(ThreadGuestMessage),
  /** Absent on links created before configurable auto-approval policies; defaults to manual. */
  policy: Schema.optional(GuestSharePolicy),
  /** True when redeeming this link requires verifying a server-stored passphrase. */
  requiresPassphrase: Schema.optional(Schema.Boolean),
});
export type ThreadGuestShare = typeof ThreadGuestShare.Type;

export const pendingGuestMessageCount = (share: ThreadGuestShare | null | undefined): number =>
  share?.messages.filter((message) => message.status === "pending").length ?? 0;

export const GuestShareCreateInput = Schema.Struct({
  threadId: ThreadId,
  approvalPolicy: Schema.optional(GuestShareApprovalPolicy),
  maxAutoApprovedTurns: Schema.optional(
    Schema.Int.check(
      Schema.isBetween({
        minimum: GUEST_SHARE_AUTO_APPROVAL_MIN_TURNS,
        maximum: GUEST_SHARE_AUTO_APPROVAL_MAX_TURNS,
      }),
    ),
  ),
  maxRuntimeMode: Schema.optional(GuestAutoApprovalMaxRuntimeMode),
  passphrase: Schema.optional(GuestPassphrase),
});
export type GuestShareCreateInput = typeof GuestShareCreateInput.Type;

export const GuestShareCreateResult = Schema.Struct({
  url: TrimmedNonEmptyString,
  share: ThreadGuestShare,
});
export type GuestShareCreateResult = typeof GuestShareCreateResult.Type;

const GUEST_SHARE_CREATE_MESSAGES = {
  disabled: "Guest links are off. Turn them on in Settings > Labs.",
  auto_approval_disabled: "Auto-approval for guest links is off. Turn it on in Settings > Labs.",
  connect_unavailable: "Guest links need a running T3 Connect tunnel.",
  thread_unavailable: "This thread cannot be shared.",
  read_failed: "Failed to read the shared thread.",
  changed: "The guest link changed while it was being created.",
} as const;

export class GuestShareCreateError extends Schema.TaggedError<GuestShareCreateError>()(
  "GuestShareCreateError",
  {
    reason: Schema.Literals([
      "disabled",
      "auto_approval_disabled",
      "connect_unavailable",
      "thread_unavailable",
      "read_failed",
      "changed",
    ]),
  },
) {
  override get message(): string {
    return GUEST_SHARE_CREATE_MESSAGES[this.reason];
  }
}

// The name lands in the agent's attribution line, so it must stay one plain line, and the owner
// reads it, so direction overrides cannot make it look like another name.
const NAME_BREAKING_CHARACTER = /[\p{Cc}\p{Zl}\p{Zp}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

export const GuestRedeemRequest = Schema.Struct({
  credential: TrimmedNonEmptyString,
  name: TrimmedNonEmptyString.check(
    Schema.isMaxLength(GUEST_NAME_MAX_LENGTH),
    Schema.makeFilter((name) => !NAME_BREAKING_CHARACTER.test(name), {
      description: "a single line of text",
    }),
  ),
  passphrase: Schema.optional(Schema.String),
});
export type GuestRedeemRequest = typeof GuestRedeemRequest.Type;

/**
 * The fields of a guest message. The page posts them as multipart form data, with each file as a
 * `file` part; text can be empty when files are attached.
 */
export const GuestSubmitRequest = Schema.Struct({
  /** The share the page shows, so a message from a page for a replaced link is refused instead
      of reaching the new one. */
  shareId: GuestShareId,
  text: TrimmedString.check(Schema.isMaxLength(GUEST_MESSAGE_MAX_LENGTH)),
});
export type GuestSubmitRequest = typeof GuestSubmitRequest.Type;

export const GUEST_ROUTE_PREFIX = "/api/guest";
/** The guest page and guest routes name the share they mean with this query parameter. */
export const GUEST_SHARE_PARAM = "share";

/**
 * One session cookie per share, so a guest keeps every link they joined on a host, and a page
 * for one share never acts with another share's session.
 */
export const guestSessionCookieName = (shareId: string) => `t3_guest_${shareId}`;
/** Serves one HTML render in the shared thread: `?share=<share id>&item=<turn item id>`. */
export const GUEST_RENDER_ROUTE = `${GUEST_ROUTE_PREFIX}/render`;
/** One item of the shared thread, as an expanded row loads it: `?share=<share id>&item=<id>`. */
export const GUEST_ITEM_ROUTE = `${GUEST_ROUTE_PREFIX}/item`;
/**
 * Older turns of the shared thread, as the owner's "Load earlier turns" pages them:
 * `?share=<share id>&cursor=<history cursor>`.
 */
export const GUEST_HISTORY_ROUTE = `${GUEST_ROUTE_PREFIX}/history`;
/** Server-sent output frames of one command in the shared thread: `?share=<share id>&item=<id>`. */
export const GUEST_COMMAND_OUTPUT_ROUTE = `${GUEST_ROUTE_PREFIX}/command-output`;
/**
 * A file in the shared thread or a guest's waiting message: `?share=<share id>&id=<attachment id>`.
 * Images load inline; other files download.
 */
export const GUEST_ATTACHMENT_ROUTE = `${GUEST_ROUTE_PREFIX}/attachment`;
/**
 * An image file on the host that an agent message in the shared thread embeds:
 * `?share=<share id>&path=<absolute path>`.
 */
export const GUEST_MEDIA_ROUTE = `${GUEST_ROUTE_PREFIX}/media`;
