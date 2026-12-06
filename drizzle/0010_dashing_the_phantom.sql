ALTER TABLE "bills" ADD COLUMN "currency" text DEFAULT 'MYR' NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "foreign_total" integer;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_currency_foreign_total" CHECK (("bills"."currency" = 'MYR') = ("bills"."foreign_total" is null));