import { RequestError } from "./auth.mjs";

const text = value => typeof value === "string" ? value.trim() : "";

export function eventFields(body) {
  const { VenueID, CategoryID } = body;
  const Title = text(body.Title);
  const Description = text(body.Description) || null;
  const EventDate = text(body.EventDate);
  const StartTime = text(body.StartTime);
  const date = new Date(EventDate + "T00:00:00Z");
  if (!Title || Title.length > 150 || Description?.length > 2000 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(EventDate) || Number.isNaN(date.valueOf()) ||
      date.toISOString().slice(0, 10) !== EventDate || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(StartTime) ||
      !Number.isSafeInteger(VenueID) || !Number.isSafeInteger(CategoryID)) {
    throw new RequestError(400, "Provide a valid title, date, time, venue and category.");
  }
  return { VenueID, CategoryID, Title, Description, EventDate, StartTime };
}

export function ticketFields(body) {
  const { PriceCents, QuantityTotal } = body ?? {};
  const Name = text(body?.Name);
  if (!Name || Name.length > 80 || !Number.isSafeInteger(PriceCents) || PriceCents < 0 ||
      PriceCents > 1000000 || !Number.isSafeInteger(QuantityTotal) ||
      QuantityTotal < 1 || QuantityTotal > 1000000) {
    throw new RequestError(400, "Provide a ticket name, price in cents, and positive seat quantity.");
  }
  return { Name, PriceCents, QuantityTotal };
}

export function createEventApproval(db) {
  const venue = db.prepare("SELECT Capacity FROM Venues WHERE VenueID = ?");
  const category = db.prepare("SELECT 1 FROM Categories WHERE CategoryID = ?");
  const create = db.prepare(`
    INSERT INTO Events (OrganizerID, VenueID, CategoryID, Title, Description, EventDate, StartTime, Status)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending') RETURNING *
  `);
  const addType = db.prepare(`
    INSERT INTO TicketTypes (EventID, Name, PriceCents, QuantityTotal) VALUES (?, ?, ?, ?) RETURNING TicketTypeID
  `);
  const mine = db.prepare("SELECT * FROM Events WHERE OrganizerID = ? ORDER BY EventID DESC");
  const pending = db.prepare("SELECT * FROM Events WHERE Status = 'Pending' ORDER BY EventID");
  const approve = db.prepare("UPDATE Events SET Status = 'Active' WHERE EventID = ? AND Status = 'Pending' RETURNING *");

  return {
    mine: id => mine.all(id),
    pending: () => pending.all(),
    approve(id) {
      if (!Number.isSafeInteger(id) || id < 1) throw new RequestError(400, "Invalid event ID.");
      const event = approve.get(id);
      if (!event) throw new RequestError(409, "Only pending events can be approved.");
      return event;
    },
    submit(user, body) {
      const { VenueID, CategoryID, Title, Description, EventDate, StartTime } = eventFields(body);
      const { TicketTypes } = body;
      if (!Array.isArray(TicketTypes) || !TicketTypes.length || TicketTypes.length > 20) {
        throw new RequestError(400, "Provide 1 to 20 ticket types.");
      }

      const names = new Set();
      const types = TicketTypes.map(type => {
        const fields = ticketFields(type);
        const name = fields.Name.toLowerCase();
        if (names.has(name)) throw new RequestError(400, "Ticket type names must be unique.");
        names.add(name);
        return fields;
      });

      db.exec("BEGIN IMMEDIATE");
      try {
        const location = venue.get(VenueID);
        if (!location || !category.get(CategoryID)) throw new RequestError(400, "Choose an existing venue and category.");
        if (types.reduce((sum, type) => sum + type.QuantityTotal, 0) > location.Capacity) {
          throw new RequestError(400, "Ticket quantities exceed the venue capacity.");
        }
        const event = create.get(user.UserID, VenueID, CategoryID, Title, Description, EventDate, StartTime);
        const tickets = types.map(type => ({
          ...addType.get(event.EventID, type.Name, type.PriceCents, type.QuantityTotal), ...type
        }));
        db.exec("COMMIT");
        return { ...event, TicketTypes: tickets };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  };
}
