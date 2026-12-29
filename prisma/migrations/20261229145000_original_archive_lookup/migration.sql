CREATE TABLE "OriginalArchiveIndex" (
  "shop" TEXT NOT NULL, "orderId" TEXT NOT NULL, "number" TEXT NOT NULL,
  "archiveIds" TEXT[] NOT NULL,
  CONSTRAINT "OriginalArchiveIndex_pkey" PRIMARY KEY ("shop", "orderId")
);
CREATE UNIQUE INDEX "OriginalArchiveIndex_shop_number_key" ON "OriginalArchiveIndex" ("shop","number");
ALTER TABLE "OriginalArchiveIndex" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "OriginalArchiveIndex" FROM anon, authenticated;
