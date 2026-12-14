-- AlterTable
ALTER TABLE "Deal" ADD COLUMN     "customStageId" TEXT;

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "customStageId" TEXT;

-- CreateTable
CREATE TABLE "PipelineStage" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "board" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "after" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PipelineStage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PipelineStage_companyId_board_idx" ON "PipelineStage"("companyId", "board");

-- CreateIndex
CREATE UNIQUE INDEX "PipelineStage_companyId_board_name_key" ON "PipelineStage"("companyId", "board", "name");

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_customStageId_fkey" FOREIGN KEY ("customStageId") REFERENCES "PipelineStage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_customStageId_fkey" FOREIGN KEY ("customStageId") REFERENCES "PipelineStage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PipelineStage" ADD CONSTRAINT "PipelineStage_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

