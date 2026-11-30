// 夢のダービーを飛ばして始めたとき（試しの版だけ）に渡す既定の択が、卒業式を壊さないこと。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DREAM_SKIP_CHOICE_IDS,
  strategyFromDreamChoices,
  generateSchoolRecord,
  buildGraduatedAptitudes,
} from "../src/domain/graduation.js";

test("夢のダービーを飛ばしたときの既定の択は「差し」になり、卒業時の適性が10個そろう", () => {
  assert.equal(strategyFromDreamChoices(DREAM_SKIP_CHOICE_IDS), "sashi");
  const saveSeed = 12345;
  const schoolRecord = generateSchoolRecord(saveSeed);
  for (const choice of ["accept", "reject"]) {
    const { aptitudes, derivedStrategy } = buildGraduatedAptitudes(saveSeed, schoolRecord, DREAM_SKIP_CHOICE_IDS, choice);
    assert.equal(derivedStrategy, "sashi");
    assert.equal(Object.keys(aptitudes).length, 10);
    for (const grade of Object.values(aptitudes)) assert.equal(typeof grade, "string");
  }
});
