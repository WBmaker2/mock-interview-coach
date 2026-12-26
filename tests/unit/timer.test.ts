import { describe, expect, it } from "vitest";
import {
  advanceTimer,
  finishAnswer,
  prepUsedSec,
  skipPrep,
  startAnswerTimer,
  tickTimer,
} from "../../src/domain/timer";

describe("startAnswerTimer", () => {
  it("준비 시간이 0이면 곧바로 답변 단계로 시작한다", () => {
    const t = startAnswerTimer(60, 10_000, 0);
    expect(t.phase).toBe("answering");
    expect(t.prepEndsAt).toBeNull();
    expect(t.answerStartedAt).toBe(10_000);
    expect(t.answerEndsAt).toBe(70_000);
    expect(t.limitSec).toBe(60);
  });

  it("준비 시간 15/30초는 prep 단계로 시작하고 prepEndsAt을 설정한다", () => {
    for (const prep of [15, 30]) {
      const t = startAnswerTimer(60, 1_000, prep);
      expect(t.phase).toBe("prep");
      expect(t.prepEndsAt).toBe(1_000 + prep * 1000);
      expect(t.answerStartedAt).toBeNull();
      expect(t.answerEndsAt).toBeNull();
    }
  });
});

describe("advanceTimer: 준비 → 답변 자동 전환", () => {
  it("준비 시간이 끝나기 전에는 전환하지 않는다", () => {
    const t = startAnswerTimer(60, 0, 15);
    const r = advanceTimer(t, 14_999);
    expect(r.transitioned).toBe(false);
    expect(r.timer.phase).toBe("prep");
    expect(tickTimer(r.timer, 14_999)).toMatchObject({ remainingMs: 1, expired: false, overtimeMs: 0 });
  });

  it("준비 시간이 끝나면 한 번만 전환하고 답변 시작 시각은 prepEndsAt이다", () => {
    const t = startAnswerTimer(60, 1_000, 15);
    const first = advanceTimer(t, 16_250);
    expect(first.transitioned).toBe(true);
    expect(first.timer.phase).toBe("answering");
    expect(first.timer.answerStartedAt).toBe(16_000);
    expect(first.timer.answerEndsAt).toBe(76_000);

    // 이미 answering이면 다시 전환하지 않는다 (차임·TTS 1회 보장)
    const second = advanceTimer(first.timer, 17_000);
    expect(second.transitioned).toBe(false);
    expect(second.timer).toBe(first.timer);
  });

  it("백그라운드에서 준비+답변 시간을 한꺼번에 지나도 종료 시각이 밀리지 않는다", () => {
    const t = startAnswerTimer(60, 0, 15);
    const adv = advanceTimer(t, 100_000);
    expect(adv.transitioned).toBe(true);
    expect(adv.timer.answerStartedAt).toBe(15_000);
    expect(adv.timer.answerEndsAt).toBe(75_000);
    const tick = tickTimer(adv.timer, 100_000);
    expect(tick.expired).toBe(true);
    expect(tick.remainingMs).toBe(0);
    expect(tick.overtimeMs).toBe(25_000);
  });
});

describe("skipPrep / prepUsedSec", () => {
  it("준비 시간을 건너뛰면 누른 시각부터 답변을 시작한다", () => {
    const t = startAnswerTimer(60, 0, 15);
    const skipped = skipPrep(t, 4_000);
    expect(skipped.phase).toBe("answering");
    expect(skipped.prepEndsAt).toBeNull();
    expect(skipped.answerStartedAt).toBe(4_000);
    expect(skipped.answerEndsAt).toBe(64_000);
    expect(prepUsedSec(15, 0, 4_000)).toBe(4);
  });

  it("답변 단계에서는 skipPrep이 아무것도 바꾸지 않는다", () => {
    const t = startAnswerTimer(60, 0, 0);
    expect(skipPrep(t, 5_000)).toBe(t);
  });

  it("prepUsedSec은 0~prepSec 범위로 제한한다", () => {
    expect(prepUsedSec(0, 0, 5_000)).toBe(0);
    expect(prepUsedSec(15, 0, 3_600)).toBe(4);
    expect(prepUsedSec(15, 0, 99_000)).toBe(15);
  });
});

