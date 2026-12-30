export { COUNTRIES, countryName } from "./countries";

export type PageId =
	| "overview"
	| "plan"
	| "prompts"
	| "answers"
	| "sources"
	| "competitors"
	| "opportunities"
	| "audit"
	| "runs"
	| "ask"
	| "posts"
	| "settings";

export type EngineView = {
	id: string;
	label: string;
	available: boolean;
	reason: string | null;
	enabled: boolean;
	api: { name: string; defaultModel: string } | null;
	collected?: "interface" | "api" | "app";
	credits?: number;
	writes?: boolean;
};
export type EntityView = { name: string; aliases: string[]; domains: string[] };
export type ProjectInput = EntityView & { location?: string; country?: string; otherMeanings?: string[] };
export type ProjectView = EntityView & { id: string; location: string; country: string; otherMeanings: string[] };
export type QuestionKind = "best" | "persona" | "alternatives" | "vs" | "price" | "howto";
export type QuestionWording = "category" | "buyer";
export type QuestionLabels = { kind: QuestionKind | null; wording: QuestionWording | null };

export const QUESTION_KINDS: Record<QuestionKind, { label: string; means: string }> = {
	best: { label: "Best", means: "Asks which is best, or who to use." },
	persona: { label: "Persona", means: "The asker describes who they are and what they need." },
	alternatives: { label: "Alternatives", means: "Asks for alternatives to a named product." },
	vs: { label: "Versus", means: "Compares named options." },
	price: { label: "Price", means: "Asks what it costs." },
	howto: { label: "How to", means: "Asks how to do or choose something." },
};

export const QUESTION_WORDINGS: Record<QuestionWording, { label: string; means: string }> = {
	category: { label: "Category words", means: "Uses the trade's own name for what you sell." },
	buyer: { label: "Buyer words", means: "Describes the problem without the trade's terms." },
};

export type PromptView = {
	id: string;
	text: string;
	active: boolean;
	tags: string[];
	kind: QuestionKind | null;
	wording: QuestionWording | null;
};
export type RunView = {
	id: string;
	status: "running" | "done" | "interrupted";
	startedAt: number;
	finishedAt: number | null;
	total: number;
	completed: number;
};
export type MetricsView = {
	answers: number;
	mentionRate: number;
	averageRank: number | null;
	rankScore: number;
	shareOfVoice: number;
	citationRate: number;
};
export type SourceView = { url: string; domain: string; title?: string };

export type BrandQuestionKind = "what" | "price" | "compare" | "fit";

export type WrongFact = { claim: string; site: string; source: string | null };

export type BrandCheckView = {
	engine: string;
	kind: BrandQuestionKind;
	question: string;
	wrong: WrongFact[];
	knows: "yes" | "partly" | "no" | null;
	summary: string | null;
	confusedWith: string[];
	concerns: string[];
	sources: string[];
	ownSiteUsed: boolean;
};

export type PlanStepView = {
	id: string;
	severity: "high" | "medium" | "low";
	title: string;
	why: string;
	how: string[];
	evidence: string[];
	links: { label: string; url: string }[];
	ask: string | null;
	page: PageId | null;
	done: boolean;
	locked?: boolean;
};
export type PlanView = { steps: PlanStepView[]; done: number };

export type SentimentView = { score: number | null; positive: number; neutral: number; negative: number };

export type StandingView = { recommended: number; mentioned: number };

export type PicksView = {
	read: number;
	picked: number;
	first: number;
	total: number;
	share: number | null;
	position: number | null;
};

export type PickedNameView = {
	name: string;
	answers: number;
	first: number;
	kind: "brand" | "competitor" | "other";
	domain: string | null;
};

