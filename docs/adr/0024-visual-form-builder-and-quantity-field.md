# ADR-024: Visual form builder and the system-managed `quantity` field

- **Status:** Accepted, 2026-11-27. Your decisions (review of the plan). Covers the admin Service Editor (T2.2) and prepares T2.3 and T2.5.
- **Context:** The admin edited the customer booking form as a JSON textarea. The JSON had to be written by hand (ASCII field names, per-type rules), mistakes came back as paths such as `formSchema.fields.0.label`, and nothing protected a field's `name` even though tickets will store answers under it (T2.5). `quantity` was only a comment in the seed file ("assumption"). Nothing yet reads the form for customers: the booking page, `DynamicForm` and ticket creation are not built (T2.3 to T2.5).

## What stays the same

The JSON shape (`{ fields: [...] }`), the API contract, the database (no migration) and the server schema `shared/form-schema.js`, which is still the only real validator. Everything the builder checks in the browser is a convenience; the server repeats it.

## Decisions

### 1. A client-only builder on top of the existing JSON

- **Decision:** the editor keeps a list of field states and builds the JSON only when saving (`client/src/lib/formBuilder.js`, `FormBuilder.jsx`, `FieldEditor.jsx`). The JSON textarea is removed. The five types, the limits (20 fields, 8000 characters) and the credential guard are unchanged.
- **Pros:** no API or database change; old saved forms load; the builder cannot produce a shape the server did not already accept.
- **Cons:** the rules exist twice (client messages, server rules). `test/form-builder.contract.test.js` loads the builder file in the server tests and checks its output, and every seed form's round trip, against the real schema, so they cannot drift silently.
- **What can go wrong:** someone changes a limit on the server and not in `formBuilder.js`. The contract test catches the shape, not every limit: keep the constants next to each other (the comment says so).

### 2. Stable internal names, generated once

- **Decision:** a new field gets the name `f` + 6 random base-36 characters from `crypto.getRandomValues` (never `Math.random`), checked against the names already in the form. It is never shown as an input and never regenerated: editing the label, reordering or saving does not change it. The field type of a saved field is locked in the editor.
- **Why random and not `field_2`:** a counter can reuse a number after a deletion, so an old name could mean something different. Labels are Arabic and the name rule is ASCII, so a name cannot be derived from the label.
- **Server side (new):** a name that exists in the stored form must keep its type (`field_type_changed`). Removing a field is allowed, as is relabelling it (tickets keep their own snapshot, see T2.5 below).
- **What the server cannot enforce:** a rename. "`f1` became `f2`" looks exactly like "`f1` removed, `f2` added", and nothing records retired names. Reusing a deleted name for something else is therefore possible for a modified admin client. It is an admin-trust risk; the ticket snapshot (T2.5) is what makes it harmless for history. Refusing the removal of a field once the service has tickets was considered and rejected: it blocks legitimate edits and needs the tickets table.
- **Cons:** an option has no identifier, so renaming an option leaves old tickets holding the old text. That is fine because tickets store the chosen text.

### 3. A row lock when a service is updated

- **Decision:** `updateService` runs `SELECT id FROM services WHERE id = $1 FOR UPDATE` (tagged template, parameterized) before it reads the stored row. The rules below read that row; without the lock two admins could both pass their check against the same old state.
- **Shown by a test:** two parallel updates (one makes the service PER_UNIT and brings the quantity field, the other edits the form). Without the lock the service ended PER_UNIT with no quantity field in the first round; with it, every round is consistent (`catalog-admin.rules.int.test.js`).
- **Pros:** the rules mean something; it is an admin-only, low-traffic table.
- **Cons:** it serializes edits of one service; a long transaction would block the other admin (the transaction is a few queries). This is a different case from the branch lock in ADR-023 (decision 7): there the lock protects code that does not exist yet; here the code that needs the lock is in the same transaction.
- **Alternative rejected:** a version column (a migration, and the client would need to send it).

### 4. `quantity` is a system field

Confirmed business rule: `quantity` is the number of units the customer asks for, used for PER_UNIT pricing.

| Price model    | The form                                                                                                            | The ticket                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| PER_UNIT       | Exactly one field named `quantity`: a number, required, `min >= 1`. Added automatically, first in the list, locked. | quantity = the customer's answer                                  |
| FIXED, MONTHLY | The name `quantity` is reserved: a form may not use it.                                                             | quantity is always 1 (the database already requires it for FIXED) |

