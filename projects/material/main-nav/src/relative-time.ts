/**
 * @license
 * Copyright (C) Gnucoop soc. coop.
 *
 * This file is part of the Dino (dino).
 *
 * Dino (dino) is free software: you can redistribute it and/or
 * modify it under the terms of the GNU Affero General Public License as
 * published by the Free Software Foundation, either version 3 of the License,
 * or (at your option) any later version.
 *
 * Dino (dino) is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero
 * General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with Dino (dino).
 * If not, see http://www.gnu.org/licenses/.
 *
 */

/**
 * Maps the Dino language codes to the BCP 47 locales understood by Intl, used to
 * localize relative times such as the "last synchronized" one.
 */
const APP_LANG_TO_LOCALE: {[appLang: string]: string} = {
  AR: 'ar',
  ENG: 'en',
  ESP: 'es',
  FRA: 'fr',
  ITA: 'it',
  PRT: 'pt',
  UKR: 'uk',
};

const DEFAULT_RELATIVE_TIME_LOCALE = 'en';

/**
 * The units used to render a relative time, from the coarsest to the finest.
 */
const RELATIVE_TIME_UNITS: {unit: Intl.RelativeTimeFormatUnit; secondsInUnit: number}[] = [
  {unit: 'day', secondsInUnit: 86400},
  {unit: 'hour', secondsInUnit: 3600},
  {unit: 'minute', secondsInUnit: 60},
];

/**
 * The BCP 47 locale matching a Dino language code, for Intl formatters.
 * @param lang The Dino language code, eg. 'ITA'
 */
export function appLangToLocale(lang: string): string {
  return APP_LANG_TO_LOCALE[lang] ?? DEFAULT_RELATIVE_TIME_LOCALE;
}

/**
 * Formats a timestamp as a localized "time ago" string, eg. '2 minutes ago'.
 * @param timestamp The timestamp, in epoch milliseconds
 * @param lang The active Dino language code, eg. 'ITA'
 * @param now The current time, in epoch milliseconds; defaults to the clock
 */
export function formatRelativeTime(
  timestamp: number,
  lang: string,
  now: number = new Date().getTime(),
): string {
  const locale = appLangToLocale(lang);
  const elapsedSeconds = Math.round((timestamp - now) / 1000);
  const unit = RELATIVE_TIME_UNITS.find(
    ({secondsInUnit}) => Math.abs(elapsedSeconds) >= secondsInUnit,
  );
  const format = (formatter: Intl.RelativeTimeFormat): string =>
    // Less than a minute: 'now' rather than 'in 0 seconds'.
    unit == null
      ? formatter.format(0, 'minute')
      : formatter.format(Math.round(elapsedSeconds / unit.secondsInUnit), unit.unit);
  try {
    return format(new Intl.RelativeTimeFormat(locale, {numeric: 'auto'}));
  } catch {
    // Intl.RelativeTimeFormat rejects unknown locales; fall back to the default one.
    return format(new Intl.RelativeTimeFormat(DEFAULT_RELATIVE_TIME_LOCALE, {numeric: 'auto'}));
  }
}
