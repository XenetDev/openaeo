import { expect, test } from "bun:test";
import { afterVisit, isCollapsed, SIDEBAR, wantsRoom, withCollapsed } from "../web/src/app/sidebar";

test("only Runs asks for the room", () => {
	expect(wantsRoom("runs")).toBe(true);
	expect(wantsRoom("overview")).toBe(false);
	expect(wantsRoom("answers")).toBe(false);
	expect(wantsRoom(null)).toBe(false);
});

test("the sidebar is open everywhere and folded on Runs until someone changes it", () => {
	expect(isCollapsed(SIDEBAR, false)).toBe(false);
	expect(isCollapsed(SIDEBAR, true)).toBe(true);
});

test("opening it on Runs lasts for that visit only", () => {
	const opened = withCollapsed(SIDEBAR, true, false);
	expect(isCollapsed(opened, true)).toBe(false);
	expect(isCollapsed(opened, false)).toBe(false);
	expect(isCollapsed(afterVisit(opened), true)).toBe(true);
});

test("folding it on another page is remembered through a visit to Runs", () => {
	const folded = withCollapsed(SIDEBAR, false, true);
	expect(isCollapsed(folded, false)).toBe(true);
	const back = afterVisit(withCollapsed(afterVisit(folded), true, false));
	expect(isCollapsed(back, false)).toBe(true);
});

test("opening it on Runs does not unfold it on the other pages", () => {
	const folded = withCollapsed(SIDEBAR, false, true);
	expect(isCollapsed(withCollapsed(folded, true, false), false)).toBe(true);
});
