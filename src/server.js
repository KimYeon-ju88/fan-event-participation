const express = require("express");
const path = require("path");
const { db, seedDemoEvents } = require("./db");
const { SnowflakeGenerator } = require("./snowflake");

const app = express();
const PORT = process.env.PORT || 3000;

// 워커 ID: 실제로 여러 서버 인스턴스를 띄운다면 인스턴스마다 다른 값을 줘야 함
// (환경변수로 주입하는 게 정석 - 여기선 데모라 0 고정)
const snowflake = new SnowflakeGenerator(Number(process.env.WORKER_ID || 0));

app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

seedDemoEvents();

// 이벤트 목록 조회 (마이페이지/메인에서 사용)
app.get("/api/events", (req, res) => {
  const events = db.prepare("SELECT * FROM events ORDER BY open_at").all();
  const now = Date.now();

  const result = events.map((event) => {
    let progressStatus = "SCHEDULED";
    if (now >= event.open_at && now < event.close_at) progressStatus = "OPEN";
    else if (now >= event.close_at) progressStatus = "CLOSED";
    return {
      id: event.id,
      name: event.name,
      openAt: event.open_at,
      closeAt: event.close_at,
      capacity: event.capacity,
      reserveCapacity: event.reserve_capacity,
      progressStatus,
    };
  });

  res.json({ events: result, serverNow: now });
});

// ---------- 조회 ----------

app.get("/api/event/:eventId", (req, res) => {
  const event = db
    .prepare("SELECT * FROM events WHERE id = ?")
    .get(req.params.eventId);

  if (!event) return res.status(404).json({ error: "EVENT_NOT_FOUND" });

  const confirmedCount = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM participations WHERE event_id = ? AND status = 'CONFIRMED'"
    )
    .get(event.id).cnt;

  const waitlistCount = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM participations WHERE event_id = ? AND status = 'WAITLIST'"
    )
    .get(event.id).cnt;

  const now = Date.now();
  let progressStatus = "SCHEDULED";
  if (now >= event.open_at && now < event.close_at) progressStatus = "OPEN";
  else if (now >= event.close_at) progressStatus = "CLOSED";

  res.json({
    id: event.id,
    name: event.name,
    openAt: event.open_at,
    closeAt: event.close_at,
    capacity: event.capacity,
    reserveCapacity: event.reserve_capacity,
    confirmedCount,
    waitlistCount,
    progressStatus,
    serverNow: now,
  });
});

// 마이페이지: 특정 연락처로 신청한 모든 이벤트의 응모 내역을 한번에 조회
// 주의: 실제 서비스라면 반드시 로그인 세션으로 본인 확인 후 필터링해야 함.
// 이 데모는 "연락처를 아는 사람이면 조회 가능"한 단순화된 버전이라,
// README에도 명시했듯 인증이 없는 학습용 구조임을 감안할 것.
app.get("/api/my-participations", (req, res) => {
  const { contact } = req.query;
  if (!contact) return res.status(400).json({ error: "CONTACT_REQUIRED" });

  const rows = db
    .prepare(
      `SELECT
         p.id AS participationId,
         p.seat_number AS seatNumber,
         p.status,
         p.participated_at AS participatedAt,
         e.id AS eventId,
         e.name AS eventName,
         e.open_at AS openAt,
         e.close_at AS closeAt,
         e.capacity AS capacity,
         e.reserve_capacity AS reserveCapacity
       FROM participations p
       JOIN events e ON e.id = p.event_id
       WHERE p.contact = ?
       ORDER BY p.participated_at DESC`
    )
    .all(contact);

  res.json({ contact, count: rows.length, participations: rows });
});

// ---------- 신청 (핵심 로직) ----------

app.post("/api/event/:eventId/participate", (req, res) => {
  const { eventId } = req.params;
  const { name, contact } = req.body || {};

  if (!name || !contact) {
    return res.status(400).json({ error: "NAME_AND_CONTACT_REQUIRED" });
  }

  const event = db.prepare("SELECT * FROM events WHERE id = ?").get(eventId);
  if (!event) return res.status(404).json({ error: "EVENT_NOT_FOUND" });

  const now = Date.now();
  if (now < event.open_at) {
    return res.status(403).json({ error: "NOT_OPEN_YET", openAt: event.open_at });
  }
  if (now >= event.close_at) {
    return res.status(403).json({ error: "EVENT_CLOSED" });
  }

  // 핵심: "정원 확인 + 좌석번호 계산 + insert"를 하나의 트랜잭션으로 묶는다.
  // better-sqlite3 트랜잭션은 완전히 동기적으로 실행되고 내부적으로
  // BEGIN IMMEDIATE로 쓰기 락을 잡기 때문에, 수백 개 요청이 거의 동시에
  // 들어와도 이 블록 안에서는 한 번에 하나씩만 실행된다.
  // -> "정원을 confirmedCount로 확인한 직후 다른 요청이 끼어들어 초과 배정되는"
  //    전형적인 TOCTOU(check-then-act) race condition을 원천 차단.
  const applyTx = db.transaction(() => {
    const existing = db
      .prepare(
        "SELECT id FROM participations WHERE event_id = ? AND contact = ?"
      )
      .get(eventId, contact);
    if (existing) {
      throw Object.assign(new Error("ALREADY_APPLIED"), { code: "ALREADY_APPLIED" });
    }

    const totalCount = db
      .prepare("SELECT COUNT(*) AS cnt FROM participations WHERE event_id = ?")
      .get(eventId).cnt;

    const totalCapacity = event.capacity + event.reserve_capacity;
    if (totalCount >= totalCapacity) {
      throw Object.assign(new Error("FULL"), { code: "FULL" });
    }

    const seatNumber = totalCount + 1;
    const status = seatNumber <= event.capacity ? "CONFIRMED" : "WAITLIST";
    const id = snowflake.nextId();
    const participatedAt = Date.now();

    db.prepare(
      `INSERT INTO participations
        (id, event_id, applicant_name, contact, seat_number, status, participated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, eventId, name, contact, seatNumber, status, participatedAt);

    return { id, seatNumber, status, participatedAt };
  });

  try {
    const result = applyTx();
    res.status(201).json({
      code: "0000",
      message: "SUCCESS",
      data: result,
    });
  } catch (err) {
    if (err.code === "ALREADY_APPLIED") {
      return res.status(409).json({ error: "ALREADY_APPLIED" });
    }
    if (err.code === "FULL") {
      return res.status(409).json({ error: "FULL" });
    }
    console.error(err);
    return res.status(500).json({ error: "INTERNAL_ERROR" });
  }
});

// 디버그/관리자용: 전체 신청 목록 (실제 서비스라면 인증 필요)
app.get("/api/event/:eventId/participants", (req, res) => {
  const rows = db
    .prepare(
      "SELECT id, seat_number, status, participated_at FROM participations WHERE event_id = ? ORDER BY seat_number"
    )
    .all(req.params.eventId);
  res.json({ count: rows.length, participants: rows });
});

app.listen(PORT, () => {
  console.log(`서버 실행 중: http://localhost:${PORT}`);
});
