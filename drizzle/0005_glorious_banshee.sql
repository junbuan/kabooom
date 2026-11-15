CREATE TABLE "event_date_options" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"all_day" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_date_votes" (
	"option_id" text NOT NULL,
	"participant_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_date_votes_option_id_participant_id_pk" PRIMARY KEY("option_id","participant_id")
);
--> statement-breakpoint
ALTER TABLE "event_date_options" ADD CONSTRAINT "event_date_options_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_date_votes" ADD CONSTRAINT "event_date_votes_option_id_event_date_options_id_fk" FOREIGN KEY ("option_id") REFERENCES "public"."event_date_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_date_votes" ADD CONSTRAINT "event_date_votes_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_date_options_event_id_idx" ON "event_date_options" USING btree ("event_id");