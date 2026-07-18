const axios = require("axios");

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const EVENT_ID = "demo-event-1";
const CONCURRENT_USERS = 30; // 정원(10) + 예비(3)보다 훨씬 많은 인원으로 동시 신청

async function main() {
  const { data: event } = await axios.get(`${BASE_URL}/api/event/${EVENT_ID}`);
  console.log(`이벤트: ${event.name}`);
  console.log(`정원 ${event.capacity} + 예비 ${event.reserveCapacity} = 총 ${event.capacity + event.reserveCapacity}석`);
  console.log(`${CONCURRENT_USERS}명이 동시에 신청을 시도합니다...\n`);

  const requests = Array.from({ length: CONCURRENT_USERS }, (_, i) =>
    axios
      .post(`${BASE_URL}/api/event/${EVENT_ID}/participate`, {
        name: `테스터${i + 1}`,
        contact: `LOADTEST-${i + 1}`,
      })
      .then((res) => ({ i, ok: true, data: res.data.data }))
      .catch((err) => ({
        i,
        ok: false,
        error: err.response ? err.response.data.error : err.message,
      }))
  );

  const results = await Promise.all(requests);

  const confirmed = results.filter((r) => r.ok && r.data.status === "CONFIRMED");
  const waitlisted = results.filter((r) => r.ok && r.data.status === "WAITLIST");
  const rejected = results.filter((r) => !r.ok);

  console.log(`✅ 확정: ${confirmed.length}명 (기대값: ${event.capacity}명)`);
  console.log(`🕓 예비: ${waitlisted.length}명 (기대값: ${event.reserveCapacity}명)`);
  console.log(`❌ 거절(정원마감): ${rejected.length}명`);

  const seatNumbers = results
    .filter((r) => r.ok)
    .map((r) => r.data.seatNumber)
    .sort((a, b) => a - b);
  const uniqueSeats = new Set(seatNumbers);

  console.log(`\n좌석번호 목록: ${seatNumbers.join(", ")}`);
  console.log(
    uniqueSeats.size === seatNumbers.length
      ? "✅ 좌석번호 중복 없음 (동시성 처리 정상)"
      : "❌ 좌석번호 중복 발생! (동시성 버그)"
  );

  const okCheck = confirmed.length === event.capacity && waitlisted.length === event.reserveCapacity;
  console.log(
    okCheck
      ? "\n🎉 결과: 정원을 정확히 지켰습니다. 동시 요청에도 초과 배정이 발생하지 않았어요."
      : "\n⚠️ 결과: 예상과 다릅니다. 로직을 다시 확인해 보세요."
  );
}

main().catch((err) => {
  console.error("부하 테스트 실행 중 오류:", err.message);
  process.exit(1);
});
