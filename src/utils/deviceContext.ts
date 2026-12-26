import { Geolocation } from '@capacitor/geolocation';
import type { LanguageMode } from '../types';
import { isNativeApp } from './nativePlatform';

export interface DeviceLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt: number;
}

export interface DeviceTimeSnapshot {
  iso: string;
  timezone: string;
  utcOffset: string;
  dateEn: string;
  timeEn: string;
  timeShortEn: string;
  weekdayEn: string;
  dateHi: string;
  timeHi: string;
  timeShortHi: string;
  weekdayHi: string;
}

export interface DeviceContextPayload {
  dateTimeIso: string;
  timezone: string;
  utcOffset: string;
  formattedLocalDate: string;
  formattedLocalTime: string;
  location?: {
    latitude: number;
    longitude: number;
    accuracyMeters: number;
    capturedAtIso: string;
  };
}

export type TimeQueryKind = 'time' | 'date' | 'datetime' | 'timezone';

function getUtcOffsetLabel(date: Date): string {
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const hours = String(Math.floor(abs / 60)).padStart(2, '0');
  const mins = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hours}:${mins}`;
}

export function detectDeviceTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz.trim()) return tz.trim();
  } catch {
    // Fallback below if Intl timeZone is unavailable
  }
  return 'Local device timezone';
}

export function getDeviceTimeSnapshot(now: Date = new Date()): DeviceTimeSnapshot {
  const timezone = detectDeviceTimezone();
  const utcOffset = getUtcOffsetLabel(now);
  const tzOpt =
    timezone && timezone !== 'Local device timezone' ? { timeZone: timezone } : {};

  const safeFormat = (locale: string, opts: Intl.DateTimeFormatOptions): string => {
    try {
      return new Intl.DateTimeFormat(locale, { ...opts, ...tzOpt }).format(now);
    } catch {
      return new Intl.DateTimeFormat(undefined, opts).format(now);
    }
  };

  return {
    iso: now.toISOString(),
    timezone,
    utcOffset,
    dateEn: safeFormat('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
    timeEn: safeFormat('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }),
    timeShortEn: safeFormat('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }),
    weekdayEn: safeFormat('en-IN', { weekday: 'long' }),
    dateHi: safeFormat('hi-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
    timeHi: safeFormat('hi-IN', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }),
    timeShortHi: safeFormat('hi-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }),
    weekdayHi: safeFormat('hi-IN', { weekday: 'long' }),
  };
}

export function buildDeviceContextPayload(
  location: DeviceLocation | null,
  now: Date = new Date()
): DeviceContextPayload {
  const snap = getDeviceTimeSnapshot(now);
  return {
    dateTimeIso: snap.iso,
    timezone: snap.timezone,
    utcOffset: snap.utcOffset,
    formattedLocalDate: snap.dateEn,
    formattedLocalTime: snap.timeEn,
    location: location
      ? {
          latitude: Number(location.latitude.toFixed(6)),
          longitude: Number(location.longitude.toFixed(6)),
          accuracyMeters: Math.round(location.accuracyMeters),
          capturedAtIso: new Date(location.capturedAt).toISOString(),
        }
      : undefined,
  };
}

function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

/**
 * Classifies simple, unambiguous local device date/time/timezone questions in
 * English, Hindi (Devanagari), and Hinglish so they can be answered accurately
 * straight from the user's device without any API call or quota usage.
 */
export function classifyTimeQuery(rawText: string): TimeQueryKind | null {
  const text = rawText.trim().toLowerCase().replace(/[?!.,।]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 90) return null;

  // Exclude questions about OTHER places/countries/topics (let AI or Web Search answer those)
  if (
    /\b(in|at|of|for)\s+(?!my\b|this\b|the\b|india\b|local\b|device\b|here\b)[a-z]{3,}/i.test(
      text
    ) &&
    !/\b(my timezone|my time zone|my local time)\b/i.test(text)
  ) {
    return null;
  }

  // Exclude conceptual/science questions mentioning "time"
  if (
    /\b(dilation|travel|management|complexity|table|series|best time|good time|zone converter|difference|stamp|spent|machine|line|zone list|history of)\b/i.test(
      text
    )
  ) {
    return null;
  }

  const asksTimezone =
    /\b(what('s| is)? (my|the) (time ?zone|tz)|my time ?zone|which time ?zone|current time ?zone|time ?zone)\b/i.test(
      text
    ) ||
    /(मेरा|मेरी|अभी का)?\s*(टाइम\s*ज़ोन|टाइमजोन|समय\s*क्षेत्र)\s*(क्या|कौन सा)?/i.test(text);

  const asksDate =
    /\b(what('s| is)? (today'?s|the) date|today'?s date|current date|date today|what day is (it|today)|what is today|date\s*(and|&)\s*time|time\s*(and|&)\s*date)\b/i.test(
      text
    ) ||
    /(आज\s*(की|कौन\s*सी)?\s*(तारीख|दिनांक|तिथि|दिन|वार)|तारीख\s*(और|व)\s*(समय|टाइम)|(समय|टाइम)\s*(और|व)\s*तारीख|aaj\s*ki\s*(tarikh|date)|aaj\s*kaun\s*sa\s*din)/i.test(
      text
    );

  const asksTime =
    /\b(what('s| is)? the time|what time is it|current time|time right now|time now|tell me the time|local time|show (me )?(the )?time|time please|what'?s the clock|time)\b/i.test(
      text
    ) ||
    /^(अभी|abhi|is waqt|इस वक्त)?\s*(कितना|कितने|क्या|kya|kitna|kitne)\s*(बजा|बजे|समय|वक्त|टाइम|time|baja|baje|samay|waqt)\s*(है|हुआ है|हुए हैं|hai|hua hai)?$/i.test(
      text
    ) ||
    /(समय\s*क्या|टाइम\s*क्या|कितना\s*बजा|कितने\s*बजे|वक्त\s*क्या|अभी\s*का\s*समय|तारीख\s*(और|व)\s*(समय|टाइम)|(समय|टाइम)\s*(और|व)\s*तारीख|(समय|टाइम)\s*(बताओ|बताइए)|abhi\s*kya\s*time|kya\s*time\s*hua|samay\s*kya\s*hua|kitna\s*baja\s*hai)/i.test(
      text
    );

  if (asksTimezone && !asksTime && !asksDate) return 'timezone';
  if (asksTime && asksDate) return 'datetime';
  if (asksDate) return 'date';
  if (asksTime) return 'time';
  if (asksTimezone) return 'timezone';

  return null;
}

export function buildLocalTimeAnswer(
  kind: TimeQueryKind,
  query: string,
  language: LanguageMode,
  snapshot: DeviceTimeSnapshot = getDeviceTimeSnapshot()
): string {
  const replyInHindi =
    language === 'hi' || (language === 'auto' && hasDevanagari(query));

  if (replyInHindi) {
    if (kind === 'timezone') {
      return `आपके डिवाइस का टाइमज़ोन **${snapshot.timezone}** (**${snapshot.utcOffset}**) है।\n\n- **वर्तमान समय:** ${snapshot.timeHi}\n- **आज की तारीख:** ${snapshot.dateHi}`;
    }
    if (kind === 'date') {
      return `आज **${snapshot.dateHi}** है।\n\n- **समय:** ${snapshot.timeHi}\n- **टाइमज़ोन:** ${snapshot.timezone} (${snapshot.utcOffset})`;
    }
    if (kind === 'datetime') {
      return `अभी आपके डिवाइस पर **${snapshot.timeHi}** बजे हैं और आज **${snapshot.dateHi}** है।\n\n- **टाइमज़ोन:** ${snapshot.timezone} (${snapshot.utcOffset})`;
    }
    return `अभी आपके डिवाइस पर **${snapshot.timeHi}** बजे हैं।\n\n- **तारीख:** ${snapshot.dateHi}\n- **टाइमज़ोन:** ${snapshot.timezone} (${snapshot.utcOffset})`;
  }

  if (kind === 'timezone') {
    return `Your device timezone is **${snapshot.timezone}** (**${snapshot.utcOffset}**).\n\n- **Local time:** ${snapshot.timeEn}\n- **Date:** ${snapshot.dateEn}`;
  }
  if (kind === 'date') {
    return `Today is **${snapshot.dateEn}**.\n\n- **Local time:** ${snapshot.timeEn}\n- **Timezone:** ${snapshot.timezone} (${snapshot.utcOffset})`;
  }
  if (kind === 'datetime') {
    return `It is currently **${snapshot.timeEn}** on **${snapshot.dateEn}**.\n\n- **Timezone:** ${snapshot.timezone} (${snapshot.utcOffset})`;
  }
  return `The current local time on your device is **${snapshot.timeEn}**.\n\n- **Date:** ${snapshot.dateEn}\n- **Timezone:** ${snapshot.timezone} (${snapshot.utcOffset})`;
}

/**
 * Detects requests that genuinely need the user's current device location.
 * Never requests geolocation automatically — only used to offer a consent button.
 */
export function isLocationQuery(rawText: string): boolean {
  const text = rawText.trim().toLowerCase();
  if (!text) return false;
  return (
    /\b(near me|nearby|my location|where am i|current location|my city|my coordinates|weather here|weather near me|local weather|around me|closest .* to me|restaurants near|hospitals near|schools near|petrol pump near|atm near)\b/i.test(
      text
    ) ||
    /(मेरे\s*पास|मेरी\s*लोकेशन|मेरा\s*स्थान|मैं\s*कहाँ\s*हूँ|यहाँ\s*का\s*मौसम|आस[- ]?पास|नज़दीकी|नजदीकी|mere\s*paas|meri\s*location|main\s*kahan\s*hoon|yahan\s*ka\s*mausam)/i.test(
      text
    )
  );
}

export interface GeolocationResult {
  ok: boolean;
  location?: DeviceLocation;
  error?: string;
}

export function requestBrowserLocation(isHi: boolean): Promise<GeolocationResult> {
  if (isNativeApp()) {
    return (async (): Promise<GeolocationResult> => {
      try {
        const perm = await Geolocation.checkPermissions();
        let granted =
          perm.location === 'granted' || perm.coarseLocation === 'granted';
        if (!granted) {
          const req = await Geolocation.requestPermissions({
            permissions: ['coarseLocation', 'location'],
          });
          granted =
            req.location === 'granted' || req.coarseLocation === 'granted';
        }
        if (!granted) {
          return {
            ok: false,
            error: isHi
              ? 'लोकेशन की अनुमति अस्वीकार की गई। मोआना बिना अनुमति आपकी लोकेशन नहीं लेती — आप अपना शहर लिखकर पूछ सकते हैं।'
              : 'Location permission was denied. MOANA never accesses or guesses your location without consent — you can type your city name instead.',
          };
        }
        const pos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: false,
          timeout: 12000,
          maximumAge: 60000,
        });
        return {
          ok: true,
          location: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy,
            capturedAt: pos.timestamp || Date.now(),
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/denied|permission/i.test(msg)) {
          return {
            ok: false,
            error: isHi
              ? 'लोकेशन की अनुमति अस्वीकार की गई। मोआना बिना अनुमति आपकी लोकेशन नहीं लेती — आप अपना शहर लिखकर पूछ सकते हैं।'
              : 'Location permission was denied. MOANA never accesses or guesses your location without consent — you can type your city name instead.',
          };
        }
        return {
          ok: false,
          error: isHi
            ? 'लोकेशन प्राप्त नहीं हो सकी। आप अपना शहर नाम लिखकर पूछ सकते हैं।'
            : 'Could not retrieve your location. You can type your city name instead.',
        };
      }
    })();
  }

  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({
        ok: false,
        error: isHi
          ? 'इस ब्राउज़र में लोकेशन (Geolocation) उपलब्ध नहीं है। आप अपना शहर लिखकर पूछ सकते हैं।'
          : 'Browser geolocation is not supported on this device. You can type your city name instead.',
      });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          ok: true,
          location: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy,
            capturedAt: pos.timestamp || Date.now(),
          },
        });
      },
      (err) => {
        let error = isHi
          ? 'लोकेशन प्राप्त नहीं हो सकी। आप अपना शहर नाम लिखकर पूछ सकते हैं।'
          : 'Could not retrieve your location. You can type your city name instead.';
        if (err.code === err.PERMISSION_DENIED) {
          error = isHi
            ? 'लोकेशन की अनुमति अस्वीकार की गई। मोआना बिना अनुमति आपकी लोकेशन नहीं लेती — आप अपना शहर लिखकर पूछ सकते हैं।'
            : 'Location permission was denied. MOANA never accesses or guesses your location without consent — you can type your city name instead.';
        } else if (err.code === err.TIMEOUT) {
          error = isHi
            ? 'लोकेशन लेने में समय समाप्त हो गया। कृपया पुनः प्रयास करें।'
            : 'Location request timed out. Please try again.';
        }
        resolve({ ok: false, error });
      },
      {
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 60000,
      }
    );
  });
}

export function buildVerifiedLocationReply(
  location: DeviceLocation,
  isHi: boolean
): string {
  const lat = location.latitude.toFixed(5);
  const lon = location.longitude.toFixed(5);
  const acc = Math.round(location.accuracyMeters);
  const mapUrl = `https://www.openstreetmap.org/?mlat=${encodeURIComponent(
    lat
  )}&mlon=${encodeURIComponent(lon)}#map=15/${encodeURIComponent(lat)}/${encodeURIComponent(
    lon
  )}`;

  if (isHi) {
    return `आपकी अनुमति से डिवाइस लोकेशन प्राप्त हुई:\n\n- **अक्षांश (Latitude):** \`${lat}\`\n- **देशांतर (Longitude):** \`${lon}\`\n- **सटीकता:** लगभग ±${acc} मीटर\n- **मानचित्र:** [OpenStreetMap पर देखें](${mapUrl})\n\nमैं आपके शहर का नाम या मौसम का अनुमान नहीं लगाती। आप इस लोकेशन के साथ **वेब खोज** या कोई प्रश्न पूछ सकते हैं।`;
  }

  return `Verified device coordinates received with your consent:\n\n- **Latitude:** \`${lat}\`\n- **Longitude:** \`${lon}\`\n- **Accuracy:** approx. ±${acc} m\n- **Map:** [View on OpenStreetMap](${mapUrl})\n\nMOANA does not guess your city name or local weather from coordinates alone. You can now ask a follow-up question or use **Web Search** with these coordinates.`;
}
