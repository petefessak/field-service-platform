-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "directorOfOperationsId" TEXT;

-- AddForeignKey
ALTER TABLE "Site" ADD CONSTRAINT "Site_directorOfOperationsId_fkey" FOREIGN KEY ("directorOfOperationsId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

