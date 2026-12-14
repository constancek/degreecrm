-- CreateTable
CREATE TABLE "CustomerPortal" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastViewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerPortal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustomerPortal_token_key" ON "CustomerPortal"("token");

-- CreateIndex
CREATE INDEX "CustomerPortal_customerId_companyId_idx" ON "CustomerPortal"("customerId", "companyId");

-- AddForeignKey
ALTER TABLE "CustomerPortal" ADD CONSTRAINT "CustomerPortal_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPortal" ADD CONSTRAINT "CustomerPortal_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

