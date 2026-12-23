import { metadata } from "./metadata";
import { ref } from "vue";

export type Language = "en" | "de";

export function initialLanguage(search: string, browser: string): Language {
  const requested = new URLSearchParams(search).get("lang");
  if (requested === "de" || requested === "en") return requested;
  return /^de(?:-|$)/i.test(browser) ? "de" : "en";
}

export const language = ref<Language>(
  typeof window === "undefined" ? "en" : initialLanguage(location.search, navigator.language),
);

export const tr = (english: string, german: string) => language.value === "de" ? german : english;

export function setPageLanguage(name: string) {
  const { title, description } = metadata(name, language.value);
  document.documentElement.lang = language.value;
  document.title = title;
  document.querySelector('meta[property="og:title"]')?.setAttribute("content", title);
  for (const element of document.querySelectorAll('meta[property="og:description"], meta[name="description"]')) {
    element.setAttribute("content", description);
  }
  const link = new URL(location.href);
  if (link.searchParams.get("lang") !== language.value) {
    link.searchParams.set("lang", language.value);
    history.replaceState(history.state, "", link);
  }
}
