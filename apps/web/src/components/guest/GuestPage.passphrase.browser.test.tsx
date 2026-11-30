import "../../index.css";

import { render } from "../../../test/render";
import { makeThreadProjectionFixture } from "../../test-fixtures";
import {
  GuestMessageId,
  GuestShareId,
  type GuestShareView,
  GuestStreamEvent,
  ProviderDriverKind,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { GuestPage } from "./GuestPage";

const SHARE_ID = GuestShareId.make("share-pass");
const encodeEvent = Schema.encodeSync(Schema.fromJsonString(Schema.toCodecJson(GuestStreamEvent)));

const baseProjection = makeThreadProjectionFixture();
const projectionFixture = {
  ...baseProjection,
  thread: {
    ...baseProjection.thread,
    title: "Trusted share",
  },
};

describe("GuestPage passphrase & trusted auto-approval", () => {
  it("prompts for passphrase when redeem returns passphrase_required and shows auto-approval status", async () => {
    const previous = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.history.replaceState(window.history.state, "", `/guest#${SHARE_ID}.invite-signature`);

    let redeemStep = 0;
    const sources: Array<EventTarget> = [];
    const trustedView: GuestShareView = {
      shareId: SHARE_ID,
      title: "Trusted share",
      guestName: "Sam",
      expiresAt: "2026-10-24T10:00:00.000Z",
      messages: [
        {
          id: GuestMessageId.make("guest-auto-1"),
          text: "First auto message",
          status: "sent",
          submittedAt: "2026-10-23T10:01:00.000Z",
          autoApproved: true,
        },
      ],
      model: { driver: ProviderDriverKind.make("codex"), name: "GPT-5.4" },
      approvalPolicy: "trusted_auto",
      autoApprovalStatus: "active",
      maxAutoApprovedTurns: 3,
      autoApprovedTurnsUsed: 1,
      maxRuntimeMode: "auto-accept-edits",
    };
    const openingFrames = [
      encodeEvent({ type: "view", view: trustedView }),
      encodeEvent({
        type: "thread",
        item: {
          kind: "snapshot",
          snapshotSequence: 1,
          projection: projectionFixture,
        },
      }),
    ];

    class FakeEventSource extends EventTarget {
      static readonly CLOSED = 2;
      readyState = 1;
      constructor(_url: string) {
        super();
        sources.push(this);
        queueMicrotask(() => {
          for (const data of openingFrames) {
            this.dispatchEvent(new MessageEvent("message", { data }));
          }
        });
      }
      close() {
        this.readyState = 2;
      }
    }

    using _esSpy = vi.spyOn(window, "EventSource").mockImplementation(FakeEventSource as never);
    using _fetchSpy = vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === `/api/guest/session?share=${SHARE_ID}`) {
        return new Response(null, { status: 403 });
      }
      if (url === "/api/guest/redeem") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as {
          name?: string;
          passphrase?: string;
        };
        redeemStep += 1;
        if (!parsed.passphrase) {
          return new Response(
            JSON.stringify({
              reason: "passphrase_required",
              message: "This guest link requires a passphrase.",
            }),
            { status: 401, headers: { "content-type": "application/json" } },
          );
        }
        expect(parsed.name).toBe("Sam");
        expect(parsed.passphrase).toBe("secret phrase");
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    });

    try {
      await using screen = await render(<GuestPage />);

      await userEvent.type(screen.getByLabelText("Your name"), "Sam");
      await userEvent.click(screen.getByRole("button", { name: "Join" }));

      await expect
        .element(screen.getByRole("alert"))
        .toHaveTextContent("This guest link requires a passphrase.");
      const passphraseField = screen.getByLabelText("Passphrase");
      await expect.element(passphraseField).toBeInTheDocument();
      await userEvent.type(passphraseField, "secret phrase");
      await userEvent.click(screen.getByRole("button", { name: "Join" }));

      await vi.waitFor(() => {
        expect(redeemStep).toBe(2);
        expect(sources).toHaveLength(1);
      });

      await expect
        .element(screen.getByText("Trusted auto-approval · 2/3 turns left").first())
        .toBeInTheDocument();
    } finally {
      window.history.replaceState(window.history.state, "", previous);
    }
  });
});
