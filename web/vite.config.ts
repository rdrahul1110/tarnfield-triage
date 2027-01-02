// @lovable.dev/vite-tanstack-config already includes TanStack Start, React, Tailwind, path aliases and nitro.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({ tanstackStart: { server: { entry: "server" } } });
