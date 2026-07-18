const Database = require("better-sqlite3");
const path = require("path");

const DB_PATH = path.join(__dirname, "..", "data.sqlite");
const db = new Database(DB_PATH);

// WAL 모드: 읽기/쓰기 동시성을 높여주지만, 우리는 정원 체크에는 어차피
// 트랜잭션으로 직렬화하기 때문에 안정성엔 영향 없음
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    open_at INTEGER NOT NULL,     -- 신청 시작 시각 (unix ms)
    close_at INTEGER NOT NULL,    -- 신청 종료 시각 (unix ms)
    capacity INTEGER NOT NULL,    -- 정원
    reserve_capacity INTEGER NOT NULL DEFAULT 0 -- 예비 인원
  );

  CREATE TABLE IF NOT EXISTS participations (
    id TEXT PRIMARY KEY,          -- snowflake ID
    event_id TEXT NOT NULL,
    applicant_name TEXT NOT NULL,
    contact TEXT NOT NULL,
    seat_number INTEGER NOT NULL, -- 신청 접수 순번 (1부터, 정원+예비 포함)
    status TEXT NOT NULL,         -- 'CONFIRMED' | 'WAITLIST'
    participated_at INTEGER NOT NULL, -- unix ms
    FOREIGN KEY (event_id) REFERENCES events(id)
  );

  CREATE INDEX IF NOT EXISTS idx_participations_event
    ON participations(event_id);

  CREATE INDEX IF NOT EXISTS idx_participations_contact
    ON participations(contact);
`);

// 데모용으로 이벤트를 2개 준비: 하나는 바로 신청 가능, 하나는 조금 뒤에 열림.
// 마이페이지에서 "이미 응모한 것 / 아직 응모 전인 것"이 섞여 보이도록 하기 위함.
function seedDemoEvents() {
  const now = Date.now();

  const events = [
    {
      id: "demo-event-1",
      name: "연습용 KIHYUN 팬사인회 신청",
      openAt: now + 15 * 1000, // 15초 뒤 오픈
      closeAt: now + 5 * 60 * 1000, // 5분간 신청 가능
      capacity: 10,
      reserveCapacity: 3,
    },
    {
      id: "demo-event-2",
      name: "연습용 MONSTA X 공개방송 신청",
      openAt: now + 90 * 1000, // 90초 뒤 오픈 (첫 이벤트보다 늦게)
      closeAt: now + 90 * 1000 + 5 * 60 * 1000,
      capacity: 6,
      reserveCapacity: 2,
    },
  ];

  const insert = db.prepare(
    `INSERT INTO events (id, name, open_at, close_at, capacity, reserve_capacity)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  for (const ev of events) {
    const existing = db.prepare("SELECT id FROM events WHERE id = ?").get(ev.id);
    if (existing) continue;
    insert.run(ev.id, ev.name, ev.openAt, ev.closeAt, ev.capacity, ev.reserveCapacity);
  }
}

module.exports = { db, seedDemoEvents };
