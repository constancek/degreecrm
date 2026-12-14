-- CreateTable
CREATE TABLE "_DealToJobLabel" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_DealToJobLabel_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_DealToJobLabel_B_index" ON "_DealToJobLabel"("B");

-- AddForeignKey
ALTER TABLE "_DealToJobLabel" ADD CONSTRAINT "_DealToJobLabel_A_fkey" FOREIGN KEY ("A") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_DealToJobLabel" ADD CONSTRAINT "_DealToJobLabel_B_fkey" FOREIGN KEY ("B") REFERENCES "JobLabel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

