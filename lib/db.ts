import pg from "pg";

// One small pool, reused between requests on the same server instance.
export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
