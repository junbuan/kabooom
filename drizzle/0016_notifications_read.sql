ALTER TABLE "activity" ADD COLUMN "read_at" timestamp with time zone;--> statement-breakpoint
-- Everything written before notifications existed counts as seen: nobody opens the app to find hundreds of "new" lines.
UPDATE "activity" SET "read_at" = "created_at";--> statement-breakpoint
CREATE INDEX "activity_unread_idx" ON "activity" USING btree ("user_id") WHERE "activity"."read_at" is null;
