-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "aboutPhotoPath" TEXT,
ADD COLUMN     "brandVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "docStyle" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "heroPath" TEXT,
ADD COLUMN     "proposalPage" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "reviewUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "socials" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "website" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "countersign" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "countersignName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "countersignUserId" TEXT,
ADD COLUMN     "countersignedAt" TIMESTAMP(3),
ADD COLUMN     "videoUrl" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "CompanyDocument" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "blobPath" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CompanyDocument_companyId_category_idx" ON "CompanyDocument"("companyId", "category");

-- AddForeignKey
ALTER TABLE "CompanyDocument" ADD CONSTRAINT "CompanyDocument_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
