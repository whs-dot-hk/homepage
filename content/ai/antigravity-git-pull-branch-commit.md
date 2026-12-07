+++
title = "How to Pull main or master and Commit to a New Branch in Google Antigravity"
description = "Step-by-step workflow for syncing your default branch (main or master) before starting each feature, creating an isolated branch or worktree, reviewing diffs, and committing in the Google Antigravity app."
date = 2026-12-07T05:05:00Z
updated = 2026-12-07T05:05:00Z
template = "article.html"

[taxonomies]
collections = ["Article"]

[extra]
category = "AI"
category_slug = "ai"
poster = "/media/antigravity-git-pull-branch-commit/02-overview-terminal-panel.png"
+++

When you build features with an AI coding agent in **Google Antigravity**, starting from a stale local branch—or letting agent edits land directly on `main` or `master`—quickly leads to merge conflicts and messy history. A clean habit is to **pull the latest default branch before every new feature**, spin up a dedicated feature branch (or isolated **New Worktree**), and then review, stage, and commit your changes there.

This walkthrough covers the full workflow in the **Google Antigravity** desktop app using its **Chat Canvas**, **Overview / Side Panel** (**Terminal** and **Review**), and built-in **Commit** dialog (click any screenshot to zoom in):

1. Checking whether your repository uses `main` or `master` and pulling the latest commits
2. Creating a new feature branch (or **New Worktree**) from `main` / `master`
3. Inspecting and staging diffs in the **Review** pane
4. Committing to the new branch and pushing to `origin`

---

## 1. Switch to `main` (or `master`) and pull the latest changes

Before starting a new conversation or writing code, make sure your local default branch is up to date with the remote repository.

- **Modern repositories** usually name their default branch `main`.
- **Older repositories** often use `master`.

In the Antigravity app, open **Terminal** from the **Overview** panel on the right (or from a new side-panel tab):

![Google Antigravity Overview panel showing Review, Files, Terminal, Plugins, and Artifacts](/media/antigravity-git-pull-branch-commit/02-overview-terminal-panel.png)

Check which default branch your repository uses:

```bash
git branch -a
```

Then switch to it and pull the latest commits:

```bash
# If your default branch is main:
git checkout main
git pull origin main

# If your default branch is master:
git checkout master
git pull origin master
```

You can also ask the Antigravity agent directly in the **Chat Canvas**:

> *"Switch to `main` (or `master`), run `git pull`, and confirm my working tree is clean before we start."*

> **Tip:** If you have uncommitted local work when switching branches, stash it first with `git stash` (or commit it to a temporary branch) so `git pull` can fast-forward cleanly.

---

## 2. Create a new branch (or New Worktree) from `main` / `master`

Once `main` or `master` is synced, isolate your new feature on its own branch. Antigravity gives you two ways to do this:

### Option A: Use the composer's Worktree & Branch selector
In the new-conversation composer, you can switch between **Local** and **New Worktree** and pick the base branch (`main` or `master`) directly from the branch dropdown. Choosing **New Worktree** gives the agent an isolated Git worktree and branch so parallel tasks never collide.

![Google Antigravity composer showing Local vs New Worktree and main branch selector](/media/antigravity-git-pull-branch-commit/01-composer-branch-selector.png)

### Option B: Create a branch in the Terminal (or via prompt)
If you are working in **Local** mode, open the **Terminal** tab in the side panel and run:

```bash
git checkout -b feature/add-get-bookmark
```

Or with modern Git syntax (`Git 2.23+`):

```bash
git switch -c feature/add-get-bookmark
```

You can also instruct the agent in the **Chat Canvas**:

> *"Create a new branch `feature/add-get-bookmark` from `main` and implement the endpoint."*

---

## 3. Review diffs and stage your changes

As the agent modifies files, the chat canvas displays a summary (for example, `2 files changed +24 -0`) with a **Review** button, and the side panel gives you one-click access to **Review**, **Open File**, **Terminal**, **Browser**, and **Artifacts**.

![Google Antigravity split-pane workspace with Review and Terminal in the side panel](/media/antigravity-git-pull-branch-commit/03-side-panel-review-terminal.png)

Click **Review** to open the **Review** pane:

1. Use the filter dropdown (`Uncommitted`, `Agent Edits`, or `Branch`) to focus on the changes you want to inspect.
2. Inspect the inline diff for each modified file.
3. Stage the files you want to include under **Staged Changes** (keeping any unrelated edits in **Changes** unstaged).

![Google Antigravity Review pane showing Uncommitted filter, Staged Changes, and the Commit button](/media/antigravity-git-pull-branch-commit/04-review-changes-pane.png)

---

## 4. Commit to the new branch and push to `origin`

Once your staged changes look right, click the blue **Commit** button in the top-right of the **Review** pane.

Antigravity opens the **Commit** dialog showing the exact target branch (for example, `Commit 1 file change to add-get-bookmark +10 -0`), an optional **Include unstaged changes** checkbox, and a commit message box where you can write your own message or leave it empty to let Antigravity auto-generate one from the diff:

![Google Antigravity Commit dialog committing staged changes to the feature branch](/media/antigravity-git-pull-branch-commit/05-commit-to-new-branch.png)

Click **Commit** (or press `Enter`) to create the commit on your feature branch.

Finally, push the new branch to your remote repository from the **Terminal** tab (or ask the agent to push it):

```bash
git push -u origin add-get-bookmark
```

Using `-u` (`--set-upstream`) links your local branch to `origin/add-get-bookmark`, so subsequent pushes only need `git push` and your branch is ready for a Pull Request.

---

## Quick Reference Cheat Sheet

| Step | Terminal Command | Antigravity UI |
| :--- | :--- | :--- |
| **1. Sync default branch** | `git checkout main && git pull origin main` *(or `master`)* | **Overview → Terminal** (or ask the agent to pull `main` / `master`) |
| **2. Create feature branch** | `git checkout -b <branch>` *(or `git switch -c <branch>`)* | Composer **Local / New Worktree** + **main** branch selector |
| **3. Review & stage** | `git status` / `git add <file>` | **Review** pane → **Uncommitted** → stage files under **Staged Changes** |
| **4. Commit & push** | `git commit -m "..." && git push -u origin <branch>` | Click **Commit** → enter message (or auto-generate) → **Commit** |
