import { serve } from "@hono/node-server";
import { Hono } from "hono";

const app = new Hono();

app.get("/health", (c) => c.json({ status: "ok" }));

const port = Number(process.env.PORT ?? 3008);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`pentice-quiz listening on http://localhost:${info.port}`);
});
