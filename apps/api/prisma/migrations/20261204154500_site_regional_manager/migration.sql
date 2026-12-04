-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "regionalManagerId" TEXT;

-- AddForeignKey
ALTER TABLE "Site" ADD CONSTRAINT "Site_regionalManagerId_fkey" FOREIGN KEY ("regionalManagerId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

