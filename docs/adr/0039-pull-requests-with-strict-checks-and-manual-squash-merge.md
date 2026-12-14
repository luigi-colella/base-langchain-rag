---
status: accepted
date: 2026-12-13
decision-makers: project maintainer
---

# Pull requests with strict checks and a manual squash merge

## Context and Problem Statement

[ADR-0027](0027-direct-pushes-to-main-without-a-ruleset.md) sends every change straight to `main`, without a ruleset, and relies on one writer following a local workflow. The project is now worked on by several coding-agent sessions at the same time: on a developer machine, in cloud sessions and in CI. With direct pushes, each session races the others to `main` and re-runs the full pre-push gate after every lost race, a change that fails only in CI is already on `main` and blocks every session until it is fixed, and some cloud agent environments may push only to a branch assigned to the session, never to `main`. How do changes from parallel sessions reach `main`?

## Decision Drivers

* Several sessions can work at the same time without waiting for each other.
* `main` stays releasable: a change is tested on top of the latest `main` before it lands there.
* The maintainer sees every change before it lands.
* History on `main` stays linear, with one Conventional Commits commit per change.
* Low overhead: no extra service and no repository transfer.
* The code is public: no secret or private data may ever be committed.

## Considered Options

* Pull requests, a ruleset with strict required checks and a manual squash merge by the maintainer
* Direct pushes to `main` without a ruleset (ADR-0027)
* Pull requests through GitHub's native merge queue
* Pull requests through a third-party merge queue
* Pull requests with auto-merge

## Decision Outcome

Chosen option: "Pull requests, a ruleset with strict required checks and a manual squash merge by the maintainer", because it lets sessions work in parallel on their own branches, tests every change on top of the latest `main` before it lands, keeps the maintainer's review on every change, and needs only repository settings.

* Workflow: every change is made on a short-lived branch named `<author>/<slug>`, where the author is the person or tool that makes it (for example `claude/delete-conversations` or `renovate/...`); a session that is given a branch name uses that name. The branch is rebased on `origin/main`, passes the pre-push gate ([ADR-0037](0037-quality-gates-with-screenshot-tests-of-the-ui.md)) and is pushed. A pull request to `main` is opened with a Conventional Commits title and links its Issue with `Closes #N`.
* The GitHub Actions CI workflow runs on every pull request to `main` and on every push to `main`. Its jobs are required status checks in strict mode: a pull request can be merged only when they pass on a branch that is up to date with `main`. A pull request that falls behind is rebased and force-pushed by its author; only that pull request's own branch is ever force-pushed.
* The maintainer reviews each pull request and merges it with squash, so each change becomes one commit on `main` whose subject is the pull request title. Merge commits, rebase merges and auto-merge are disabled; merged branches are deleted.
* A ruleset on `main` requires a pull request, the required status checks in strict mode and linear history, and blocks force pushes and deletion.
* Unchanged from ADR-0027: GitHub secret scanning push protection stays enabled; secrets live in GitHub Actions secrets, workflows triggered from forks do not receive them, and `pull_request_target` is not used; the repository stays public.

### Consequences

* Good, because sessions no longer race for `main`: each pushes only its own branch.
* Good, because a change that fails in CI never reaches `main`.
* Good, because the server, not discipline alone, keeps `main` linear and protects it from force pushes and deletion.
* Good, because the pull request title becomes the commit subject on `main`, so history keeps one Conventional Commits commit per change.
* Bad, because pull requests merge one at a time: after each merge, every other open pull request must be updated and its CI runs again.
* Bad, because the maintainer's review is the throughput limit: work that is ready waits until it is merged.
* Bad, because squashing drops the individual commits of a branch from `main`; they stay on the pull request.

### Confirmation

The repository settings show a ruleset on `main` with the rules above, squash merging as the only merge method, auto-merge disabled and secret scanning push protection enabled. A direct push to `main` is rejected. A pull request runs CI and cannot be merged while a required check fails or while its branch is behind `main`. `git log --merges main` is empty.

## Pros and Cons of the Options

### Direct pushes to `main` without a ruleset (ADR-0027)

* Good, because a change reaches `main` in one step, with no repository configuration.
* Bad, because parallel sessions race for `main` and re-run the gate after every lost race.
* Bad, because a change that fails only in CI is already on `main` and blocks every session.
* Bad, because sessions that may push only to an assigned branch cannot follow it.

### Pull requests through GitHub's native merge queue

* Good, because the queue tests waiting pull requests together on top of `main` and merges them without manual updates.
* Bad, because merge queues are available only in repositories owned by an organization; this repository is owned by a personal account and would have to be transferred.
* Bad, because the number of parallel sessions today does not need it.

### Pull requests through a third-party merge queue

* Good, because it gives queue behaviour without transferring the repository.
* Bad, because it adds an external service and a GitHub App with write access to the repository.
* Bad, because the number of parallel sessions today does not need it.

### Pull requests with auto-merge

* Good, because a pull request lands as soon as its checks pass, without anyone clicking merge.
* Bad, because changes would land on `main` without the maintainer's review.

## More Information

* Supersedes [ADR-0027](0027-direct-pushes-to-main-without-a-ruleset.md).
* Rulesets: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets
* Strict and loose required status checks: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches
* Merge methods: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github
* Merge queue availability: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue
* Auto-merge: https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/automatically-merging-a-pull-request
* Author-prefixed branch names, as used by Renovate (`branchPrefix`, default `renovate/`): https://docs.renovatebot.com/configuration-options/#branchprefix
* Conventional Commits: https://www.conventionalcommits.org/en/v1.0.0/
