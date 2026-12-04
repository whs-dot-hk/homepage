+++
title = "How to Download, Install, and Use Google Antigravity (Step-by-Step Guide)"
description = "A complete step-by-step guide to downloading, installing, signing into, and using Google Antigravity across the Desktop App, IDE, and CLI with real screenshots."
date = 2026-12-04T06:15:00Z
updated = 2026-12-04T06:15:00Z
template = "article.html"

[taxonomies]
collections = ["Article"]

[extra]
category = "AI"
category_slug = "ai"
poster = "/media/google-antigravity-guide/download-portal.png"
+++

Google Antigravity is an AI-first development platform built around autonomous agents, interactive artifact review, and multi-surface workflows. Whether you prefer a standalone desktop command center (**Antigravity App**), an integrated code editor (**Antigravity IDE** or IDE extensions), or a terminal-first workflow (**Antigravity CLI**, `agy`), you can get up and running in a few minutes.

This guide walks through downloading, installing, authenticating, and using Google Antigravity step by step.

---

## Step 1: Download Google Antigravity

Head to the official download portal at **[antigravity.google/download](https://antigravity.google/download)** and select your operating system (**macOS**, **Windows**, **Linux**, or **Googlebook**).

![Google Antigravity Download Portal](/media/google-antigravity-guide/download-portal.png)

Depending on how you want to work, choose one of the following surfaces:

### 1. Antigravity App (Desktop)
- **macOS (Ventura 13+):** Download `Antigravity.dmg` for **Apple Silicon** or **Intel**.
- **Windows (10 64-bit / 11):** Download `Antigravity-x64.exe` or `Antigravity-arm64.exe`.
- **Linux (`glibc >= 2.28`, `glibcxx >= 3.4.25`):** Download `Antigravity.tar.gz` for **x64** or **ARM64**.
- **Googlebook OS:** Pre-installed on Googlebooks; update or reinstall via Google Play.

### 2. Antigravity CLI (`agy`)
If you prefer working directly in your terminal, install the `agy` binary with the official install script:

**macOS / Linux / Googlebook:**
```bash
curl -fsSL https://antigravity.google/cli/install.sh | bash
```

**Windows (PowerShell):**
```powershell
irm https://antigravity.google/cli/install.ps1 | iex
```

**Windows (CMD):**
```cmd
curl -fsSL https://antigravity.google/cli/install.cmd -o install.cmd && install.cmd && del install.cmd
```

### 3. Antigravity IDE & Extensions
You can download the standalone **Antigravity IDE** from [antigravity.google/download](https://antigravity.google/download#antigravity-ide), or install the official **Google Antigravity** extension directly inside **VS Code** (1.90+), **Visual Studio** (2026 / 17.8+), **JetBrains IDEs** (2026.2.1+), **Android Studio**, **Zed** (0.140.0+), **Xcode** (27 beta 6+), or **Eclipse** (2026-06+).

---

## Step 2: Install Antigravity

- **macOS:** Open `Antigravity.dmg` and drag **Antigravity** into your **Applications** folder. If upgrading, choose **Replace** when prompted.
- **Windows:** Run the `.exe` installer and follow the setup wizard.
- **Linux:** Extract the tarball (which unpacks to `Antigravity-x64/` or `Antigravity-arm64/` containing the `antigravity` executable, `resources/`, and `locales/`) and launch it:
  ```bash
  tar -xzf Antigravity.tar.gz
  cd Antigravity-arm64   # or Antigravity-x64
  ./antigravity
  ```
- **CLI (`agy`):** Open a new terminal window and verify the installation:
  ```bash
  agy --version
  ```

---

## Step 3: Sign In and Complete First-Launch Setup

Launch **Antigravity** from your applications menu (or run `agy` in your terminal).

1. **Authenticate:** Sign in with your personal Google Account (`@gmail.com`) via your browser, or choose **Use Business Account** for Gemini Enterprise / Google Cloud projects. Authentication is shared locally across Antigravity surfaces.
2. **Choose Your Role:** On first launch (`v2.30.0+`), Antigravity asks what best describes your work—**Software Engineering**, **Knowledge Work**, **Data & Analytics**, **Science**, **Design**, or **Other**.

![First-launch role selection screen in Antigravity App](/media/google-antigravity-guide/onboarding-role-selection.png)

3. **Review Starter Suggestions:** After confirming the **Terms & Data Use** notice, Antigravity displays your Home message box with optional starter prompts tailored to your selection. Selecting **Software Engineering** also offers migration from Claude Code, Codex, Cursor, or Gemini CLI.

![Home message box in Antigravity App with starter prompts](/media/google-antigravity-guide/onboarding-starter-suggestions.png)

---

## Step 4: Use the Antigravity App Workspace

To start working on a codebase in the **Antigravity App**:

1. Click **New Project** (folder with a plus icon) in the left sidebar and select your project folder.
2. Use the prompt box at the bottom to describe your task:
   - Type **`@`** to mention specific files, folders, previous conversations, terminal sessions, rules, or MCP tools.
   - Type **`/`** to invoke slash commands for structured workflows.
   - Select your preferred **Model** (for example, `Gemini 4 Neon (Medium)` or `Gemini 4 Argon (Medium)`) and **Execution Policy** in the prompt bar.
3. Monitor progress in the **Overview** panel on the right, where you can inspect **Review** diffs, **Files**, **Terminal** output, **Plugins**, and generated **Artifacts** (such as **Implementation Plan** and **Walkthrough**).

![Antigravity App workspace showing implementation plan, walkthrough, and overview panel](/media/google-antigravity-guide/overview-panel.png)

---

## Step 5: Use Antigravity IDE

If you prefer an integrated code editor, **Antigravity IDE** combines a VS Code–based editing experience with the **Agent** side panel:

![Antigravity IDE with the Agent side panel open on the right](/media/google-antigravity-guide/editor-open-agent-manager.png)

Key shortcuts and modes:
- **Open / Focus Agent Panel:** Press `Cmd + L` (macOS) or `Ctrl + L` (Windows/Linux). If you have code selected, those lines are attached as context.
- **New Conversation:** Press `Cmd + Shift + L` (`Ctrl + Shift + L`).
- **Inline Command:** Press `Cmd + I` (`Ctrl + I`) inside the editor to refactor selected code or generate code at the cursor.
- **Antigravity Tab:** Press `Tab` to accept context-aware autocomplete suggestions, multi-line Supercomplete diffs, or automatic imports (`Esc` to dismiss).

---

## Step 6: Use the Antigravity CLI (`agy`)

For fast terminal workflows, navigate to any repository and run:

```bash
cd /path/to/your/project
agy
```

Useful CLI commands and shortcuts:
- `agy -p "your prompt"` — Run a single non-interactive prompt.
- `/help` — List all TUI slash commands.
- `/agents` — Switch between active background subagents.
- `/usage` — Check current model credit consumption and quota limits.
- `Ctrl + R` — Open the **Artifact Review** screen to inspect plans and diffs.
- `Ctrl + D` (or `/exit`) — Exit the CLI session.

---

## Next Steps

- Explore the full documentation at **[antigravity.google/docs/getting-started](https://antigravity.google/docs/getting-started)**.
- Customize project-specific rules, skills, and MCP servers inside your repository's `.agents/` directory.
