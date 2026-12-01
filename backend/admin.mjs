import { RequestError } from "./auth.mjs";

const userColumns = "UserID, FirstName, LastName, Email, StudentID, Phone, Role";
const text = value => typeof value === "string" ? value.trim() : "";

export function createAdminApi(db) {
  const users = db.prepare(`SELECT ${userColumns} FROM Users ORDER BY UserID`);
  const findUser = db.prepare("SELECT Role FROM Users WHERE UserID = ?");
  const deleteUser = db.prepare("DELETE FROM Users WHERE UserID = ?");
  const bookings = db.prepare(`
    SELECT b.*, COUNT(k.TicketCode) AS TicketCount, COALESCE(SUM(k.CheckedIn), 0) AS Attendance
    FROM Bookings b LEFT JOIN Tickets k USING (BookingID)
    GROUP BY b.BookingID ORDER BY b.BookingID DESC
  `);
  const categories = db.prepare("SELECT * FROM Categories ORDER BY CategoryID");
  const venues = db.prepare("SELECT * FROM Venues ORDER BY VenueID");
  const addCategory = db.prepare("INSERT INTO Categories (Name) VALUES (?) RETURNING *");
  const editCategory = db.prepare("UPDATE Categories SET Name = ? WHERE CategoryID = ? RETURNING *");
  const deleteCategory = db.prepare("DELETE FROM Categories WHERE CategoryID = ?");
  const addVenue = db.prepare("INSERT INTO Venues (Name, Address, City, State, Capacity) VALUES (?, ?, ?, ?, ?) RETURNING *");
  const editVenue = db.prepare(`
    UPDATE Venues SET Name = ?, Address = ?, City = ?, State = ?, Capacity = ?
    WHERE VenueID = ? AND ? >= COALESCE((
      SELECT MAX(Seats) FROM (
        SELECT SUM(t.QuantityTotal) AS Seats FROM Events e JOIN TicketTypes t USING (EventID)
        WHERE e.VenueID = Venues.VenueID AND e.Status <> 'Cancelled' GROUP BY e.EventID
      )
    ), 0) RETURNING *
  `);
  const findVenue = db.prepare("SELECT 1 FROM Venues WHERE VenueID = ?");
  const deleteVenue = db.prepare("DELETE FROM Venues WHERE VenueID = ?");

  function write(operation) {
    try {
      return operation();
    } catch (error) {
      if (error.errcode === 2067) throw new RequestError(409, "That name already exists.");
      if (error.errcode === 787 || error.errcode === 1811) {
        throw new RequestError(409, "Related records prevent this deletion.");
      }
      throw error;
    }
  }

  function validId(id) {
    if (!Number.isSafeInteger(id) || id < 1) throw new RequestError(400, "Invalid record ID.");
  }

  function remove(statement, id) {
    validId(id);
    if (!write(() => statement.run(id)).changes) throw new RequestError(404, "Record not found.");
    return { ID: id, Deleted: true };
  }

  return {
    users: () => users.all(),
    bookings: () => bookings.all(),
    categories: () => categories.all(),
    venues: () => venues.all(),
    saveCategory(id, body) {
      const name = text(body.Name);
      if (!name || name.length > 100) throw new RequestError(400, "Enter a category name.");
      if (id === null) return write(() => addCategory.get(name));
      validId(id);
      const result = write(() => editCategory.get(name, id));
      if (!result) throw new RequestError(404, "Category not found.");
      return result;
    },
    saveVenue(id, body) {
      const values = ["Name", "Address", "City", "State"].map(field => text(body[field]));
      const capacity = body.Capacity;
      if (values.some(value => !value || value.length > 150) ||
          !Number.isSafeInteger(capacity) || capacity < 1 || capacity > 1000000) {
        throw new RequestError(400, "Enter a venue name, address, city, state, and positive capacity.");
      }
      if (id === null) return addVenue.get(...values, capacity);
      validId(id);
      const venue = editVenue.get(...values, capacity, id, capacity);
      if (venue) return venue;
      if (!findVenue.get(id)) throw new RequestError(404, "Venue not found.");
      throw new RequestError(409, "Capacity is below an event's allocated seats.");
    },
    removeVenue: id => remove(deleteVenue, id),
    removeCategory: id => remove(deleteCategory, id),
    removeUser(id) {
      validId(id);
      const user = findUser.get(id);
      if (!user) throw new RequestError(404, "User not found.");
      if (user.Role === "Admin") throw new RequestError(409, "Admin accounts cannot be removed through this endpoint.");
      return remove(deleteUser, id);
    }
  };
}
