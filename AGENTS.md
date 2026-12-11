# Instructions for AI assistants

Read this before changing anything. It applies to every team member's AI tool.

## Scope

- Work only on the requirement IDs in the member's Jira task (project GPS). Ask for the task if you do not have it.
- Milestone 1 (done) was the NestJS backend, MongoDB/Mongoose, REST APIs and Swagger.
- Milestone 2 (due 11 Dec 2026, feature freeze 9 Dec) is the Next.js frontend in `frontend/`, integrated with that backend (Jira epic GPS-52, one task per member: GPS-53 to GPS-60). Each member builds the pages for the requirements in their task, mandatory first, then the Bonus requirements listed in that task. A small backend change is allowed when a page needs it and it stays in the member's own module.
- Do not invent business rules. If something is unspecified, say so and ask.

## Sources, in order of authority

1. `docs/Official_Requirements.xlsx`: each requirement's behavior and acceptance criteria.
2. `docs/Official_Project_Specification.pdf`: architecture, endpoints and project rules.
3. The member's Jira task: ownership, branch and coordination.
4. `docs/api/API-CONTRACTS.md`: agreed team contracts.

## Authentication

Member 1 owns authentication. Do not create another auth system, user schema or guards, and do not copy code from the auth branch. Use the decorators and ownership helpers described in the contract.

In the frontend, use what the base provides: `apiFetch` (Client Components), `serverFetch` (Server Components), `publicFetch` (public ISR pages), `useAuth`, `useRequireAuth` and `requireUser`. Never store tokens in JavaScript; the httpOnly cookies are sent for you.

## Frontend

- Read `frontend/README.md` first: setup, how to call the API, the route map and who owns each route.
- Put pages under your routes and components in `components/<module>/`. Do not edit another member's pages. The base files (`app/layout.tsx`, `middleware.ts`, `lib/api/*`, `lib/auth/*`, `components/layout/*`) belong to Member 1: ask before changing them, for example to add a menu link.
- Use the shared components in `components/shared` (see `SHARED-COMPONENTS.md`) and `components/ui` (shadcn) instead of making your own copies.
- Follow `docs/DESIGN.md` when you build or style a page: theme tokens only, layout and spacing, every page's states, focus and motion, and what not to change.
- Choose each page's rendering as in the specification's section 9 (static, ISR, Dynamic SSR, Client Components) and explain the choice in the pull request.
- Every page needs loading, error and empty states, field errors from the API, and a confirmation before a delete or cancel (GEN-02 to GEN-05). Validation in the browser never replaces the backend's.
- Before a pull request, run `npm run typecheck`, `npm run lint` and `npm run build` in `frontend/`.

## Shared code

- Follow the error, validation and pagination conventions in the contract.
- Do not duplicate controllers on a shared route prefix. Declare static routes before `:id` routes.
- Document every endpoint, DTO, response and important error in Swagger.
- Do not change another member's module. Before changing a shared file (`app.module.ts`, `main.ts`, either `package.json`), tell the member first.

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
