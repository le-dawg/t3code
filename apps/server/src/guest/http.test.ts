import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  GUEST_MESSAGE_MAX_LENGTH,
  type GuestRedeemRequest,
  GuestShareId,
  ThreadId,
} from "@t3tools/contracts";
import { assert, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Etag, HttpPlatform, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { GuestShareAccessError, GuestShareService } from "./GuestShareService.ts";
import { layer as guestHttpLayer, readSubmission } from "./http.ts";

it.effect("keeps a JSON file a guest attaches as a file, not a form field", () =>
  Effect.gen(function* () {
    const form = new FormData();
    form.append("shareId", "share-1");
    form.append("text", "");
    form.append("file", new File(['{"a":1}'], "data.json", { type: "application/json" }));
    const request = HttpServerRequest.fromWeb(
      new Request("http://localhost/api/guest/messages?share=share-1", {
        method: "POST",
        body: form,
      }),
    );
    const submission = yield* readSubmission.pipe(
      Effect.provideService(HttpServerRequest.HttpServerRequest, request),
    );
    assert.deepEqual(
      submission?.uploads.map((upload) => [upload.name, upload.contentType]),
      [["data.json", "application/json"]],
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("keeps a multi-line form message within the length limit as the guest typed it", () =>
  Effect.gen(function* () {
    // At the limit with LF, over it once each line break is counted as CRLF.
    const lines = Array.from({ length: 50 }, () => "x".repeat(79));
    const text = lines.join("\n").padEnd(GUEST_MESSAGE_MAX_LENGTH, "x");
    const form = new FormData();
    form.append("shareId", "share-1");
    form.append("text", text);
    const request = HttpServerRequest.fromWeb(
      new Request("http://localhost/api/guest/messages?share=share-1", {
        method: "POST",
        body: form,
      }),
    );
    const submission = yield* readSubmission.pipe(
      Effect.provideService(HttpServerRequest.HttpServerRequest, request),
    );
    assert.strictEqual(submission?.fields.text, text);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("maps passphrase errors to 401/429 and sets cookie on valid redeem", () =>
  Effect.gen(function* () {
    const shareId = GuestShareId.make("share-pass");
    const mockService = Layer.succeed(
      GuestShareService,
      GuestShareService.of({
        create: () => Effect.die("unused"),
        redeem: (req: GuestRedeemRequest) => {
          if (req.passphrase === undefined) {
            return Effect.fail(new GuestShareAccessError({ reason: "passphrase_required" }));
          }
          if (req.passphrase === "locked") {
            return Effect.fail(new GuestShareAccessError({ reason: "passphrase_rate_limited" }));
          }
          if (req.passphrase !== "open sesame") {
            return Effect.fail(new GuestShareAccessError({ reason: "invalid_passphrase" }));
          }
          return Effect.succeed({ token: "sess-token", shareId });
        },
        check: () => Effect.void,
        submit: () => Effect.void,
        stream: () => Effect.die("unused"),
        render: () => Effect.die("unused"),
        item: () => Effect.die("unused"),
        history: () => Effect.die("unused"),
        commandOutput: () => Effect.die("unused"),
        attachment: () => Effect.die("unused"),
        media: () => Effect.die("unused"),
        thread: ThreadId.make("t-1"),
      } as never),
    );
    const platformLayer = HttpPlatform.layer.pipe(
      Layer.provideMerge(NodeServices.layer),
      Layer.provideMerge(Etag.layerWeak),
    );
    const handler = HttpRouter.toWebHandler(
      guestHttpLayer.pipe(Layer.provideMerge(mockService), Layer.provideMerge(platformLayer)),
    );
    const requestContext = Context.empty();

    try {
      const missingRes = yield* Effect.promise(() =>
        handler.handler(
          new Request("http://localhost/api/guest/redeem", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ credential: "inv.sig", name: "Sam" }),
          }),
          requestContext,
        ),
      );
      assert.strictEqual(missingRes.status, 401);
      const missingJson = yield* Effect.promise(
        () => missingRes.json() as Promise<{ reason: string }>,
      );
      assert.strictEqual(missingJson.reason, "passphrase_required");

      const wrongRes = yield* Effect.promise(() =>
        handler.handler(
          new Request("http://localhost/api/guest/redeem", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ credential: "inv.sig", name: "Sam", passphrase: "bad" }),
          }),
          requestContext,
        ),
      );
      assert.strictEqual(wrongRes.status, 401);
      const wrongJson = yield* Effect.promise(() => wrongRes.json() as Promise<{ reason: string }>);
      assert.strictEqual(wrongJson.reason, "invalid_passphrase");

      const rateRes = yield* Effect.promise(() =>
        handler.handler(
          new Request("http://localhost/api/guest/redeem", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ credential: "inv.sig", name: "Sam", passphrase: "locked" }),
          }),
          requestContext,
        ),
      );
      assert.strictEqual(rateRes.status, 429);

      const okRes = yield* Effect.promise(() =>
        handler.handler(
          new Request("http://localhost/api/guest/redeem", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              credential: "inv.sig",
              name: "Sam",
              passphrase: "open sesame",
            }),
          }),
          requestContext,
        ),
      );
      assert.strictEqual(okRes.status, 204);
      const cookieHeader = okRes.headers.get("set-cookie") ?? "";
      assert.isTrue(cookieHeader.includes("HttpOnly"));
    } finally {
      yield* Effect.promise(() => handler.dispose());
    }
    void HttpServerResponse;
  }),
);