- **Server errors:** `quantity_field_required`, `quantity_field_invalid`, `quantity_field_not_allowed`.
- **What the admin may change on the quantity field:** the label, the maximum and its position. The name, the type, `required` and `min >= 1` are locked, and it cannot be deleted while the price is per unit.
- **Switching the price model:** to PER_UNIT adds the field; away from PER_UNIT removes it, with a visible message (the builder), and the server refuses a form that keeps it. Old tickets are not affected: they carry their own model, unit price, unit label, quantity and total.
- **Why reserve the name outside PER_UNIT:** a custom "quantity" on a FIXED service would collect a number that does nothing (the database forces quantity 1) and would collide on the name if the service later became PER_UNIT.
- **Number bounds:** the backend still requires `min` and `max`. An empty bound in the builder is written as the system limit (-1,000,000 and 1,000,000); nothing arbitrary is invented and the contract is unchanged. The quantity maximum therefore starts empty (= 1,000,000), which the overflow rule below refuses for any price above about 21 riyals: the admin sees the message and lowers the maximum. This is the price of not inventing a default.
- **Overflow:** `tickets.price_halalas` is a 32-bit integer. At save, the server checks `unit price x quantity maximum` with integers (`totalHalalas` in `shared/money.js`) and answers `total_exceeds_limit` instead of leaving a later booking to fail in the database.
- **Legacy rows:** the rules run on update only when the request touches the price model, the price or the form, using the stored row for what the request leaves out. A rename, a reorder or an on/off switch on an old row that already breaks the rules is never blocked. The dev database and all seed forms were checked first: none breaks the rules.

### 5. A form the builder cannot show is read-only

- **Decision:** a saved form that is not exactly the shape the strict server schema produces (an extra key, an unknown type, a missing bound, a duplicate name) is not converted on a best-effort basis. The editor shows it read-only with an explanation, leaves it alone on save (the PATCH has no `formSchema`) and offers "start a new form" to replace it.
- **Pros:** no silent loss of a key that customers see.
- **Cons:** a legacy service cannot be edited visually without discarding its form.
- **What can go wrong:** the compatibility check (`isBuilderCompatible`) is stricter than the server schema and refuses a valid form. The contract test runs every seed form through both, so this would show up there.

## Requirements recorded for T2.3 and T2.5 (not built here)

1. **The server is the only authority for prices.** The booking body is strict and has no `price` or `total` key. The server reads the unit price, model and label from the service row and computes `total = totalHalalas(unit, quantity)` with integers. A `null` (not a positive integer, or too large) is a 400, never a database error. The database CHECKs already backstop it (`quantity >= 1`, `price = unit x quantity`, FIXED means quantity 1).
2. **Quantity** comes from the answer to the `quantity` field, validated against the stored schema (a positive integer within its bounds). `ticket.quantity` is authoritative; `details` may repeat the same number.
3. **Field snapshot in the ticket.** Store a compact copy of the field definitions (name, label, type, required) beside the submitted values in `tickets.details`. The ticket viewer must use that snapshot, never the service's current form: an old ticket keeps saying "Full name" after the label became "Customer name". `tickets.details` has a 16 KB CHECK; the worst case (20 text fields of 300 Arabic characters plus the snapshot) must be tested in T2.5 before deciding whether a migration is needed.
4. **A required checkbox means "must be ticked".** The T2.3 validator must treat `required: true` on a checkbox as "the value must be true". The preview already shows the marker.
5. **MONTHLY** has no quantity (always 1).

## Deviations from the build guide

1. T2.2 step 3 says the form editor is a JSON textarea; it is a visual builder.
2. T2.2 step 5 says the preview renders the T2.3 `DynamicForm`; that component does not exist yet, so the preview is its own small drawing with a note to share it later.
3. The guide's T2.3 has no quantity rule; the seed treated it as an assumption. It is now a rule (decision 4).
4. A server test imports a client file (`form-builder.contract.test.js`). It is deliberate and limited to one dependency-free file.

## Not done / open

- Ticket creation, the booking form and the ticket viewer (T2.3, T2.5).
- A server check for a silent rename (impossible with this contract, see decision 2).
- Focus handling after adding a field (the new card does not take focus yet).
- Drag and drop (up/down buttons were chosen: no dependency, keyboard and screen-reader friendly, right-to-left safe).
