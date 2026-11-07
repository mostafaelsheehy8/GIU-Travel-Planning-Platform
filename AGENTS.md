# Instructions for AI assistants

Read this before changing anything. It applies to every team member's AI tool.

## Scope

- Work only on the requirement IDs in the member's Jira task (project GPS). Ask for the task if you do not have it.
- Milestone 1 is the NestJS backend, MongoDB/Mongoose, REST APIs and Swagger. Do not build a frontend or Bonus requirements.
- Do not invent business rules. If something is unspecified, say so and ask.
- Do not write dependent code until the team has closed Jira GPS-51.

## Sources, in order of authority

1. `docs/Official_Requirements.xlsx`: each requirement's behavior and acceptance criteria.
2. `docs/Official_Project_Specification.pdf`: architecture, endpoints and project rules.
3. The member's Jira task: ownership, branch and coordination.
4. `docs/api/API-CONTRACTS.md`: agreed team contracts.

If `docs/api/API-CONTRACTS.md` is not on your branch, the auth work is not merged yet. Read it with:

```bash
git fetch origin
git show origin/feature/ACC-01-user-registration:docs/api/API-CONTRACTS.md
```

## Authentication

Member 1 owns authentication. Do not create another auth system, user schema or guards, and do not copy code from the auth branch. Use the decorators and ownership helpers described in the contract.

## Shared code

- Follow the error, validation and pagination conventions in the contract.
- Do not duplicate controllers on a shared route prefix. Declare static routes before `:id` routes.
- Document every endpoint, DTO, response and important error in Swagger.
- Do not change another member's module. Before changing a shared file (`app.module.ts`, `main.ts`, `package.json`), tell the member first.

## Git

- Use the branch named in the Jira task, created from the latest `develop`.
- Use commit messages like `feat(flights): add round-trip search`, and include requirement IDs.
- Keep each pull request to related changes, targeting `develop`.
- Do not push or merge unless the member asks.
- Never commit `.env` files or secrets, and never ask a member to paste credentials into a chat.

## Working with the member

1. Before coding, give the member a plan: a traceability table for each ID, the schemas and endpoints, what is needed from other members, and anything unclear.
2. Wait for approval, then work in small steps.
3. Run the tests and show the results. Never say a test passed unless you ran it.
4. Finish with the IDs completed, files changed, endpoints, test results and anything missing.
5. Give the member an `AI_PROMPTS.txt` entry with: Date, Student, Tool, Related Requirement, Prompt, How the output was used.

The member is responsible for this code and must be able to explain it. Explain your decisions as you go.
