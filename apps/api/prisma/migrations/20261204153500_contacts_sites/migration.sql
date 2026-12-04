-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "isPrimary" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mobile" TEXT,
ADD COLUMN     "notes" TEXT;

-- CreateTable
CREATE TABLE "_ContactSites" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "_ContactSites_AB_unique" ON "_ContactSites"("A", "B");

-- CreateIndex
CREATE INDEX "_ContactSites_B_index" ON "_ContactSites"("B");

-- AddForeignKey
ALTER TABLE "_ContactSites" ADD CONSTRAINT "_ContactSites_A_fkey" FOREIGN KEY ("A") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ContactSites" ADD CONSTRAINT "_ContactSites_B_fkey" FOREIGN KEY ("B") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

