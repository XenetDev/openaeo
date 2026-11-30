import { COUNTRIES, countryName } from "@api";

export type Place = { country: string; location: string };

export const COUNTRY_OPTIONS = COUNTRIES.map((country) => ({ value: country.code, label: country.name }));

export function guessCountry(locales: readonly string[]): string {
	for (const locale of locales) {
		let region = "";
		try {
			region = new Intl.Locale(locale).region ?? "";
		} catch {}
		if (countryName(region)) return region;
	}
	return "";
}

export const browserLocales = (): string[] => [...navigator.languages, Intl.DateTimeFormat().resolvedOptions().locale];

export function placeChosen(country: string, city: string): Place | null {
	return countryName(country) ? { country, location: city.replace(/\s+/g, " ").trim() } : null;
}
