-- AlterEnum
ALTER TYPE "WorkerKind" ADD VALUE 'employee';

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "laborBurdenBps" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "WorkEntry" ADD COLUMN     "burdenBps" INTEGER NOT NULL DEFAULT 0;
