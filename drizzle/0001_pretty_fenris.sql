CREATE TABLE "bill_people" (
	"id" text PRIMARY KEY NOT NULL,
	"bill_id" text NOT NULL,
	"participant_id" text,
	"guest_name" text,
	"meal_sen" integer,
	"status" text DEFAULT 'not_entered' NOT NULL,
	"note" text,
	"entered_by_participant_id" text,
	"decided_by_participant_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bill_people_member_or_guest" CHECK (("bill_people"."participant_id" is null) <> ("bill_people"."guest_name" is null))
);
--> statement-breakpoint
CREATE TABLE "bill_photos" (
	"bill_id" text PRIMARY KEY NOT NULL,
	"content_type" text NOT NULL,
	"data" "bytea" NOT NULL,
	"size_bytes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bill_shares" (
	"bill_person_id" text PRIMARY KEY NOT NULL,
	"bill_id" text NOT NULL,
	"amount_sen" integer NOT NULL,
	"payment_status" text NOT NULL,
	"says_paid_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"paid_by_participant_id" text
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"payer_participant_id" text NOT NULL,
	"created_by_participant_id" text NOT NULL,
	"description" text NOT NULL,
	"total_sen" integer NOT NULL,
	"split_mode" text DEFAULT 'by_meal' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" text PRIMARY KEY NOT NULL,
	"host_id" text NOT NULL,
	"title" text NOT NULL,
	"category" text DEFAULT 'other' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"location" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"drive_url" text,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "participants" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"email" text NOT NULL,
	"user_id" text,
	"role" text NOT NULL,
	"answer" text DEFAULT 'invited' NOT NULL,
	"invite_token_hash" text,
	"send_status" text DEFAULT 'pending' NOT NULL,
	"last_sent_at" timestamp with time zone,
	"invited_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	CONSTRAINT "participants_invite_token_hash_unique" UNIQUE("invite_token_hash")
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"pay_details" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "email_log" ADD COLUMN "participant_id" text;--> statement-breakpoint
ALTER TABLE "bill_people" ADD CONSTRAINT "bill_people_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_people" ADD CONSTRAINT "bill_people_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_photos" ADD CONSTRAINT "bill_photos_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_shares" ADD CONSTRAINT "bill_shares_bill_person_id_bill_people_id_fk" FOREIGN KEY ("bill_person_id") REFERENCES "public"."bill_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_shares" ADD CONSTRAINT "bill_shares_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_payer_participant_id_participants_id_fk" FOREIGN KEY ("payer_participant_id") REFERENCES "public"."participants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_created_by_participant_id_participants_id_fk" FOREIGN KEY ("created_by_participant_id") REFERENCES "public"."participants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bill_people_bill_participant_idx" ON "bill_people" USING btree ("bill_id","participant_id") WHERE "bill_people"."participant_id" is not null;--> statement-breakpoint
CREATE INDEX "bill_people_bill_id_idx" ON "bill_people" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "bill_shares_bill_id_idx" ON "bill_shares" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "bills_event_id_idx" ON "bills" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "events_host_id_idx" ON "events" USING btree ("host_id");--> statement-breakpoint
CREATE INDEX "events_starts_at_idx" ON "events" USING btree ("starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "participants_event_email_idx" ON "participants" USING btree ("event_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "participants_event_user_idx" ON "participants" USING btree ("event_id","user_id") WHERE "participants"."user_id" is not null;--> statement-breakpoint
CREATE INDEX "participants_user_id_idx" ON "participants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "participants_email_idx" ON "participants" USING btree ("email");--> statement-breakpoint
ALTER TABLE "email_log" ADD CONSTRAINT "email_log_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE set null ON UPDATE no action;