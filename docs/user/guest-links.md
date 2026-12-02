# Guest links

Share a single thread with a teammate in their browser—no account required. Guests see messages, files, command output, tool activity, plans, and questions stream live over T3 Connect without direct access to your workspace or RPC endpoints.

## Prerequisites

- Enable **Settings → Labs → Guest links** on the host machine (turning it off pauses all active guest links on that machine without revoking them; re-enabling resumes access).
- Link the host to [T3 Connect](./remote-access.md) and keep it online while the guest uses the link.

## How to share a thread

1. Open the thread you want to share.
2. Click **Share** in the thread header (or open the thread menu and choose **Share with guest**).
3. Select an approval policy:
   - **Manual owner approval**: Each message sent by the guest waits in the sidebar for you to review and send or dismiss.
   - **Trusted auto-approval**: Guest messages dispatch automatically without manual review up to your configured turn budget as long as the thread remains within the permission ceiling.
4. (Optional) Customize the auto-approved turn limit, tighten the permission ceiling, or set a passphrase.
5. Click **Create link** to generate a single-use guest URL. Links expire in 24 hours if unused.
6. Send the link to your guest. Once they enter their name (and passphrase, if configured), they join the thread live.

## Approval policies & trusted auto-approval

By default, guest links use **Manual owner approval**: each message a guest sends waits at the end of the thread (**Request** in the sidebar) until you **Send** (in the thread's current permission mode—review text and files first) or **Dismiss** it.

You can also opt into bounded **Trusted auto-approval** across three tiers:

1. **Global Labs setting** (**Settings → Labs → Guest auto-approval**): off by default. Enable it to configure the **Default auto-approved turn limit** (default `5`, bounded `1–50`) and the **Auto-approval permission ceiling** (default **Auto-accept edits**; **Full access** cannot be selected as a ceiling).
2. **Project overrides** (**Settings → Labs** scoped to a project): override auto-approval enabled state, default turn limit, or permission ceiling per project while inheriting other settings from your environment.
3. **Per-share link policy** (**Share with guest** dialog): choose **Manual approval** or **Trusted auto-approval** when creating a link, customize the turn budget, optionally set a **passphrase** required to redeem the link, and tighten the per-link permission ceiling.

### Security guardrails

- **Permission ceiling enforcement**: Auto-dispatch is suppressed whenever the thread's runtime mode exceeds the configured ceiling (for example, if a thread is in **Full access** mode while the ceiling is **Auto-accept edits**). **Full access** is rejected as a selectable ceiling in settings and share schemas to ensure dangerous commands cannot run without manual confirmation. Messages submitted or starting while above the ceiling automatically fall back to manual owner approval.
- **Turn budget enforcement**: Once `autoApprovedTurnsUsed` reaches the link's `maxAutoApprovedTurns` limit, additional guest messages fall back to manual owner approval.
- **Passphrase protection**: Optional share passphrases are stored only as salted `scrypt` verifiers on the server (never included in thread projections or share links) and verified in constant time with attempt rate limiting when the guest redeems the link.
- **Distinct prompt attribution**: Auto-approved messages are explicitly marked in agent prompt attribution and the timeline so the model knows the turn was auto-approved rather than sent directly by the owner.

## Stop sharing

Choose **Stop sharing** anytime to revoke the link immediately. Archiving the thread or generating a new link also permanently revokes the link. Disabling **Guest links** in Settings temporarily pauses access for all active links on the host without revoking them; re-enabling resumes access.

## What guests can see and attach

- **Visible**: Thread messages, files, agent replies, images, reasoning, plans, questions, and command output. Anything the agent printed is visible—only share threads you're comfortable exposing.
- **Restricted**: No diffs, file browser, model switching, forking, reverting, or answering approvals/questions.
- **Attachments**: Up to 4 files (10 MB total) per message (PNG, JPEG, GIF, WebP images + other files), up to 20 MB total across pending unapproved messages. Dismissing or ending the link deletes pending files.
