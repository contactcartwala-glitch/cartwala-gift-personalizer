CREATE TABLE "SavedPrintOrder" (
  "shop" TEXT NOT NULL, "orderId" TEXT NOT NULL, "number" TEXT NOT NULL, "lines" JSONB NOT NULL,
  CONSTRAINT "SavedPrintOrder_pkey" PRIMARY KEY ("shop","orderId")
);
CREATE UNIQUE INDEX "SavedPrintOrder_shop_number_key" ON "SavedPrintOrder" ("shop","number");
ALTER TABLE "SavedPrintOrder" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "SavedPrintOrder" FROM anon, authenticated;