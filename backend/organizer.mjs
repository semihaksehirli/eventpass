import { RequestError } from "./auth.mjs";
import { eventFields, ticketFields } from "./event-approval.mjs";

export function createOrganizerApi(db) {
  const owned = db.prepare("SELECT * FROM Events WHERE EventID = ? AND OrganizerID = ?");
  const types = db.prepare(`
    SELECT t.*, COUNT(k.TicketCode) AS Issued, COUNT(b.BookingID) AS Reserved
    FROM TicketTypes t LEFT JOIN Tickets k USING (TicketTypeID)
    LEFT JOIN Bookings b ON b.BookingID = k.BookingID AND b.Status = 'Confirmed'
    WHERE t.EventID = ? GROUP BY t.TicketTypeID ORDER BY t.TicketTypeID
  `);
  const location = db.prepare("SELECT Capacity FROM Venues WHERE VenueID = ?");
  const category = db.prepare("SELECT 1 FROM Categories WHERE CategoryID = ?");
  const edit = db.prepare(`
    UPDATE Events SET VenueID = ?, CategoryID = ?, Title = ?, Description = ?, EventDate = ?,
      StartTime = ?, Status = 'Pending' WHERE EventID = ? RETURNING *
  `);
  const cancel = db.prepare("UPDATE Events SET Status = 'Cancelled' WHERE EventID = ? RETURNING *");
  const deleteEvent = db.prepare("DELETE FROM Events WHERE EventID = ?");
  const addType = db.prepare(`
    INSERT INTO TicketTypes (EventID, Name, PriceCents, QuantityTotal) VALUES (?, ?, ?, ?) RETURNING *
  `);
  const editType = db.prepare(`
    UPDATE TicketTypes SET Name = ?, PriceCents = ?, QuantityTotal = ? WHERE TicketTypeID = ? RETURNING *
  `);
  const deleteType = db.prepare("DELETE FROM TicketTypes WHERE TicketTypeID = ?");
  const clearCart = db.prepare("DELETE FROM InCart WHERE TicketTypeID = ?");
  const requeue = db.prepare("UPDATE Events SET Status = 'Pending' WHERE EventID = ?");
  const report = db.prepare(`
    SELECT e.EventID, e.Title, e.Status, COUNT(b.BookingID) AS TicketsSold,
      COALESCE(SUM(CASE WHEN b.BookingID IS NOT NULL THEN k.CheckedIn END), 0) AS Attendance,
      COALESCE(SUM(CASE WHEN b.BookingID IS NOT NULL THEN t.PriceCents END), 0) AS RevenueCents
    FROM Events e
    LEFT JOIN TicketTypes t USING (EventID)
    LEFT JOIN Tickets k USING (TicketTypeID)
    LEFT JOIN Bookings b ON b.BookingID = k.BookingID AND b.Status = 'Confirmed'
    WHERE (? IS NULL OR e.OrganizerID = ?)
    GROUP BY e.EventID ORDER BY e.EventID
  `);

  function findEvent(user, id) {
    if (!Number.isSafeInteger(id) || id < 1) throw new RequestError(400, "Invalid event ID.");
    const event = owned.get(id, user.UserID);
    if (!event) throw new RequestError(404, "Event not found.");
    return event;
  }

  function transaction(operation) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function ensureEditable(event, rows) {
    if (event.Status === "Cancelled" || rows.some(row => row.Issued > 0)) {
      throw new RequestError(409, "This change requires an event without issued tickets that is not cancelled.");
    }
  }

  function checkCapacity(venueId, seats) {
    const venue = location.get(venueId);
    if (!venue || seats > venue.Capacity) throw new RequestError(400, "Choose a venue with enough seats.");
  }

  function removeType(row) {
    clearCart.run(row.TicketTypeID);
    deleteType.run(row.TicketTypeID);
  }

  return {
    details(user, id) {
      return { ...findEvent(user, id), TicketTypes: types.all(id) };
    },
    report(user = null) {
      const id = user?.UserID ?? null;
      return report.all(id, id);
    },
    edit(user, id, body) {
      const fields = eventFields(body);
      return transaction(() => {
        const event = findEvent(user, id);
        const rows = types.all(id);
        ensureEditable(event, rows);
        checkCapacity(fields.VenueID, rows.reduce((sum, row) => sum + row.QuantityTotal, 0));
        if (!category.get(fields.CategoryID)) throw new RequestError(400, "Choose an existing category.");
        return edit.get(fields.VenueID, fields.CategoryID, fields.Title, fields.Description,
          fields.EventDate, fields.StartTime, id);
      });
    },
    cancel(user, id) {
      return transaction(() => {
        const event = findEvent(user, id);
        if (event.Status === "Cancelled") return event;
        ensureEditable(event, types.all(id));
        return cancel.get(id);
      });
    },
    remove(user, id) {
      return transaction(() => {
        findEvent(user, id);
        const rows = types.all(id);
        if (rows.some(row => row.Issued > 0)) throw new RequestError(409, "An event with issued tickets cannot be deleted.");
        rows.forEach(removeType);
        deleteEvent.run(id);
        return { EventID: id, Deleted: true };
      });
    },
    saveType(user, id, typeId, body) {
      const fields = ticketFields(body);
      return transaction(() => {
        const event = findEvent(user, id);
        const rows = types.all(id);
        ensureEditable(event, rows);
        if (typeId !== null && !rows.some(row => row.TicketTypeID === typeId)) {
          throw new RequestError(404, "Ticket type not found.");
        }
        const others = rows.filter(row => row.TicketTypeID !== typeId);
        if (others.length >= 20 || others.some(row => row.Name.toLowerCase() === fields.Name.toLowerCase())) {
          throw new RequestError(400, "Use a unique name and at most 20 ticket types.");
        }
        checkCapacity(event.VenueID, others.reduce((sum, row) => sum + row.QuantityTotal, fields.QuantityTotal));
        const args = [fields.Name, fields.PriceCents, fields.QuantityTotal];
        const saved = typeId === null ? addType.get(id, ...args) : editType.get(...args, typeId);
        requeue.run(id);
        return saved;
      });
    },
    removeType(user, id, typeId) {
      return transaction(() => {
        const event = findEvent(user, id);
        const rows = types.all(id);
        ensureEditable(event, rows);
        const row = rows.find(type => type.TicketTypeID === typeId);
        if (!row) throw new RequestError(404, "Ticket type not found.");
        if (rows.length === 1) throw new RequestError(409, "An event needs at least one ticket type.");
        removeType(row);
        requeue.run(id);
        return { TicketTypeID: typeId, Deleted: true };
      });
    }
  };
}
