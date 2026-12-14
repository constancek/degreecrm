-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "payments" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "payOptions" JSONB,
ADD COLUMN     "quoteId" TEXT;

-- AlterTable
ALTER TABLE "InvoicePayment" ADD COLUMN     "checkoutId" TEXT,
ADD COLUMN     "feeCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "payOptions" JSONB;

-- CreateTable
CREATE TABLE "PaymentCheckout" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'open',
    "paymentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentCheckout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentCheckout_sessionId_key" ON "PaymentCheckout"("sessionId");

-- CreateIndex
CREATE INDEX "PaymentCheckout_invoiceId_createdAt_idx" ON "PaymentCheckout"("invoiceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InvoicePayment_checkoutId_key" ON "InvoicePayment"("checkoutId");

-- AddForeignKey
ALTER TABLE "PaymentCheckout" ADD CONSTRAINT "PaymentCheckout_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

