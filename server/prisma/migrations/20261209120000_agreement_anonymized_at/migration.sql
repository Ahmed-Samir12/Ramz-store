-- T8.4, ADR-055 (plan decision Q15): monthly package agreements lose their customer data 24 months after they end,
-- like tickets, or earlier on a customer's request. Additive (expand/contract, ADR-050).
ALTER TABLE "monthly_package_agreements" ADD COLUMN "anonymized_at" TIMESTAMPTZ(3);
