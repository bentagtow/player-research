import { Pool } from "pg";

export const pool = new Pool({
  host: "localhost",
  port: 5432,
  database: "mlb_stats",
  user: "mlb_stats",
  password: "localdev",
});
