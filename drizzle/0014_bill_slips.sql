CREATE TABLE "bill_slips" (
	"bill_person_id" text PRIMARY KEY NOT NULL,
	"bill_id" text NOT NULL,
	"content_type" text NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bill_slips" ADD CONSTRAINT "bill_slips_bill_person_id_bill_people_id_fk" FOREIGN KEY ("bill_person_id") REFERENCES "public"."bill_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_slips" ADD CONSTRAINT "bill_slips_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bill_slips_bill_id_idx" ON "bill_slips" USING btree ("bill_id");