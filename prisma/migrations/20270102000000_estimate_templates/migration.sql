-- CreateTable
CREATE TABLE "EstimateTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT '',
    "trade" "Trade" NOT NULL,
    "data" JSONB NOT NULL,
    "createdByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EstimateTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EstimateTemplate_category_idx" ON "EstimateTemplate"("category");

-- CreateIndex
CREATE UNIQUE INDEX "EstimateTemplate_name_key" ON "EstimateTemplate"("name");

