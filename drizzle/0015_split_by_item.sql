CREATE TABLE "bill_item_claims" (
	"item_id" text NOT NULL,
	"bill_person_id" text NOT NULL,
	CONSTRAINT "bill_item_claims_item_id_bill_person_id_pk" PRIMARY KEY("item_id","bill_person_id")
);
--> statement-breakpoint
CREATE TABLE "bill_items" (
	"id" text PRIMARY KEY NOT NULL,
	"bill_id" text NOT NULL,
	"name" text NOT NULL,
	"amount_minor" integer NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bill_item_claims" ADD CONSTRAINT "bill_item_claims_item_id_bill_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."bill_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_item_claims" ADD CONSTRAINT "bill_item_claims_bill_person_id_bill_people_id_fk" FOREIGN KEY ("bill_person_id") REFERENCES "public"."bill_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_items" ADD CONSTRAINT "bill_items_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bill_item_claims_person_idx" ON "bill_item_claims" USING btree ("bill_person_id");--> statement-breakpoint
CREATE INDEX "bill_items_bill_id_idx" ON "bill_items" USING btree ("bill_id","position");