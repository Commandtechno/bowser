import { resolve } from "node:path";

// process.env first so the docker compose `environment:` block takes effect at runtime -
// import.meta.env is the only place `astro dev` loads .env into
export const ROOT_DIR = resolve(process.env.ROOT_DIR || import.meta.env.ROOT_DIR || "./files");
export const THUMBS_DIR = resolve(process.env.THUMBS_DIR || import.meta.env.THUMBS_DIR || "./.thumbs");
export const DB_PATH = resolve(process.env.DB_PATH || import.meta.env.DB_PATH || "./data/app.db");
