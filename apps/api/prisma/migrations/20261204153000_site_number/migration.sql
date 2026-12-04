-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "siteNumber" VARCHAR(50);

-- CreateIndex
CREATE UNIQUE INDEX "Site_accountId_siteNumber_key" ON "Site"("accountId", "siteNumber");

