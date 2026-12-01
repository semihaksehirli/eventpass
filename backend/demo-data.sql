-- Run through seed-demo.mjs against an initialized EventPass database.
CREATE TEMP TABLE DemoFixture (N INTEGER PRIMARY KEY, Person TEXT, Category TEXT, Venue TEXT, Event TEXT);
INSERT INTO DemoFixture VALUES
  (1, 'Avery', 'Technology', 'Technology Lab', 'Student App Showcase'),
  (2, 'Jordan', 'Community Service', 'Volunteer Center', 'Campus Food Drive'),
  (3, 'Taylor', 'Performing Arts', 'Black Box Theater', 'Student Improv Night'),
  (4, 'Morgan', 'Student Leadership', 'Leadership Center', 'Club Officer Roundtable'),
  (5, 'Casey', 'Health and Wellness', 'Recreation Studio', 'Mindful Movement Workshop'),
  (6, 'Riley', 'Film and Media', 'Media Screening Room', 'Student Short Film Festival'),
  (7, 'Parker', 'Cultural Programs', 'Cultural Center', 'International Culture Night'),
  (8, 'Cameron', 'Sustainability', 'Campus Garden', 'Native Plant Workshop'),
  (9, 'Skyler', 'Literature', 'Library Seminar Room', 'Student Poetry Reading'),
  (10, 'Sydney', 'Science', 'Science Lecture Hall', 'Undergraduate Research Expo');

INSERT INTO Users (FirstName, LastName, Email, Role)
VALUES ('Demo', 'Events Office', 'eventpass-fixture@example.invalid', 'Organizer');

INSERT INTO Users (FirstName, LastName, Email, Role)
SELECT Person, 'Demo', 'eventpass-fixture-' || N || '@example.invalid', 'Customer' FROM DemoFixture;
INSERT INTO Categories (Name)
SELECT Category FROM DemoFixture WHERE NOT EXISTS (SELECT 1 FROM Categories WHERE Name = Category);
INSERT INTO Venues (Name, Address, City, State, Capacity)
SELECT Venue, '300 Pompton Rd', 'Wayne', 'NJ', 50 + N * 5 FROM DemoFixture;

-- SQLite now uses UTC. Offset by days so the demo events remain safely in the future.
INSERT INTO Events (OrganizerID, VenueID, CategoryID, Title, Description, EventDate, StartTime, Status)
SELECT u.UserID, v.VenueID, c.CategoryID, f.Event, 'Campus demo event for ' || f.Category,
       date('now', '+' || (f.N + 7) || ' days'), '15:00',
       CASE WHEN f.N IN (9, 10) THEN 'Pending' ELSE 'Active' END
FROM DemoFixture f
JOIN Venues v ON v.VenueID = (SELECT MAX(VenueID) FROM Venues WHERE Name = f.Venue)
JOIN Categories c ON c.Name = f.Category
JOIN Users u ON u.Email = 'eventpass-fixture@example.invalid';

INSERT INTO TicketTypes (EventID, Name, PriceCents, QuantityTotal)
SELECT e.EventID, 'Student', 0, 40
FROM Events e JOIN Users u ON u.UserID = e.OrganizerID
WHERE u.Email = 'eventpass-fixture@example.invalid';

INSERT INTO Bookings (BookingDate, Status, UserID)
SELECT date('now', '-1 day'), CASE WHEN f.N IN (9, 10) THEN 'Cancelled' ELSE 'Confirmed' END, u.UserID
FROM DemoFixture f JOIN Users u ON u.Email = 'eventpass-fixture-' || f.N || '@example.invalid';

INSERT INTO Tickets (TicketCode, BookingID, TicketTypeID)
SELECT 'EP-FIXTURE-' || f.N, b.BookingID, t.TicketTypeID
FROM DemoFixture f
JOIN Users u ON u.Email = 'eventpass-fixture-' || f.N || '@example.invalid'
JOIN Bookings b ON b.UserID = u.UserID
JOIN DemoFixture active ON active.N = CASE WHEN f.N > 8 THEN f.N - 8 ELSE f.N END
JOIN Events e ON e.Title = active.Event
JOIN Users o ON o.UserID = e.OrganizerID AND o.Email = 'eventpass-fixture@example.invalid'
JOIN TicketTypes t ON t.EventID = e.EventID;

INSERT INTO InCart (UserID, TicketTypeID, Quantity)
SELECT b.UserID, t.TicketTypeID, 1
FROM DemoFixture f
JOIN Tickets k ON k.TicketCode = 'EP-FIXTURE-' || f.N
JOIN Bookings b ON b.BookingID = k.BookingID
JOIN TicketTypes t ON t.TicketTypeID = k.TicketTypeID;

DROP TABLE DemoFixture;
