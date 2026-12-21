ALTER TABLE "member" ADD COLUMN "defaultModel" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "defaultModel" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "fastModel" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "deepModel" text;--> statement-breakpoint
ALTER TABLE "slack_channel_policy" ADD COLUMN "default_model" text;