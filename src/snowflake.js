/**
 * Snowflake ID 생성기
 *
 * 구조 (64비트, 부호 비트 제외 실사용 63비트):
 *  ------------------------------------------------------------
 * | 1비트(미사용/부호) | 41비트 타임스탬프(ms) | 10비트 워커ID | 12비트 시퀀스 |
 *  ------------------------------------------------------------
 *
 * - 타임스탬프: 커스텀 epoch(기본값 2025-01-01T00:00:00Z) 이후 경과 ms
 * - 워커ID: 같은 시각에 여러 서버 인스턴스가 ID를 발급해도 겹치지 않게 구분 (0~1023)
 * - 시퀀스: 같은 워커가 같은 밀리초 안에 여러 ID를 발급할 때 0부터 증가 (0~4095, 4096개/ms)
 *
 * 실제 서비스에서 관찰했던 Berriz의 ID(41비트 ts + 22비트 worker/seq, Discord epoch)와
 * 동일한 철학의 구현이며, 워커/시퀀스 비트 폭만 우리 프로젝트 규모에 맞게 조정했다.
 */

const EPOCH = new Date("2025-01-01T00:00:00.000Z").getTime();

const WORKER_ID_BITS = 10n;
const SEQUENCE_BITS = 12n;

const MAX_WORKER_ID = (1n << WORKER_ID_BITS) - 1n; // 1023
const MAX_SEQUENCE = (1n << SEQUENCE_BITS) - 1n; // 4095

const WORKER_ID_SHIFT = SEQUENCE_BITS; // 12
const TIMESTAMP_SHIFT = SEQUENCE_BITS + WORKER_ID_BITS; // 22

class SnowflakeGenerator {
  constructor(workerId = 0) {
    const wid = BigInt(workerId);
    if (wid < 0n || wid > MAX_WORKER_ID) {
      throw new Error(`workerId는 0~${MAX_WORKER_ID} 범위여야 합니다.`);
    }
    this.workerId = wid;
    this.sequence = 0n;
    this.lastTimestamp = -1n;
  }

  _now() {
    return BigInt(Date.now());
  }

  /**
   * 다음 ID를 생성한다.
   * Node.js는 싱글 스레드이므로, 이 메서드가 동기적으로 끝까지 실행되는 한
   * (await 없이) 여러 요청이 겹쳐도 sequence 증가 로직에 race condition이 생기지 않는다.
   * 이것이 바로 "실제 배포 가능한 서비스"에서 락 없이도 안전한 이유다.
   */
  nextId() {
    let timestamp = this._now();

    if (timestamp < this.lastTimestamp) {
      // 시스템 시계가 과거로 되돌아간 비정상 상황
      throw new Error(
        `시계 역행 감지: ${this.lastTimestamp - timestamp}ms 되돌아감`
      );
    }

    if (timestamp === this.lastTimestamp) {
      this.sequence = (this.sequence + 1n) & MAX_SEQUENCE;
      if (this.sequence === 0n) {
        // 같은 ms 안에서 시퀀스를 다 써버림 -> 다음 ms까지 대기
        timestamp = this._waitNextMillis(this.lastTimestamp);
      }
    } else {
      this.sequence = 0n;
    }

    this.lastTimestamp = timestamp;

    const id =
      ((timestamp - BigInt(EPOCH)) << TIMESTAMP_SHIFT) |
      (this.workerId << WORKER_ID_SHIFT) |
      this.sequence;

    return id.toString();
  }

  _waitNextMillis(lastTimestamp) {
    let timestamp = this._now();
    while (timestamp <= lastTimestamp) {
      timestamp = this._now();
    }
    return timestamp;
  }

  /** ID를 다시 시각/워커/시퀀스로 분해 (분석/검증용) */
  static decode(idStr) {
    const id = BigInt(idStr);
    const sequence = id & MAX_SEQUENCE;
    const workerId = (id >> WORKER_ID_SHIFT) & MAX_WORKER_ID;
    const timestampOffset = id >> TIMESTAMP_SHIFT;
    const timestampMs = Number(timestampOffset) + EPOCH;
    return {
      id: idStr,
      timestampMs,
      isoTime: new Date(timestampMs).toISOString(),
      workerId: Number(workerId),
      sequence: Number(sequence),
    };
  }
}

module.exports = { SnowflakeGenerator, EPOCH };
