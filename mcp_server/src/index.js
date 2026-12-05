#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createShipyardMcpServer } from './server.js';

const server = createShipyardMcpServer();
const transport = new StdioServerTransport();
await server.connect(transport);
