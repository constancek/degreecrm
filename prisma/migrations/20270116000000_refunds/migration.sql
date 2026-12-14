-- AlterTable
ALTER TABLE "InvoicePayment" ADD COLUMN     "refundedCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PaymentCheckout" ADD COLUMN     "paymentIntentId" TEXT;

