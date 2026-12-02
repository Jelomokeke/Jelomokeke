// Applies pending migrations (the db module migrates when it opens the database).
import { sqlite } from "@/server/db";

console.log("Migrations applied to", sqlite.name);