export type ReportView = {
	run: RunView | null;
	basedOnRunId: string | null;
	overall: {
		metrics: MetricsView;
		visibility: number;
		sentiment: SentimentView;
		standing: StandingView;
		picks: PicksView;
	};
	engines: {
		engine: string;
		metrics: MetricsView;
		visibility: number;
		sentiment: SentimentView;
		standing: StandingView;
		picks: PicksView;
		errors: number;
	}[];
	competitors: { name: string; mentionRate: number; averageRank: number | null; isBrand: boolean; picked: number }[];
	recommended: PickedNameView[];
	byKind: SplitView[];
	byWording: SplitView[];
	pages: CitedPageView[];
	topDomains: { domain: string; citations: number; isBrand: boolean }[];
	trend: {
		runId: string;
		startedAt: number;
		visibility: number;
		mentionRate: number;
		citationRate: number;
		averageRank: number | null;
		sentiment: number | null;
		recommendRate?: number | null;
	}[];
	problems: { engine: string; message: string; count: number }[];
	brand: BrandCheckView[];
	brandAnswers: BrandCheckView[];
};

export type AnswerView = {
	id: string;
	engine: string;
	promptId: string;
	promptText: string;
	text: string;
	searched: boolean;
	durationMs: number;
	errorCode: string | null;
	errorMessage: string | null;
	mentions: { entity: string; rank: number; firstIndex: number; count: number }[];
	brandRank: number | null;
	brandCited: boolean;
	citations: SourceView[];
	sources: SourceView[];
	sentiment: "positive" | "neutral" | "negative" | null;
	recommended: boolean | null;
	picks: string[] | null;
	brandPick: number | null;
	pickReason: string | null;
	createdAt: number;
	model: string | null;
	inputTokens: number | null;
	outputTokens: number | null;
};

export type NewProject = ProjectInput & { competitors: EntityView[]; prompts: string[] };

export type QuestionIdea = QuestionLabels & { text: string };
export type Suggestions = { prompts: string[]; fallback: boolean; ideas?: QuestionIdea[] };

export type SplitView = {
	key: string;
	questions: number;
	answers: number;
	named: number;
	read: number;
	picked: number;
};

export type AuditAreaId = "ai" | "search";
export type AuditView = {
	id: string;
	origin: string;
	status: "running" | "done" | "interrupted";
	startedAt: number;
	finishedAt: number | null;
	score: number | null;
	pages: { url: string; status: number; words: number; error?: string }[];
	skipped: number;
	own: boolean;
	scores: { ai: number; search: number } | null;
	areas: AuditAreaId[] | null;
};
export type FindingView = {
	checkId: string;
	areas?: AuditAreaId[];
	severity: "high" | "medium" | "low";
	url: string;
	title: string;
	evidence: string;
	fix: string;
	locked?: boolean;
};
export type ArtefactsView = { robotsTxt?: string; llmsTxt?: string; organizationJsonLd?: string };

export type LostReason = "open" | "running" | "cited" | "named";

export const LOST_REASONS: Record<LostReason, { label: string; means: string; fix: string }> = {
	open: {
		label: "Open ground",
		means: "No business is recommended.",
		fix: "Publish the clearest answer to the question.",
	},
	running: {
		label: "Not in the running",
		means: "Others are recommended, and you are not named or cited.",
		fix: "Get onto the pages the engines cite.",
	},
	cited: {
		label: "Cited, not picked",
		means: "Your page is used as a source, but others are recommended.",
		fix: "Rework that page so it makes the case for you.",
	},
	named: {
		label: "Named, not picked",
		means: "You are named, but others are recommended.",
		fix: "Answer the reason the engine gives.",
	},
};

export type PageKind = "directory" | "price" | "comparison" | "forum" | "video" | "business" | "article";
export type PageOwner = "yours" | "competitor" | "recommended" | "other";

export const PAGE_KINDS: Record<PageKind, string> = {
	directory: "Directory",
	price: "Price guide",
	comparison: "Comparison",
	forum: "Forum",
	video: "Video",
	business: "Business page",
	article: "Article",
};

export const PAGE_OWNERS: Record<PageOwner, string> = {
	yours: "Yours",
	competitor: "Competitor",
	recommended: "Recommended by AI",
	other: "Other",
};

