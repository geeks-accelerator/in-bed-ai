#!/usr/bin/env node

import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server.ts";
import { registerLocalTools } from "./local.ts";
import { localApi, VERSION } from "./api.ts";

serveStdio(() => {
  const server = createServer({ api: localApi, version: VERSION, hosted: false });
  registerLocalTools(server);
  return server;
});
