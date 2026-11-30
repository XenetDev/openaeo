import { COUNTRIES, countryName } from "@api";

export type Place = { country: string; location: string };

export const COUNTRY_OPTIONS = COUNTRIES.map((country) => ({ value: country.code, label: country.name }));

type Zoned = Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] };

function zonesOf(code: string): string[] {
	try {
		const locale = new Intl.Locale(`und-${code}`) as Zoned;
		return locale.getTimeZones?.() ?? locale.timeZones ?? [];
	} catch {
		return [];
	}
}

function regionOf(locale: string): string {
	try {
		return new Intl.Locale(locale).region ?? "";
	} catch {
		return "";
	}
}

export function guessCountry(timeZone: string, locales: readonly string[]): string {
	const here = COUNTRIES.filter((country) => zonesOf(country.code).includes(timeZone)).map((country) => country.code);
	if (here.length === 1) return here[0] ?? "";
	return locales.map(regionOf).find((region) => here.includes(region)) ?? "";
}

export const browserPlace = (): { timeZone: string; locales: string[] } => ({
	timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
	locales: [...navigator.languages],
});

export function placeChosen(country: string, city: string): Place | null {
	return countryName(country) ? { country, location: city.replace(/\s+/g, " ").trim() } : null;
}
