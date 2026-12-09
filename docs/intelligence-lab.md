# Stakeout Search Intelligence Lab

Private workspace at /intelligence-lab. Existing /lab sales and webinar replay systems remain unchanged. Access uses the individual verified signed-in user, active expiry grant, and admin bypass; agency team membership, webinar registration, and payment cookies do not grant access. Admins use existing verified paid-seat records as a reference and explicitly grant accounts. The server uses dedicated Kept scopes; no schema change. No default member grant, meeting link, Discord role, or payment is created.

Members have a calendar, moderated group discussion, experiment voting, private feedback, release and research vault, and Discord role-request workflow. All reads and writes require membership; admin actions check role server-side. Votes are one row per idea/person. No private messages. Member emails are never returned to other members. Administrators can hide posts/ideas and review reports. Resources are pointers; the actual destination must enforce its own access. Configure Google Meet access at the meeting provider.

The full Forecast Intelligence report and full client-keyword/evidence routes respect the release mode. The default remains public to signed-in customers until admins activate members and switch to Lab-only. Summary charts and existing scan/visibility reports remain available. No other feature access is implied.

Discord: configure a real discord.com/channels/server/channel URL and create a private member role on the server. Members submit their username privately. Admins verify and assign/revoke roles in Discord, then mark the request. Website grants, expiry and revocation do not automatically change Discord roles. No bot credentials or server permissions are configured by this PR. Review role membership on expiration/revocation. Keep meetings and channel links private; do not publish client-sensitive material.

No fake dates, links or paid memberships are seeded.

## Private Vault downloads
Admin uploads of original PDF or XLSX files (up to 3 MiB) are written to the existing private course/artifact R2 storage, under unique object keys. Entries retain filename, type, size and SHA-256; storage coordinates are kept separately server-side. The download route rechecks active individual membership and visibility on every request, returns an attachment with private no-store headers, and verifies bytes against the stored digest. No file bytes enter public assets or the GitHub repository. Hiding a resource disables member downloads. Admin upload is same-origin and role-checked; use the existing private R2 bucket configuration.

## Member chat rooms
The existing discussion records are presented in three moderated group rooms: General (including legacy posts), Research & experiments, and Beta tools & feedback. A dedicated private/no-store endpoint rechecks individual membership on every read and write. It returns at most the latest 100 messages per room, without account IDs or member emails. The active room refreshes every eight seconds while the page is visible; no presence, typing, or WebSocket claims are made. Messages are plain text. Members can report content and admins can hide or restore messages. No direct messages, attachments or member-directory features are added.

## Content removal
Lab administrators can hide/restore or permanently delete meetings, resources, experiments, feedback and group-chat messages, including reported entries. Deletion requires explicit confirmation and is restricted to known Lab content scopes and validated IDs; associated votes and moderation reports are removed. Uploaded Vault files are hidden first, their exact private R2 object is deleted, and then resource/file metadata is removed. A failed storage deletion remains hidden for retry. External linked resources, customer scans, user accounts and payments are not deleted by these actions. Downloads already saved by a member cannot be recalled. Backups follow normal storage retention.

## Archive
Administrators can archive Lab resources, experiments, meetings, feedback and chat messages without deleting content, files or votes. Archived items are excluded from ordinary lists, chat feeds, voting, member downloads and reporting actions. The administrator-only Archive view retains up to 200 items per content type. Restoring preserves prior hidden status. Permanent deletion remains separately confirmed. No archive action changes customer scans or external link targets.

Server invitations are stored in private Lab configuration, not source code. Active members can open the server invitation; the private channel URL remains separately gated by administrator-confirmed Discord role approval. The invite does not automatically grant or revoke roles.
