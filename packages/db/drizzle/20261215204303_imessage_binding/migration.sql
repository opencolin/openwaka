CREATE TABLE "imessage_binding" (
	"memberId" text PRIMARY KEY,
	"handle" text,
	"threadId" text,
	"codeHash" text,
	"codeExpiresAt" timestamp(3),
	"boundAt" timestamp(3),
	"line" text,
	CONSTRAINT "imessage_binding_code_check" CHECK ((("codeHash" IS NULL) = ("codeExpiresAt" IS NULL))),
	CONSTRAINT "imessage_binding_linked_check" CHECK ((("handle" IS NULL) = ("boundAt" IS NULL)) AND (("handle" IS NULL) = ("threadId" IS NULL)) AND (("handle" IS NULL) = ("line" IS NULL))),
	CONSTRAINT "imessage_binding_state_check" CHECK ((("handle" IS NOT NULL) OR ("codeHash" IS NOT NULL)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "imessage_binding_codeHash_key" ON "imessage_binding" ("codeHash");--> statement-breakpoint
CREATE UNIQUE INDEX "imessage_binding_handle_key" ON "imessage_binding" ("handle");--> statement-breakpoint
ALTER TABLE "imessage_binding" ADD CONSTRAINT "imessage_binding_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Purge iMessage history on unlink, reassignment or a change of chat, including cascaded deletes.
-- Linq's thread ID names the chat, so the binding's own "threadId" is the key of the history list.
CREATE OR REPLACE FUNCTION imessage_binding_purge_thread_history() RETURNS trigger AS $$
BEGIN
  IF OLD."threadId" IS NOT NULL AND (
    TG_OP = 'DELETE'
    OR NEW."handle" IS DISTINCT FROM OLD."handle"
    OR NEW."threadId" IS DISTINCT FROM OLD."threadId"
  ) THEN
    DELETE FROM chat_state_lists
    WHERE key_prefix LIKE 'imessage:%'
      AND list_key = 'msg-history:' || OLD."threadId";
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER imessage_binding_purge_thread_history
  AFTER UPDATE OF "handle", "threadId" OR DELETE ON "imessage_binding"
  FOR EACH ROW EXECUTE FUNCTION imessage_binding_purge_thread_history();
