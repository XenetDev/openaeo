import { expect, test } from "bun:test";
import { src } from "./helpers";
import { mcp } from "./mcp-helpers";

test("an audit reports a page of the brand's that the latest answers cite but that is gone", async () => {
	const { store, project, audits, finishRun } = await mcp({
		answer: () => ({
			text: "Pipedrive is a good choice.",
			citations: [
				src("https://pipedrive.com/old-pricing"),
				src("https://pipedrive.com/features"),
				src("https://g2.com/crm"),
			],
		}),
		pages: {
			"https://pipedrive.com/": '<html><body><h1>Pipedrive</h1><a href="/features">Features</a></body></html>',
			"https://pipedrive.com/features": "<html><body><h1>Features</h1></body></html>",
		},
	});
	await finishRun();
	const audit = await audits.wait((await audits.start(project.id)).id);
	const missing = (await store.audits.findings(audit.id)).filter((finding) => finding.checkId === "cited-page-missing");
	expect(missing.map((finding) => finding.url)).toEqual(["https://pipedrive.com/old-pricing"]);
});

test("an audit before any run has no cited pages to check", async () => {
	const { store, project, audits } = await mcp({
		pages: { "https://pipedrive.com/": "<html><body><h1>Pipedrive</h1></body></html>" },
	});
	const audit = await audits.wait((await audits.start(project.id)).id);
	expect((await store.audits.findings(audit.id)).some((finding) => finding.checkId === "cited-page-missing")).toBe(
		false,
	);
});
