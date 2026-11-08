# ADR-010: Read-only AI assistant grounded in the catalog

- **Status:** Accepted, 2026-10-28. Supersedes the earlier idea of an AI that creates requests and sends payment links.
- **Decision:** For each question the backend retrieves relevant services, prices, requirements and branch info from the database and gives them to the model, which must answer only from that data. It has no write tools. Output may link to a service page. Rate limits per IP and session, input length cap, output token cap. Conversations are stored without personal identifiers for evaluation, with a short retention period.
- **Pros:** the AI cannot change orders or money; prompt injection has a small blast radius; answers stay correct when prices change.
- **Cons:** it cannot book for the client; wrong answers are still possible; each message costs money.
- **What can go wrong:** invented fees or requirements. Mitigation: answer only from catalog data, say when unsure and point to a branch, run an evaluation set of real questions before every prompt change (T6.5).
