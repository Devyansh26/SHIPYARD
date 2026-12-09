# SHIPYARD MCP Server

Unified Model Context Protocol (MCP) server over all SHIPYARD deployment platforms (**Vercel**, **Microsoft Azure**, **Cloudflare Pages**, **Render**, **Railway**, and **Self-hosted Containers**) plus **Neon** / **MongoDB Atlas** database links.

### Streamable HTTP (for the control plane)

Two transports serve the same tools:

```bash
npm start            # stdio, for local MCP clients (Claude Desktop, Cursor)
npm run start:http    # streamable HTTP on :3002 (MCP_URL=http://localhost:3002/mcp)
```

The HTTP transport is what the control plane's agent harness uses in production,
because it cannot spawn a process per request. Auth is per request: the incoming
`Authorization: Bearer <shipyard token>` is what the tool handlers use to call
the control API, so one process can serve several users without becoming them.
`GET /health` reports readiness; everything else is `POST /mcp`.

## Setup

```bash
cd mcp_server
npm install
```

### 1. Generate an MCP Token
Sign in to SHIPYARD in the browser and request a 30-day Bearer token:

```bash
# Using your browser session cookie, or via browser console fetch:
fetch('/api/v1/auth/mcp-token', { method: 'POST', credentials: 'include' })
  .then(r => r.json())
  .then(console.log)
```

### 2. Configure Your MCP Client

Add to Claude Desktop, Cursor, or Antigravity MCP configuration:

```json
{
  "mcpServers": {
    "shipyard": {
      "command": "node",
      "args": ["/Users/divy13ansh/Projects/SHIPYARD/mcp_server/src/index.js"],
      "env": {
        "SHIPYARD_API_URL": "http://localhost:3001",
        "SHIPYARD_API_TOKEN": "<your-mcp-token>"
      }
    }
  }
}
```

## Available Tools
- **Providers**: `list_providers`, `list_azure_subscriptions`, `select_azure_subscription`
- **Projects & Services**: `list_projects`, `get_project`, `create_project`, `list_services`, `get_service`, `create_service`, `update_service`
- **Deployments**: `deploy_service`, `list_deployments`, `get_deployment_status`, `get_deployment_logs`, `cancel_deployment`, `get_latest_commit`
- **Environment & Links**: `list_env_vars`, `set_env_var`, `list_service_links`, `link_service`
