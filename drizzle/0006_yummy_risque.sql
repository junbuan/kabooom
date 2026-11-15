ALTER TABLE "bill_shares" ADD COLUMN "reminded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bill_shares" ADD COLUMN "auto_reminders" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "auto_reminders_off" boolean DEFAULT false NOT NULL;