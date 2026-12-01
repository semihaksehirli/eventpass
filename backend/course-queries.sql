-- 1. Upcoming, approved events with venue and category names.
SELECT e.Title, e.EventDate, e.StartTime, v.Name AS Venue, c.Name AS Category
FROM Events e JOIN Venues v USING (VenueID) JOIN Categories c USING (CategoryID)
WHERE e.Status = 'Active' AND e.EventDate >= date('now')
ORDER BY e.EventDate, e.StartTime;

-- 2. Confirmed ticket sales and check-ins by event.
SELECT e.EventID, e.Title, COUNT(b.BookingID) AS SeatsBooked,
       COALESCE(SUM(CASE WHEN b.BookingID IS NOT NULL THEN k.CheckedIn END), 0) AS Attendance
FROM Events e
LEFT JOIN TicketTypes t USING (EventID)
LEFT JOIN Tickets k USING (TicketTypeID)
LEFT JOIN Bookings b ON b.BookingID = k.BookingID AND b.Status = 'Confirmed'
GROUP BY e.EventID, e.Title
ORDER BY e.EventID;

-- 3–5. Insert, update, and delete a category inside a rolled-back demonstration.
BEGIN;
INSERT INTO Categories (Name) VALUES ('SQL Query Demo') RETURNING CategoryID, Name;
UPDATE Categories SET Name = 'SQL Query Demo Updated'
WHERE Name = 'SQL Query Demo' RETURNING CategoryID, Name;
DELETE FROM Categories WHERE Name = 'SQL Query Demo Updated' RETURNING CategoryID;
ROLLBACK;
