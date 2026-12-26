# Git workflow

* The repository's open GitHub Issues hold the planned work, known limits and technical debt: start or resume work from them.
* Every change reaches `main` through a pull request. It is made on a short-lived branch from `origin/main` named `<author>/<slug>`, where the author is the person or tool that makes it (for example `claude/delete-conversations` or `renovate/...`); a session given a branch name uses it. Several sessions may work at the same time, each on its own branch.
* Before every push the branch is rebased on `origin/main` and passes the pre-push gate ([Quality gate](quality-gate.md#quality-gate)). Push only your own branch; never push to `main`. Only a pull request's own branch is ever force-pushed (`--force-with-lease`), to bring it up to date with `main` when the pull request falls behind it.
* An Issue follows `.github/ISSUE_TEMPLATE/task.md`, filling every section ("None" where nothing applies; no section is deleted), also when it is created through the API, so that it carries what the implementer needs without asking: the rules in force, the decisions taken and how each criterion is proven.
* The pull request title is a [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) subject; the description fills every section of `.github/pull_request_template.md` in the same way and links its Issue with `Closes #N` in its Summary.
* The author checks the CI run on the pull request and fixes a red run on the branch, then stops when CI is green. Do not merge your own pull request, and do not enable auto-merge.
* The ruleset on `main` requires a pull request, the CI jobs as status checks in strict mode (they pass on a branch up to date with `main`) and linear history, and blocks force pushes and deletion.
* The maintainer reviews every pull request and merges it with squash, so each change is one commit on `main` whose subject is the pull request title. Merge commits, rebase merges and auto-merge are disabled; merged branches are deleted.

Why: several sessions, human and coding agents, work at the same time; each pushes only its own branch, every change is tested on top of the latest `main` before it lands, and the maintainer sees every change. The server, not discipline alone, keeps `main` linear and protected.

## Public repository

The repository is public.

* Only project content is committed: secrets stay in `.env` ([Security](../non-functional/security.md)) and in GitHub Actions secrets, and committed files hold no personal or environment-specific details about the people working on it.
* Workflows triggered from forks do not receive secrets, and `pull_request_target` is not used.
* Creating or configuring the GitHub repository, its secrets or rulesets, merging pull requests, and publishing anything outside the repository need the maintainer's explicit confirmation.

Why: anything committed is published for good, history included.
