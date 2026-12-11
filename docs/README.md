# Documentation

| File                                                             | What it holds                                                             |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [requirements.md](requirements.md)                               | Scope, glossary, functional requirements                                  |
| [adr/](adr/README.md)                                            | Every architecture decision with pros, cons and risks                     |
| [availability-and-assignment.md](availability-and-assignment.md) | Employee status and the auto-assignment algorithm                         |
| [security.md](security.md)                                       | Security baseline and the threat list                                     |
| [design-system.md](design-system.md)                             | Tokens, components and dashboard building blocks                          |
| [tasks.md](tasks.md)                                             | The implementation plan with task status                                  |
| [plans/](plans/m7-statistics-plan.md)                            | Working plans for a block of tasks (state, order, risks)                  |
| [build-guide.md](build-guide.md)                                 | Step-by-step instructions for every task (build it yourself)              |
| [runbook.md](runbook.md)                                         | How to run, test and operate the system                                   |
| [go-live-checklist.md](go-live-checklist.md)                     | Every step before opening to customers, with owner and check              |
| [manual-test-checklist.md](manual-test-checklist.md)             | Click-through test of every feature and failure, with the expected result |
| [handover.md](handover.md)                                       | Start here: what exists, what is open, accepted risks                     |
| [alerts.md](alerts.md)                                           | What each alert means and what to do                                      |
| [vps-guide.md](vps-guide.md)                                     | Running it on the VPS: everyday commands, updates, rollback               |
| [environment.md](environment.md)                                 | Every setting: where it is needed, who rotates it                         |
| [chat-eval.md](chat-eval.md)                                     | Chat assistant evaluation set and its recorded results                    |
| [performance/audit.md](performance/audit.md)                     | Performance audit: method, measurements, findings by severity             |
| [performance/results.md](performance/results.md)                 | Before/after table of measured performance metrics                        |
| [history.md](history.md)                                         | Dated log of what changed and why                                         |

Rule: any pull request that changes a decision updates the matching ADR and `history.md`.
