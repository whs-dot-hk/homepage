+++
title = "How to Set Up MCP Servers in the Google Antigravity App"
description = "Step-by-step guide to adding, configuring, authenticating, and managing Model Context Protocol (MCP) servers in the Google Antigravity desktop app, with real UI screenshots and mcp_config.json examples."
date = 2026-12-08T03:40:00Z
updated = 2026-12-08T03:40:00Z
template = "article.html"

[taxonomies]
collections = ["Article"]

[extra]
category = "AI"
category_slug = "ai"
poster = "/media/antigravity-app-setup-mcp/01-customizations-installed.png"
+++

The **Model Context Protocol (MCP)** lets the **Google Antigravity** desktop app connect to local developer tools, databases, and remote APIs without manually pasting schemas, logs, or API specs into chat. Once an MCP server is connected, Antigravity discovers its tools automatically and can also render interactive **MCP Apps** (`ui://` HTML resources) inline in the conversation or side panel.

This guide walks through setting up MCP servers in the **Google Antigravity App** using both the built-in UI and `mcp_config.json` (click any screenshot to zoom in):

1. Opening **MCP Servers** in the Antigravity App
2. Adding an MCP server from the UI (`+`)
3. Configuring custom local (`stdio`) and remote (**Streamable HTTP**) servers in `mcp_config.json`
4. Completing OAuth authentication for remote servers
5. Managing servers, timeouts, and lazy vs. eager tool loading

---

## 1. Open MCP Servers in the Antigravity App

In the Antigravity App, MCP servers live under the **Installed** tab of the **Customizations** (or **Plugins**) page:

1. Click **Customizations** (or **Plugins**) in the left-hand sidebar.
2. Switch to the **Installed** tab in the top-right toggle.
3. Scroll past **Plugins** and **Skills & Rules** to the **MCP Servers** section.

![Antigravity App Customizations page showing the Installed tab](/media/antigravity-app-setup-mcp/01-customizations-installed.png)

In the **MCP Servers** header, you will also see two quick-action icons on the right:

- **Copy Config File Path** (clipboard icon) — copies the path to your `mcp_config.json` file.
- **Add MCP Server (`+`)** — opens the searchable list of available MCP servers.

---

## 2. Add an MCP Server from the UI

To install a listed MCP server directly from the Antigravity App:

1. Click **Add MCP Server (`+`)** in the **MCP Servers** section header.
2. Search or scroll to find the MCP server you want to connect.
3. Click **Add**.

To manage any configured server later, click **More actions (`⋮`)** next to its entry and choose **Restart**, **Disable**, or **Delete**.

---

## 3. Configure Custom Servers in `mcp_config.json`

For custom local tools or private remote endpoints not listed in the UI, edit `mcp_config.json` directly:

- **Global configuration** (applies to all workspaces): `~/.gemini/config/mcp_config.json`
- **Workspace configuration** (applies only to one project): `<workspace>/.agents/mcp_config.json`
- **Plugin configuration** (active when the plugin is enabled): `<plugin-root>/mcp_config.json`

Antigravity supports two MCP transports:

### Local `stdio` servers

Use `command`, `args`, and optional `env` / `cwd` to spawn a local MCP server process:

```json
{
  "mcpServers": {
    "sqlite-explorer": {
      "command": "node",
      "args": ["/usr/local/bin/sqlite-mcp-server.js"],
      "env": {
        "SQLITE_DB_PATH": "/var/data/app.db"
      }
    }
  }
}
```

### Remote Streamable HTTP servers

Use `serverUrl` (or `url`) and optional `headers` to connect to a remote MCP endpoint:

```json
{
  "mcpServers": {
    "my-remote-server": {
      "serverUrl": "https://api.example.com/mcp/",
      "headers": {
        "Authorization": "Bearer YOUR_API_TOKEN"
      }
    }
  }
}
```

> **Note:** Remote servers must use the **Streamable HTTP** transport (typically `/mcp`). Legacy HTTP+SSE (`httpUrl` / `sseUrl`) is not supported directly—if a server only speaks legacy SSE, wrap it with a `stdio` bridge such as `mcp-remote`.

---

## 4. Authenticate OAuth MCP Servers

When a remote MCP server requires OAuth, Antigravity displays a red status dot alongside an **Authenticate** button and an `Unauthorized` error:

![MCP Servers section showing an unauthenticated server with a red dot and Authenticate button](/media/antigravity-app-setup-mcp/02-mcp-servers-authenticate.png)

1. Click **Authenticate** next to the server name to open the OAuth sign-in flow in your browser.
2. After approving access, copy the authorization code shown on the **Google Antigravity** confirmation page:

![Google Antigravity browser confirmation page with authorization code and Copy to Clipboard button](/media/antigravity-app-setup-mcp/03-mcp-oauth-copy-code.png)

3. Paste the code into the **Enter authorization code...** field back in the Antigravity App and click **Submit**:

![Antigravity App MCP Servers section with authorization code input and Submit button](/media/antigravity-app-setup-mcp/04-mcp-oauth-paste-code.png)

Once verified, the status dot turns green, **Sign out** appears, and the server lists its active tools (for example, `2 tools enabled`):

![Connected MCP server in Antigravity App showing a green status dot and 2 tools enabled](/media/antigravity-app-setup-mcp/05-mcp-servers-connected.png)

---

## 5. Timeouts and Tool Loading (Lazy vs. Eager)

You can fine-tune individual MCP servers in `mcp_config.json`:

- **Timeouts (`timeoutSeconds`)**: By default, Antigravity waits up to **5 minutes** (`300s`) to connect and list tools, and **3 minutes** (`180s`) per tool call. Set `"timeoutSeconds": 600` for slower tools, or `-1` to disable both limits.
- **Lazy loading (default)**: Tool schemas are cached on disk under `~/.gemini/antigravity/mcp/<serverName>/<toolName>.json` and loaded on demand via `call_mcp_tool` to keep the context window lean.
- **Eager loading**: For frequently used tools where saving an extra turn matters, set `"eager": true` under `tools.<toolName>`:

```json
{
  "mcpServers": {
    "sqlite-explorer": {
      "command": "node",
      "args": ["/usr/local/bin/sqlite-mcp-server.js"],
      "timeoutSeconds": 600,
      "tools": {
        "read_query": {
          "eager": true
        }
      }
    }
  }
}
```

---

## Quick Reference

| Task | Where in Antigravity App / Config |
| :--- | :--- |
| **Open MCP Servers** | Sidebar → **Customizations** (or **Plugins**) → **Installed** → **MCP Servers** |
| **Add listed server** | Click **Add MCP Server (`+`)** → search → **Add** |
| **Copy config path** | Click **Copy Config File Path** icon in the **MCP Servers** header |
| **Global config file** | `~/.gemini/config/mcp_config.json` |
| **Workspace config file** | `<workspace>/.agents/mcp_config.json` |
| **Restart / Disable / Delete** | Click **More actions (`⋮`)** next to the server |
