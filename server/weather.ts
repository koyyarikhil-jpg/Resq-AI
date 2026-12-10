export interface WeatherObservation {
  tempC: number;
  rainfallMm: number;
  windKmh: number;
  condition: string;
  source: 'live_api' | 'simulation';
  sourceLabel: string;
  observedAt: string;
  warning?: string;
}

function getValidOpenWeatherKey(): string | null {
  const key = process.env['OPENWEATHER_API_KEY']?.trim();
  if (!key || key.length < 16) return null;
  // OpenWeatherMap appid keys are 32-char hex tokens; ignore Google AQ.* tokens or placeholders
  if (key.startsWith('AQ.') || key === 'MY_OPENWEATHER_API_KEY') return null;
  return key;
}

export function isLiveWeatherConfigured(): boolean {
  return Boolean(getValidOpenWeatherKey());
}

export async function fetchWeatherForCoordinates(
  lat: number,
  lng: number,
  fallback?: {
    tempC?: number;
    rainfallMm?: number;
    windKmh?: number;
    condition?: string;
  },
): Promise<WeatherObservation> {
  const rawKey = process.env['OPENWEATHER_API_KEY']?.trim();
  const apiKey = getValidOpenWeatherKey();
  let upstreamWarning: string | undefined;

  if (rawKey && !apiKey && rawKey.startsWith('AQ.')) {
    upstreamWarning =
      'Configured OPENWEATHER_API_KEY is not an OpenWeatherMap appid key — running in labeled Simulation Mode.';
  }

  if (apiKey) {
    try {
      const url = new URL('https://api.openweathermap.org/data/2.5/weather');
      url.searchParams.set('lat', String(lat));
      url.searchParams.set('lon', String(lng));
      url.searchParams.set('units', 'metric');
      url.searchParams.set('appid', apiKey);

      const response = await fetch(url.toString(), { signal: AbortSignal.timeout(5000) });
      if (!response.ok) {
        throw new Error(`OpenWeather API returned HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        main?: { temp?: number };
        wind?: { speed?: number };
        rain?: { '1h'?: number };
        weather?: Array<{ main?: string; description?: string }>;
      };

      return {
        tempC: Math.round((data.main?.temp ?? 28) * 10) / 10,
        rainfallMm: Math.round((data.rain?.['1h'] ?? 0) * 10) / 10,
        windKmh: Math.round(((data.wind?.speed ?? 4) * 3.6) * 10) / 10,
        condition: data.weather?.[0]?.description ?? data.weather?.[0]?.main ?? 'Observed',
        source: 'live_api',
        sourceLabel: 'Live OpenWeather Feed',
        observedAt: new Date().toISOString(),
      };
    } catch (err) {
      upstreamWarning =
        err instanceof Error
          ? `${err.message} — using labeled Simulation Mode fallback.`
          : 'Live weather provider request failed — using labeled Simulation Mode fallback.';
    }
  }

  return {
    tempC: fallback?.tempC ?? 27.4,
    rainfallMm: fallback?.rainfallMm ?? 42.5,
    windKmh: fallback?.windKmh ?? 54.0,
    condition: fallback?.condition ?? 'Heavy Monsoon Squall (Simulated)',
    source: 'simulation',
    sourceLabel: 'Simulation Mode (No Valid OpenWeather Key)',
    observedAt: new Date().toISOString(),
    warning: upstreamWarning,
  };
}