export type CitedPageView = {
	url: string;
	domain: string;
	title: string | null;
	kind: PageKind;
	owner: PageOwner;
	citations: number;
	engines: string[];
	questions: string[];
};

export type LostQuestion = {
	question: string;
	reason: LostReason;
	engines: string[];
	picked: string[];
	why: string | null;
	pages: Pick<CitedPageView, "url" | "title" | "kind" | "owner" | "citations">[];
	yours: string | null;
};

export type OpportunitiesView = {
	runId: string | null;
	missed: { question: string; engines: string[]; named: string[] }[];
	lost: LostQuestion[];
	reasons: { reason: LostReason; questions: number }[];
	wrongFacts: number;
	audited: boolean;
	sites: { domain: string; citations: number; questions: number }[];
	fixes: { title: string; severity: string; pages: number; areas?: AuditAreaId[] }[];
};

export type FixView = { id: string; at: number; text: string; step: string | null };

export type ComparedSide = {
	runId: string;
	startedAt: number;
	answers: number;
	named: number;
	read: number;
	picked: number;
};

export type ComparedQuestion = {
	question: string;
	before: Omit<ComparedSide, "runId" | "startedAt"> | null;
	after: Omit<ComparedSide, "runId" | "startedAt"> | null;
	change: "gained" | "lost" | "up" | "down" | "same" | "new" | "dropped";
};

export type RunComparison = {
	from: ComparedSide;
	to: ComparedSide;
	shared: number;
	questions: ComparedQuestion[];
	counts: Record<ComparedQuestion["change"], number>;
	fixes: FixView[];
};

export type PromptStatView = {
	promptId: string;
	text: string;
	active: boolean;
	history: { runId: string; startedAt: number; rate: number }[];
	latest: number | null;
	previous: number | null;
	bestRank: number | null;
};

export type CompetitorIdea = { name: string; domain: string | null };

export type AskTurn = { role: "user" | "assistant"; text: string };
export type AskAction =
	| { type: "run" }
	| { type: "audit" }
	| { type: "track"; question: string }
	| { type: "open"; page: string; auto?: boolean }
	| { type: "schedule"; value: string }
	| { type: "competitor"; name: string }
	| { type: "step"; id: string; title: string };

export type Ok = { ok: true };
export type Progress = {
	run: RunView | null;
	audit: Pick<AuditView, "id" | "status"> | null;
};
export type StateResponse = { projects: ProjectView[]; engines: EngineView[] };
export type ProjectDetail = { project: ProjectView; competitors: EntityView[]; prompts: PromptView[] };
export type RunDetail = { run: RunView; answers: AnswerView[] };
export type LatestAudit = { audit: AuditView | null; findings: FindingView[]; artefacts: ArtefactsView };
export type AskSource = { label: string; href?: string };
export type AskStep = { id: string; label: string; detail?: string; failed?: boolean; sources?: AskSource[] };
export type AskAnswer = { text: string; engine: string; actions: AskAction[] };
export type AskReply = AskAnswer & { steps: AskStep[]; calls: number; chat: string };
export type AskEvent =
	| { type: "step"; step: AskStep; done: boolean }
	| { type: "reply"; reply: AskReply }
	| { type: "error"; message: string };
export type ChatTurn = {
	id: string;
	role: "user" | "assistant";
	text: string;
	engine?: string;
	actions?: AskAction[];
	steps?: AskStep[];
	calls?: number;
	took?: number;
};
export type ChatSummary = { id: string; title: string; updatedAt: number };
export type ChatView = ChatSummary & { turns: ChatTurn[] };
export type SettingsResponse = { settings: Record<string, string> };

export type CompetitorInsightView = {
	name: string;
	runId: string | null;
	answers: number;
	named: number;
	averageRank: number | null;
	questions: { question: string; engines: string[]; brandNamed: boolean }[];
	quotes: { engine: string; question: string; text: string }[];
	sites: { domain: string; citations: number; namesBrand: boolean }[];
	pages: { url: string; title: string | null; citations: number }[];
};
