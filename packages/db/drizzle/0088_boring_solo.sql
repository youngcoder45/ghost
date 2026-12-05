CREATE TABLE "app_listing" (
	"app_id" text PRIMARY KEY NOT NULL,
	"short_description" text,
	"long_description" text,
	"privacy_policy_url" text,
	"support_url" text,
	"terms_url" text,
	"categories" text[] DEFAULT '{}' NOT NULL,
	"listed_at" timestamp with time zone,
	"first_listed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_listing_complete" CHECK ("app_listing"."listed_at" is null or ("app_listing"."short_description" is not null and "app_listing"."long_description" is not null and "app_listing"."privacy_policy_url" is not null and "app_listing"."support_url" is not null)),
	CONSTRAINT "app_listing_first_listed" CHECK ("app_listing"."listed_at" is null or "app_listing"."first_listed_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "app_listing_screenshot" (
	"id" text PRIMARY KEY NOT NULL,
	"app_id" text NOT NULL,
	"position" integer NOT NULL,
	"url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_listing" ADD CONSTRAINT "app_listing_app_id_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."app"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_listing_screenshot" ADD CONSTRAINT "app_listing_screenshot_app_id_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."app"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_listing_marketplace_idx" ON "app_listing" USING btree ("first_listed_at" DESC NULLS LAST,"app_id" DESC NULLS LAST) WHERE "app_listing"."listed_at" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "app_listing_screenshot_app_position_idx" ON "app_listing_screenshot" USING btree ("app_id","position");