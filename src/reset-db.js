const fs = require("fs");
const path = require("path");

const DB_PATH = path.join(__dirname, "..", "data.sqlite");
const WAL_PATH = DB_PATH + "-wal";
const SHM_PATH = DB_PATH + "-shm";

for (const p of [DB_PATH, WAL_PATH, SHM_PATH]) {
  if (fs.existsSync(p)) {
    fs.unlinkSync(p);
    console.log(`삭제됨: ${p}`);
  }
}
console.log("DB 초기화 완료. 서버를 다시 실행하면 새 데모 이벤트가 생성됩니다.");
