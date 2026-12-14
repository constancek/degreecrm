-- CreateTable
CREATE TABLE "_JobLabelToLead" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_JobLabelToLead_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_JobLabelToLead_B_index" ON "_JobLabelToLead"("B");

-- AddForeignKey
ALTER TABLE "_JobLabelToLead" ADD CONSTRAINT "_JobLabelToLead_A_fkey" FOREIGN KEY ("A") REFERENCES "JobLabel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_JobLabelToLead" ADD CONSTRAINT "_JobLabelToLead_B_fkey" FOREIGN KEY ("B") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

