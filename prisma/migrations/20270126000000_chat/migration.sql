-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "companyId" TEXT;

-- CreateTable
CREATE TABLE "ChatRead" (
    "customerId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatRead_pkey" PRIMARY KEY ("customerId","companyId")
);

-- CreateIndex
CREATE INDEX "Message_companyId_customerId_createdAt_idx" ON "Message"("companyId", "customerId", "createdAt");

