import { z } from "zod";

export const mailboxCollaborationInvite = z.object({
  id: z.string().uuid(),
  proof: z.string().regex(/^[a-f0-9]{64}$/),
});
export type MailboxCollaborationInvite = z.infer<typeof mailboxCollaborationInvite>;
export type MailboxCollaborationPath = `/collaborate/${string}/${string}`;
export function isMailboxCollaborationPath(value: string): value is MailboxCollaborationPath {
  return /^\/collaborate\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/[a-f0-9]{64}$/.test(value);
}
