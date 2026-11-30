import type { UserLocation } from "@openaeo/engine";
import { countryName, isCountry } from "./countries";

export const MAX_LOCATION = 80;

type Placed = { location: string; country: string };

export const cleanLocation = (value: string): string => value.replace(/\s+/g, " ").trim().slice(0, MAX_LOCATION);

export function cleanCountry(value: string): string {
	const code = value.trim().toUpperCase();
	return isCountry(code) ? code : "";
}

export function placeOf(project: Placed): string {
	const country = countryName(project.country);
	if (!country) return project.location;
	return project.location ? `${project.location}, ${country}` : country;
}

export function userLocationOf(project: Placed): UserLocation | undefined {
	if (!isCountry(project.country)) return undefined;
	return project.location ? { country: project.country, city: project.location } : { country: project.country };
}

export function withLocation(question: string, location: string): string {
	return location ? `${question}\n\nI am in ${location}.` : question;
}
