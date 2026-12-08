# Documentation

| File                                                             | What it holds                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------------ |
| [requirements.md](requirements.md)                               | Scope, glossary, functional requirements                     |
| [adr/](adr/README.md)                                            | Every architecture decision with pros, cons and risks        |
| [availability-and-assignment.md](availability-and-assignment.md) | Employee status and the auto-assignment algorithm            |
| [security.md](security.md)                                       | Security baseline and the threat list                        |
| [design-system.md](design-system.md)                             | Tokens, components and dashboard building blocks             |
| [tasks.md](tasks.md)                                             | The implementation plan with task status                     |
| [plans/](plans/m7-statistics-plan.md)                            | Working plans for a block of tasks (state, order, risks)     |
| [build-guide.md](build-guide.md)                                 | Step-by-step instructions for every task (build it yourself) |
| [runbook.md](runbook.md)                                         | How to run, test and operate the system                      |
| [chat-eval.md](chat-eval.md)                                     | Chat assistant evaluation set and its recorded results       |
| [history.md](history.md)                                         | Dated log of what changed and why                            |

Rule: any pull request that changes a decision updates the matching ADR and `history.md`.
