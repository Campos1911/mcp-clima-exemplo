export type WeatherReportAudience = "leigo" | "agronomo" | "viajante";
export type WeatherReportLanguage = "pt-BR" | "en";

export interface WeatherReportPromptArgs {
  location: string;
  audience?: string;
  language?: string;
}

export interface WeatherReportPromptResult {
  description: string;
  messages: Array<{
    role: "user";
    content: {
      type: "text";
      text: string;
    };
  }>;
}

const AUDIENCES: readonly WeatherReportAudience[] = ["leigo", "agronomo", "viajante"];
const LANGUAGES: readonly WeatherReportLanguage[] = ["pt-BR", "en"];

const AUDIENCE_INSTRUCTIONS: Record<WeatherReportLanguage, Record<WeatherReportAudience, string>> = {
  "pt-BR": {
    leigo: "Explique em linguagem simples, sem termos técnicos.",
    agronomo: "Destaque impactos agrícolas, como chuva, vento, umidade e risco para lavouras.",
    viajante: "Destaque condições úteis para viagem, como chuva, temperatura e vento.",
  },
  en: {
    leigo: "Explain in simple language, without technical terms.",
    agronomo: "Highlight agricultural impacts such as rain, wind, humidity, and crop risk.",
    viajante: "Highlight travel-relevant conditions such as rain, temperature, and wind.",
  },
};

export function getWeatherReportPrompt(
  args: WeatherReportPromptArgs,
): WeatherReportPromptResult {
  if (typeof args.location !== "string" || args.location.trim().length === 0) {
    throw new InvalidParamsError("Invalid location: expected a non-empty string.");
  }
  const location = args.location.trim();

  const audience = (args.audience ?? "leigo") as WeatherReportAudience;
  const language = (args.language ?? "pt-BR") as WeatherReportLanguage;

  if (!isSupportedAudience(audience)) {
    throw new InvalidParamsError(
      `Invalid audience "${String(args.audience)}". Expected one of: ${AUDIENCES.join(", ")}.`,
    );
  }
  if (!isSupportedLanguage(language)) {
    throw new InvalidParamsError(
      `Invalid language "${String(args.language)}". Expected one of: ${LANGUAGES.join(", ")}.`,
    );
  }

  const audienceInstruction = AUDIENCE_INSTRUCTIONS[language][audience];
  const text =
    language === "pt-BR"
      ? `Gere um resumo climático para ${location}. ${audienceInstruction}`
      : `Generate a weather summary for ${location}. ${audienceInstruction}`;

  const description =
    language === "pt-BR"
      ? `Resumo climático para ${location}`
      : `Weather summary for ${location}`;

  return {
    description,
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text,
        },
      },
    ],
  };
}

function isSupportedAudience(value: string): value is WeatherReportAudience {
  return (AUDIENCES as readonly string[]).includes(value);
}

function isSupportedLanguage(value: string): value is WeatherReportLanguage {
  return (LANGUAGES as readonly string[]).includes(value);
}

export class InvalidParamsError extends Error {
  readonly code = -32602;

  constructor(message: string) {
    super(message);
    this.name = "InvalidParamsError";
  }
}

export interface PromptArgumentDefinition {
  name: string;
  description: string;
  required: boolean;
}

export interface PromptDefinition {
  name: string;
  description: string;
  arguments: PromptArgumentDefinition[];
}

export const weatherReportPromptDefinition: PromptDefinition = {
  name: "weather_report",
  description: "Gera um resumo climático para uma localização",
  arguments: [
    { name: "location", description: "Cidade ou local para o resumo climático", required: true },
    {
      name: "audience",
      description: "Público-alvo do resumo: leigo, agronomo ou viajante",
      required: false,
    },
    {
      name: "language",
      description: "Idioma do resumo: pt-BR ou en",
      required: false,
    },
  ],
};
