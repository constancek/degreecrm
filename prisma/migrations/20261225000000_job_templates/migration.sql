-- AlterTable
ALTER TABLE "ChecklistTemplate" ADD COLUMN     "jobNotes" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "jobTitle" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "materialsBudgetCents" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "_ChecklistTemplateToJobLabel" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ChecklistTemplateToJobLabel_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_ChecklistTemplateToJobLabel_B_index" ON "_ChecklistTemplateToJobLabel"("B");

-- AddForeignKey
ALTER TABLE "_ChecklistTemplateToJobLabel" ADD CONSTRAINT "_ChecklistTemplateToJobLabel_A_fkey" FOREIGN KEY ("A") REFERENCES "ChecklistTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ChecklistTemplateToJobLabel" ADD CONSTRAINT "_ChecklistTemplateToJobLabel_B_fkey" FOREIGN KEY ("B") REFERENCES "JobLabel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