describe("tickTimer", () => {
  it("답변 중 남은 시간을 계산한다", () => {
    const t = startAnswerTimer(60, 0, 0);
    expect(tickTimer(t, 0)).toMatchObject({ remainingMs: 60_000, expired: false, overtimeMs: 0 });
    expect(tickTimer(t, 17_500)).toMatchObject({ remainingMs: 42_500, expired: false, overtimeMs: 0 });
    expect(tickTimer(t, 59_999)).toMatchObject({ remainingMs: 1, expired: false, overtimeMs: 0 });
  });

  it("0초가 되면 expired=true, 이후 초과 시간을 센다", () => {
    const t = startAnswerTimer(60, 0, 0);
    expect(tickTimer(t, 60_000)).toMatchObject({ remainingMs: 0, expired: true, overtimeMs: 0 });
    expect(tickTimer(t, 68_000)).toMatchObject({ remainingMs: 0, expired: true, overtimeMs: 8_000 });
    expect(tickTimer(t, 500_000)).toMatchObject({ remainingMs: 0, expired: true, overtimeMs: 440_000 });
  });

  it("prep 단계에서는 남은 준비 시간만 계산한다", () => {
    const t = startAnswerTimer(60, 1_000, 15);
    expect(tickTimer(t, 5_000)).toMatchObject({ remainingMs: 11_000, expired: false, overtimeMs: 0 });
  });
});

describe("finishAnswer", () => {
  it("제한 시간 안에 마치면 초과 시간은 0이다", () => {
    const t = startAnswerTimer(60, 0, 0);
    const res = finishAnswer(t, 43_000);
    expect(res.elapsedSec).toBe(43);
    expect(res.overtimeSec).toBe(0);
    expect(res.timer.phase).toBe("done");
    expect(res.timer.finishedAt).toBe(43_000);
  });

  it("시간이 끝난 뒤 마치면 경과 초와 초과 초를 기록한다", () => {
    const t = startAnswerTimer(60, 0, 0);
    const res = finishAnswer(t, 68_000);
    expect(res.elapsedSec).toBe(68);
    expect(res.overtimeSec).toBe(8);
  });

  it("준비 시간 뒤 답변을 시작한 경우 준비 시간은 경과 초에 포함하지 않는다", () => {
    const t0 = startAnswerTimer(60, 0, 15);
    const t1 = advanceTimer(t0, 15_000).timer;
    const res = finishAnswer(t1, 55_000);
    expect(res.elapsedSec).toBe(40);
    expect(res.overtimeSec).toBe(0);
  });

  it("중복 종료해도 같은 결과를 돌려주고 finishedAt이 바뀌지 않는다", () => {
    const t = startAnswerTimer(60, 0, 0);
    const first = finishAnswer(t, 50_000);
    const later = finishAnswer(first.timer, 90_000);
    const again = finishAnswer(later.timer, 200_000);
    expect(later.elapsedSec).toBe(first.elapsedSec);
    expect(later.overtimeSec).toBe(first.overtimeSec);
    expect(again.elapsedSec).toBe(50);
    expect(again.overtimeSec).toBe(0);
    expect(again.timer.finishedAt).toBe(50_000);
  });

  it("백그라운드에서 한참 지난 뒤 종료해도 실제 시각 기준으로 초과를 계산한다", () => {
    const t = startAnswerTimer(60, 0, 15);
    const adv = advanceTimer(t, 20_000).timer;
    const res = finishAnswer(adv, 120_000);
    expect(res.elapsedSec).toBe(105);
    expect(res.overtimeSec).toBe(45);
  });

  it("답변 시작 전(준비 중) 종료하면 경과 0초", () => {
    const t = startAnswerTimer(60, 0, 15);
    const res = finishAnswer(t, 5_000);
    expect(res.elapsedSec).toBe(0);
    expect(res.overtimeSec).toBe(0);
    expect(res.timer.phase).toBe("done");
  });

  it("done 상태에서 tickTimer는 expired=false를 돌려준다", () => {
    const t = startAnswerTimer(60, 0, 0);
    const done = finishAnswer(t, 65_000).timer;
    expect(tickTimer(done, 70_000)).toMatchObject({ remainingMs: 0, expired: false, overtimeMs: 0 });
  });
});
