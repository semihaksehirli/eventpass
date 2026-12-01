import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const filename = process.env.EVENTPASS_DB ??
  fileURLToPath(new URL("./eventpass.sqlite", import.meta.url));

if (!existsSync(filename)) {
  console.error("Start and stop the EventPass server to initialize this database first.");
  process.exit(1);
}

const db = new DatabaseSync(filename);
try {
  db.exec("BEGIN IMMEDIATE");
  if (!db.prepare("SELECT 1 FROM Users WHERE Email = 'eventpass-fixture@example.invalid'").get()) {
    db.exec(readFileSync(new URL("./demo-data.sql", import.meta.url), "utf8"));
  }
  console.table(db.prepare(`
    SELECT 'Users' AS TableName, COUNT(*) AS Rows FROM Users
    UNION ALL SELECT 'Venues', COUNT(*) FROM Venues
    UNION ALL SELECT 'Categories', COUNT(*) FROM Categories
    UNION ALL SELECT 'Events', COUNT(*) FROM Events
    UNION ALL SELECT 'TicketTypes', COUNT(*) FROM TicketTypes
    UNION ALL SELECT 'Bookings', COUNT(*) FROM Bookings
    UNION ALL SELECT 'Tickets', COUNT(*) FROM Tickets
    UNION ALL SELECT 'InCart', COUNT(*) FROM InCart
  `).all());
  db.exec("COMMIT");
} catch (error) {
  if (db.isTransaction) db.exec("ROLLBACK");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
