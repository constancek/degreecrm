-- What was last sent to Admin Kathy (the books).
CREATE TABLE "BooksSync" (
    "ref" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "hash" TEXT NOT NULL DEFAULT '',
    "syncedAt" TIMESTAMP(3),
    "error" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BooksSync_pkey" PRIMARY KEY ("ref")
);
CREATE INDEX "BooksSync_companyId_error_idx" ON "BooksSync"("companyId", "error");
