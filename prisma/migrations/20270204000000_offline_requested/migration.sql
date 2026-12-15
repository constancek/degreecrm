-- The customer's "I'll pay another way" on an invoice.
ALTER TABLE "Invoice" ADD COLUMN "offlineNote" TEXT NOT NULL DEFAULT '', ADD COLUMN "offlineRequestedAt" TIMESTAMP(3);
