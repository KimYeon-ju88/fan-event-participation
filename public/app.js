const EVENT_ID = new URLSearchParams(window.location.search).get("id") || "demo-event-1";

const el = {
  badge: document.getElementById("statusBadge"),
  name: document.getElementById("eventName"),
  confirmedCount: document.getElementById("confirmedCount"),
  capacity: document.getElementById("capacity"),
  waitlistCount: document.getElementById("waitlistCount"),
  reserveCapacity: document.getElementById("reserveCapacity"),
  countdownBox: document.getElementById("countdownBox"),
  countdownLabel: document.getElementById("countdownLabel"),
  countdownTime: document.getElementById("countdownTime"),
  form: document.getElementById("applyForm"),
  nameInput: document.getElementById("name"),
  contactInput: document.getElementById("contact"),
  submitBtn: document.getElementById("submitBtn"),
  result: document.getElementById("result"),
  timing: document.getElementById("timing"),
  timingValue: document.getElementById("timingValue"),
};

let currentEvent = null;
let serverClientOffset = 0; // 서버 시각 - 클라이언트 시각 보정값
let submitInFlight = false; // 요청이 서버로 나가있는 짧은 순간에만 중복 클릭 방지

function fmtDuration(ms) {
  if (ms < 0) ms = 0;
  const totalMs = Math.floor(ms);
  const m = String(Math.floor(totalMs / 60000)).padStart(2, "0");
  const s = String(Math.floor((totalMs % 60000) / 1000)).padStart(2, "0");
  const millis = String(totalMs % 1000).padStart(3, "0");
  return `${m}:${s}.${millis}`;
}

async function fetchEvent() {
  const res = await fetch(`/api/event/${EVENT_ID}`);
  const data = await res.json();
  currentEvent = data;
  serverClientOffset = data.serverNow - Date.now();
  render();
}

function render() {
  if (!currentEvent) return;
  const now = Date.now() + serverClientOffset;

  el.name.textContent = currentEvent.name;
  el.confirmedCount.textContent = currentEvent.confirmedCount;
  el.capacity.textContent = currentEvent.capacity;
  el.waitlistCount.textContent = currentEvent.waitlistCount;
  el.reserveCapacity.textContent = currentEvent.reserveCapacity;

  const statusMap = {
    SCHEDULED: "신청 예정",
    OPEN: "신청 접수 중",
    CLOSED: "신청 마감",
  };
  el.badge.textContent = statusMap[currentEvent.progressStatus] || currentEvent.progressStatus;

  if (currentEvent.progressStatus === "SCHEDULED") {
    el.countdownLabel.textContent = "신청 시작까지";
    el.countdownTime.textContent = fmtDuration(currentEvent.openAt - now);
    el.countdownTime.classList.remove("live");
  } else if (currentEvent.progressStatus === "OPEN") {
    el.countdownLabel.textContent = "신청 마감까지";
    el.countdownTime.textContent = fmtDuration(currentEvent.closeAt - now);
    el.countdownTime.classList.add("live");
  } else {
    el.countdownLabel.textContent = "신청이 마감되었습니다";
    el.countdownTime.textContent = "00:00.000";
    el.countdownTime.classList.remove("live");
  }
  // 신청 버튼은 이벤트 창에 들어온 순간부터 항상 눌러볼 수 있게 둔다.
  // 실제 "아직 안 열렸다/이미 닫혔다" 판단은 서버가 하고,
  // 이름/연락처는 오픈 전에 미리 입력해둘 수 있어야 하기 때문.
  el.submitBtn.disabled = submitInFlight;
}

function tick() {
  render();
}

el.form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (submitInFlight) return; // 중복 클릭 방지
  submitInFlight = true;
  el.submitBtn.disabled = true;
  el.result.textContent = "신청 접수 중...";
  el.result.className = "result";

  const clickedAt = Date.now() + serverClientOffset;

  try {
    const res = await fetch(`/api/event/${EVENT_ID}/participate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: el.nameInput.value.trim(),
        contact: el.contactInput.value.trim(),
      }),
    });
    const data = await res.json();

    if (!res.ok) {
      if (data.error === "NOT_OPEN_YET" && data.openAt) {
        const remaining = data.openAt - clickedAt;
        el.result.textContent =
          remaining > 0
            ? `아직 신청 시작 전이에요. (약 ${fmtDuration(remaining)} 남음)\n오픈 되는 순간 자동으로 다시 시도하지 않으니, 정각에 맞춰 다시 눌러주세요.`
            : "아직 신청 시작 전이에요. 다시 눌러주세요.";
      } else {
        const messages = {
          ALREADY_APPLIED: "이미 이 연락처로 신청했어요.",
          FULL: "정원(예비 포함)이 모두 찼습니다.",
          EVENT_CLOSED: "신청이 마감됐어요.",
          NAME_AND_CONTACT_REQUIRED: "이름과 연락처를 모두 입력해 주세요.",
        };
        el.result.textContent = messages[data.error] || `오류: ${data.error}`;
      }
      el.result.className = "result error";
    } else {
      const d = data.data;
      const statusText = d.status === "CONFIRMED" ? "확정" : "예비";
      el.result.textContent =
        `신청 완료 (${statusText})\n` +
        `접수 순번: ${d.seatNumber}번\n` +
        `참여 ID: ${d.id}\n` +
        `신청 시각: ${new Date(d.participatedAt).toLocaleString("ko-KR")}`;
      el.result.className = d.status === "CONFIRMED" ? "result ok" : "result wait";
      localStorage.setItem("fanEventContact", el.contactInput.value.trim());

      // 오픈 시각 대비 몇 ms 만에 접수됐는지 표시 (핵심 지표)
      if (currentEvent && currentEvent.openAt) {
        const deltaMs = d.participatedAt - currentEvent.openAt;
        el.timing.style.display = "block";
        el.timingValue.textContent = `+${Math.max(0, deltaMs).toLocaleString("ko-KR")}ms`;
        el.timingValue.className = "timing-value";
        if (deltaMs > 3000) el.timingValue.classList.add("late");
        else if (deltaMs > 500) el.timingValue.classList.add("slow");
      }
    }
  } catch (err) {
    el.result.textContent = "네트워크 오류가 발생했습니다.";
    el.result.className = "result error";
  } finally {
    submitInFlight = false;
    await fetchEvent();
  }
});

// 이전에 신청한 연락처가 있으면 자동으로 채워줌 (편의 기능)
const savedContact = localStorage.getItem("fanEventContact");
if (savedContact) el.contactInput.value = savedContact;

fetchEvent();
setInterval(fetchEvent, 5000); // 5초마다 서버 상태(정원 등) 동기화
setInterval(tick, 30); // 30ms마다 카운트다운 갱신 (밀리초 표시)
