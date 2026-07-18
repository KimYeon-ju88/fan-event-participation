const form = document.getElementById("lookupForm");
const contactInput = document.getElementById("contact");
const myList = document.getElementById("myList");

function statusLabel(status) {
  return status === "CONFIRMED" ? "확정" : "예비";
}

function eventStatusLabel(ev) {
  const now = Date.now();
  if (now < ev.openAt) return "신청 예정";
  if (now < ev.closeAt) return "신청 접수 중";
  return "신청 마감";
}

async function lookup(contact) {
  myList.innerHTML = "조회 중...";
  try {
    const res = await fetch(`/api/my-participations?contact=${encodeURIComponent(contact)}`);
    const data = await res.json();

    if (!data.participations || data.participations.length === 0) {
      myList.innerHTML = `<div class="empty-state">이 연락처로 신청한 이벤트가 없습니다.</div>`;
      return;
    }

    myList.innerHTML = "";
    for (const p of data.participations) {
      const deltaMs = Math.max(0, p.participatedAt - p.openAt);
      const speedClass = deltaMs > 3000 ? "late" : deltaMs > 500 ? "slow" : "";
      const row = document.createElement("div");
      row.className = "my-item";
      row.innerHTML = `
        <div class="my-item-top">
          <span class="my-item-status ${p.status === "CONFIRMED" ? "ok" : "wait"}">${statusLabel(p.status)}</span>
          <span class="my-item-eventstatus">${eventStatusLabel(p)}</span>
        </div>
        <div class="my-item-name">${p.eventName}</div>
        <div class="my-item-meta">접수 순번 ${p.seatNumber}번 · ${new Date(p.participatedAt).toLocaleString("ko-KR")}</div>
        <div class="my-item-speed ${speedClass}">오픈 후 +${deltaMs.toLocaleString("ko-KR")}ms 만에 접수</div>
        <div class="my-item-id">참여 ID: ${p.participationId}</div>
      `;
      myList.appendChild(row);
    }

    localStorage.setItem("fanEventContact", contact);
  } catch (err) {
    myList.innerHTML = `<div class="empty-state">조회 중 오류가 발생했습니다.</div>`;
  }
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const contact = contactInput.value.trim();
  if (!contact) return;
  lookup(contact);
});

const saved = localStorage.getItem("fanEventContact");
if (saved) {
  contactInput.value = saved;
  lookup(saved);
}
