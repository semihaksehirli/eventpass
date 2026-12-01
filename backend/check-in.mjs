import { RequestError } from "./auth.mjs";

export function createCheckIn(db) {
  const findTicket = db.prepare(`
    SELECT k.TicketCode, k.CheckedIn, e.EventID, e.Status AS EventStatus, b.Status AS BookingStatus
    FROM Tickets k
    JOIN Bookings b USING (BookingID)
    JOIN TicketTypes t USING (TicketTypeID)
    JOIN Events e USING (EventID)
    WHERE k.TicketCode = ? AND e.OrganizerID = ?
  `);
  const markCheckedIn = db.prepare("UPDATE Tickets SET CheckedIn = 1 WHERE TicketCode = ?");

  return (organizer, body) => {
    const code = typeof body.TicketCode === "string" ? body.TicketCode.trim() : "";
    if (!code || code.length > 128) throw new RequestError(400, "Enter a valid ticket code.");

    db.exec("BEGIN IMMEDIATE");
    try {
      const ticket = findTicket.get(code, organizer.UserID);
      if (!ticket) throw new RequestError(404, "Ticket not found for your events.");
      if (ticket.EventStatus !== "Active" || ticket.BookingStatus !== "Confirmed") {
        throw new RequestError(409, "This ticket is no longer eligible for check-in.");
      }

      const alreadyCheckedIn = Boolean(ticket.CheckedIn);
      if (!alreadyCheckedIn) markCheckedIn.run(ticket.TicketCode);
      db.exec("COMMIT");
      return { TicketCode: ticket.TicketCode, EventID: ticket.EventID, CheckedIn: true, AlreadyCheckedIn: alreadyCheckedIn };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
}
