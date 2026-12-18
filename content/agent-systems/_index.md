+++
title = "Agent Systems"
description = "Practical engineering guides on Model Context Protocol (MCP) server design, Linux bubblewrap/namespace sandboxing, local SQLite vector memory, and Git worktree orchestration."
sort_by = "date"
template = "section.html"
page_template = "article.html"

[extra]
eyebrow = "MCP & Developer Workflows"
+++

Most coding-agent failures on self-hosted workstations have nothing to do with reasoning benchmarks and everything to do with sloppy systems boundaries. Give a 14B or 32B local model an unconstrained shell, forty verbose REST-wrapper tools, and a shared working directory, and predictable failure modes follow: stray debug prints corrupt `stdio` JSON-RPC pipes, greedy tool schemas exhaust KV-cache budgets before the first file is opened, untrusted `Makefile` targets read `~/.ssh` keys, and concurrent edits race on `.git/index.lock`.

This desk approaches coding agents as deterministic Unix infrastructure rather than autonomous magic. Every component between `llama-server` and your repository can be bounded, measured, and hardened with standard Linux primitives. At the protocol boundary, we analyze [MCP transport internals across `stdio` subprocesses and Streamable HTTP](/agent-systems/mcp-transport-architecture-stdio-vs-streamable-http/) and show how [token-efficient MCP tool schemas and idempotent error contracts](/agent-systems/designing-token-efficient-deterministic-mcp-tools/) preserve context headroom while letting mid-sized quantized models self-correct without human babysitting.

On the execution host, we replace heavyweight root daemons with [unprivileged Linux `bubblewrap` user, mount, and network namespaces](/agent-systems/sandboxing-coding-agents-linux-bubblewrap-namespaces/), and we build [zero-daemon codebase retrieval combining Tree-sitter AST boundaries, `sqlite-vec`, and FTS5](/agent-systems/local-codebase-rag-sqlite-vec-ast-chunking/) inside a single portable database file. Finally, we coordinate multi-agent execution through [isolated Git worktrees and serialized pre-merge verification gates](/agent-systems/parallel-agent-workflows-git-worktrees-merge-gates/), paired with a postmortem on [fixing local LLM tool-calling failures with GBNF grammars and loop circuit breakers](/agent-systems/fixing-local-llm-tool-calling-json-grammar-failures/). Every pattern documented here runs headless on Debian Linux without proprietary cloud dependencies.
