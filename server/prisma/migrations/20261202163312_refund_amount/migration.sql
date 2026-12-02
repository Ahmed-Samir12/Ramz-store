ALTER TABLE "refunds" ADD COLUMN "amount_halalas" INTEGER;
ALTER TABLE "refunds"
  ADD CONSTRAINT refunds_amount_positive CHECK (amount_halalas IS NULL OR amount_halalas > 0);