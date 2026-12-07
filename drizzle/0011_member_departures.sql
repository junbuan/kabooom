ALTER TABLE "participants" ADD COLUMN "left_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN "left_reason" text;--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_left_at_with_reason" CHECK (("participants"."left_at" is null) = ("participants"."left_reason" is null));