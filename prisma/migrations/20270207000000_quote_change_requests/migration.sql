-- CreateTable
CREATE TABLE "QuoteChangeRequest" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "request" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reply" TEXT NOT NULL DEFAULT '',
    "afterApproval" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "QuoteChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QuoteChangeRequest_quoteId_createdAt_idx" ON "QuoteChangeRequest"("quoteId", "createdAt");

-- AddForeignKey
ALTER TABLE "QuoteChangeRequest" ADD CONSTRAINT "QuoteChangeRequest_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Requests made before this table existed (they were only activity rows). Ones made before the proposal was
-- approved count as resolved once the proposal is approved; the rest stay pending.
INSERT INTO "QuoteChangeRequest" ("id", "quoteId", "request", "status", "afterApproval", "createdAt", "resolvedAt")
SELECT a."id", a."quoteId", COALESCE(a."data"->>'request', a."body"),
       CASE WHEN q."acceptedAt" IS NOT NULL AND a."createdAt" < q."acceptedAt" THEN 'resolved' ELSE 'pending' END,
       q."acceptedAt" IS NOT NULL AND a."createdAt" >= q."acceptedAt",
       a."createdAt",
       CASE WHEN q."acceptedAt" IS NOT NULL AND a."createdAt" < q."acceptedAt" THEN q."acceptedAt" ELSE NULL END
FROM "Activity" a JOIN "Quote" q ON q."id" = a."quoteId"
WHERE a."type" = 'quote_change_request' AND a."quoteId" IS NOT NULL;
