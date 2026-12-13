CREATE TABLE "film_piece" (
	"chat_id" text NOT NULL,
	"piece" text NOT NULL,
	"type" text NOT NULL,
	"gzip" boolean NOT NULL,
	"data" "bytea" NOT NULL,
	CONSTRAINT "film_piece_chat_id_piece_pk" PRIMARY KEY("chat_id","piece")
);
--> statement-breakpoint
ALTER TABLE "film_piece" ADD CONSTRAINT "film_piece_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;