import { useGT } from "gt-react";

/** Bubble classes for a guest's message. A pending one has a dashed edge and no fill. */
export function guestBubbleClassName(pending: boolean): string {
  return pending ? "border border-dashed border-guest/50 bg-transparent" : "bg-guest-surface";
}

/** The guest's name above their message, where "Sent by T3 Code" sits for server messages. */
export function GuestMessageName({
  name,
  autoApproved = false,
}: {
  readonly name: string;
  readonly autoApproved?: boolean;
}) {
  const gt = useGT();
  return (
    <p className="me-1 text-2xs text-guest-foreground">
      {autoApproved ? gt("{name} · Auto-approved", { name }) : name}
      <span className="sr-only">
        {" "}
        {autoApproved
          ? gt("(guest, auto-approved)", {
              $context: "marks the sender of a message as an auto-approved guest",
            })
          : gt("(guest)", { $context: "marks the sender of a message as a guest" })}
      </span>
    </p>
  );
}
