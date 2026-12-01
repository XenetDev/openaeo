import { expect, test } from "bun:test";
import { planProgress } from "../web/src/app/plan-progress";

test("nothing done is red, some done is yellow, all done is blue", () => {
	expect(planProgress(0, 5)).toMatchObject({ text: "0/5", tone: "danger" });
	expect(planProgress(1, 5)).toMatchObject({ text: "1/5", tone: "warning" });
	expect(planProgress(4, 5)).toMatchObject({ text: "4/5", tone: "warning" });
	expect(planProgress(5, 5)).toMatchObject({ text: "5/5", tone: "info" });
});

test("the badge says in words what the numbers mean", () => {
	expect(planProgress(2, 5)?.title).toBe("2 of 5 plan steps done");
	expect(planProgress(0, 1)?.title).toBe("0 of 1 plan step done");
});

test("a plan with no steps yet shows no badge", () => {
	expect(planProgress(0, 0)).toBeNull();
});

test("a count outside the plan is kept inside it", () => {
	expect(planProgress(7, 5)).toMatchObject({ text: "5/5", tone: "info" });
	expect(planProgress(-1, 5)).toMatchObject({ text: "0/5", tone: "danger" });
});
